import { Op, Transaction, WhereOptions } from 'sequelize';
import { z } from 'zod';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { MovementState, STATUS_LABELS, SUPERVISOR_TRANSFER, TERMINAL_STATES } from './staff-movement.foundation';
import {
  MovementApprovalDecision,
  MovementAssignmentSnapshot,
  MovementAudit,
  MovementCategory,
  MovementRequest,
  MovementRequestDetail,
} from './staff-movement.models';
import {
  businessDate,
  createSchema,
  describeAssignment,
  fullName,
  id,
  note,
  parse,
  requireCurrentSupervisor,
  resolveDestination,
  SupervisorForm,
  supervisorFormSchema,
} from './staff-movement.intake';
import { actorContext, ActorContext, assertNoPendingAmendment, covers } from './staff-movement.scope';
import { persistMovementTransition } from './staff-movement.transitions';

const OFFICER_STAGE: MovementState = 'PENDING_HR_OFFICER_AUTHORIZATION';
const MANAGER_STAGE: MovementState = 'PENDING_HR_MANAGER_AUTHORIZATION';
const HANDOFF: MovementState = 'PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE';
const verbs = ['EDIT', 'SUBMIT', 'WITHDRAW', 'AUTHORIZE', 'RETURN', 'RESUBMIT', 'CANCEL'] as const;
type Verb = (typeof verbs)[number];
export const commandSchema = z.strictObject({
  revision: id,
  action: z.enum(verbs),
  form: supervisorFormSchema.optional(),
  savedStep: z.number().int().min(0).max(3).optional(),
  comments: note.optional(),
});
type Command = z.infer<typeof commandSchema>;
type Routing = { cycle: number; savedStep?: number; handedOffTo?: number[] };

async function transaction<T>(userId: number, fn: (ctx: ActorContext, tx: Transaction) => Promise<T>) {
  try {
    return await db.transaction(async (tx) => {
      const ctx = await actorContext(userId, tx);
      if (!ctx) throw ApiError.forbidden('Active movement identity required');
      return fn(ctx, tx);
    });
  } catch (error) {
    const cause = (error as { original?: { code?: string; sqlMessage?: string } }).original;
    if (cause?.code === 'ER_DUP_ENTRY' && cause.sqlMessage?.includes('sm_request_employee_active_slot_uq'))
      throw ApiError.conflict('An active movement already exists for this employee');
    if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(cause?.code ?? ''))
      throw ApiError.conflict('Movement changed concurrently; reload before retrying');
    throw error;
  }
}

async function loadCase(requestId: number, ctx: ActorContext, tx: Transaction, write = false) {
  const options = { transaction: tx, lock: write ? tx.LOCK.UPDATE : tx.LOCK.SHARE };
  const request = await MovementRequest.findByPk(requestId, options);
  const detail = await MovementRequestDetail.findByPk(requestId, options);
  if (!request || !detail) throw ApiError.notFound('Movement request not found');
  const source = Number(detail.get('companyId'));
  const destination = Number(detail.get('proposedCompanyId') ?? source);
  return {
    id: requestId,
    request,
    detail,
    ctx,
    tx,
    legacy: detail.get('path') !== SUPERVISOR_TRANSFER,
    state: request.get('status') as MovementState,
    rev: Number(request.get('revision')),
    maker: Number(request.get('initiatedBy')),
    subject: Number(request.get('employeeId')),
    form: (detail.get('form') ?? {}) as SupervisorForm,
    route: structuredClone((detail.get('routing') ?? { cycle: 0 }) as Routing),
    companies: [...new Set([source, destination])],
    decisions: undefined as undefined | Awaited<ReturnType<typeof MovementApprovalDecision.findAll>>,
  };
}
type Case = Awaited<ReturnType<typeof loadCase>>;

async function decisionsOf(c: Case) {
  c.decisions ??= await MovementApprovalDecision.findAll({
    where: { requestId: c.id },
    order: [['id', 'ASC']],
    transaction: c.tx,
  });
  return c.decisions;
}
const authorizers = (rows: NonNullable<Case['decisions']>, stage: string, cycle?: number) =>
  new Set(
    rows
      .filter(
        (r) =>
          r.get('stageCode') === stage &&
          r.get('decision') === 'AUTHORIZE' &&
          (cycle === undefined || Number(r.get('approvalCycle')) === cycle),
      )
      .map((r) => Number(r.get('actorUserId'))),
  );

/** Single source of truth for read and action rights, used by list, count, detail and commands. */
async function access(c: Case) {
  const me = c.ctx.actor;
  const result = { read: false, stale: false, hr: false, maker: false, receiver: false, actions: [] as Verb[] };
  if (me.employee.id === c.subject) return result; // D9: the subject never sees their movement.
  const officer = covers(c.ctx.officer, c.companies);
  const manager = covers(c.ctx.manager, c.companies);
  if (c.legacy) {
    // D14: legacy records are read-only for scoped HR; legacy drafts may be withdrawn with a reason.
    if (officer || manager) {
      Object.assign(result, { read: true, hr: true });
      if (c.state === 'DRAFT' && c.maker !== me.user.id) result.actions.push('WITHDRAW');
    }
    return result;
  }
  const rows = await decisionsOf(c);
  const officerAuthorizers = authorizers(rows, 'HR_OFFICER');
  const managerAuthorizers = authorizers(rows, 'HR_MANAGER');
  const isMaker = c.maker === me.user.id;
  const live = await Employee.findByPk(c.subject, { attributes: ['id', 'supervisorId'], transaction: c.tx });
  const supervisesNow = live?.supervisorId === me.employee.id;
  const makerCurrent = isMaker && supervisesNow;
  const receiverId = Number(c.detail.get('receivingSupervisorId'));
  const receiver = receiverId === me.employee.id && (c.state === HANDOFF || !!c.route.handedOffTo?.includes(me.employee.id));
  const submitted = c.detail.get('reference') != null;
  const conflicted =
    isMaker || supervisesNow || receiverId === me.employee.id || Number(c.detail.get('currentSupervisorId')) === me.employee.id;
  result.maker = isMaker;
  result.receiver = receiver;
  result.hr = (officer || manager) && submitted;
  if (c.state === 'DRAFT') {
    result.read = makerCurrent;
    result.stale = isMaker && !supervisesNow;
    if (makerCurrent) result.actions.push('EDIT', 'SUBMIT', 'WITHDRAW');
    else if (isMaker) result.actions.push('WITHDRAW');
    return result;
  }
  result.read = isMaker || receiver || result.hr;
  if (c.state === 'RETURNED' && makerCurrent) result.actions.push('EDIT', 'RESUBMIT');
  if (c.state === OFFICER_STAGE && officer && !conflicted && !managerAuthorizers.has(me.user.id))
    result.actions.push('AUTHORIZE', 'RETURN');
  if (c.state === MANAGER_STAGE && manager && !conflicted && !officerAuthorizers.has(me.user.id))
    result.actions.push('AUTHORIZE', 'RETURN');
  if (!TERMINAL_STATES.includes(c.state)) {
    // D4: initiator before any HR Officer authorization; HR Manager (in scope, not conflicted) after it.
    const officerAuthorized = officerAuthorizers.size > 0;
    if ((!officerAuthorized && isMaker) || (officerAuthorized && manager && !conflicted)) result.actions.push('CANCEL');
  }
  return result;
}

async function decide(c: Case, stageCode: string, action: string, notes?: string) {
  const row = await MovementApprovalDecision.create(
    {
      requestId: c.id,
      stageId: null,
      stageCode,
      approvalCycle: c.route.cycle,
      actorUserId: c.ctx.actor.user.id,
      requestRevision: c.rev + 1,
      decision: action,
      notes: notes ?? null,
      evidence: {},
    },
    { transaction: c.tx },
  );
  c.decisions?.push(row);
}

export async function createDraft(userId: number, body: unknown) {
  const input = parse(createSchema, body);
  if (input.path && input.path !== SUPERVISOR_TRANSFER)
    throw ApiError.badRequest(
      "This initiation path is no longer available. Only the employee's current supervisor can start a Staff Movement request.",
    );
  return transaction(userId, async (ctx, tx) => {
    const me = ctx.actor;
    const subject = await requireCurrentSupervisor(me, input.employeeId, tx, { eligibility: true });
    const destination = await resolveDestination(subject, me.employee.id, input.form, tx, false);
    const request = await MovementRequest.create(
      {
        employeeId: subject.id,
        initiatedBy: userId,
        categoryId: null,
        workflowVersionId: null,
        status: 'DRAFT',
        revision: 1,
        effectiveDate: input.form.expectedResumptionDate ?? null,
      },
      { transaction: tx },
    );
    const requestId = Number(request.get('id'));
    await MovementRequestDetail.create(
      {
        id: requestId,
        companyId: subject.companyId,
        currentDepartmentId: subject.departmentId,
        currentSupervisorId: me.employee.id,
        proposedCompanyId: destination.company?.id ?? null,
        proposedDepartmentId: destination.department?.id ?? null,
        receivingSupervisorId: destination.receiver?.id ?? null,
        path: SUPERVISOR_TRANSFER,
        form: input.form,
        routing: { cycle: 0, savedStep: input.savedStep ?? 0 },
      },
      { transaction: tx },
    );
    await MovementAudit.create(
      {
        actorUserId: userId,
        resource: 'sm_requests',
        recordId: requestId,
        action: 'CREATE_DRAFT',
        changes: { revision: 1, path: SUPERVISOR_TRANSFER, event: 'DRAFT_CREATED' },
      },
      { transaction: tx },
    );
    return { id: requestId, status: 'DRAFT', statusLabel: STATUS_LABELS.DRAFT, revision: 1 };
  });
}

/** Submission and resubmission (D3): full validation, D19 guard, snapshots, new approval cycle at HR Officer. */
async function submit(c: Case) {
  const me = c.ctx.actor;
  const initial = c.state === 'DRAFT';
  const subject = await requireCurrentSupervisor(me, c.subject, c.tx, { eligibility: true });
  await assertNoPendingAmendment(subject.id, c.tx);
  const destination = await resolveDestination(subject, me.employee.id, c.form, c.tx, true);
  if (!initial && subject.companyId !== Number(c.detail.get('companyId')))
    throw ApiError.conflict("The employee's SBU changed after the first submission. Cancel this request and start a new one.");
  const { current, proposed } = await describeAssignment(subject, me.employee, destination, c.tx);
  const category = await MovementCategory.findOne({
    where: { code: proposed.crossSbu ? 'INTRAGROUP_TRANSFER' : 'INTERDEPARTMENTAL_TRANSFER', active: true },
    transaction: c.tx,
  });
  await c.detail.update(
    {
      currentDepartmentId: subject.departmentId,
      currentSupervisorId: me.employee.id,
      proposedCompanyId: proposed.companyId,
      proposedDepartmentId: proposed.departmentId,
      receivingSupervisorId: proposed.supervisorId,
    },
    { transaction: c.tx },
  );
  if (initial) {
    await MovementAssignmentSnapshot.bulkCreate(
      [
        { requestId: c.id, kind: 'CURRENT', assignment: current },
        { requestId: c.id, kind: 'PROPOSED', assignment: proposed },
      ],
      { transaction: c.tx },
    );
    await c.detail.update(
      { reference: 'ORB/SM/' + businessDate().slice(0, 4) + '/' + String(c.id).padStart(4, '0') },
      { transaction: c.tx },
    );
  }
  c.route.cycle += 1;
  await MovementAssignmentSnapshot.create(
    { requestId: c.id, kind: 'V' + (c.rev + 1), assignment: { cycle: c.route.cycle, form: c.form, current, proposed } },
    { transaction: c.tx },
  );
  return { to: OFFICER_STAGE, categoryId: category ? Number(category.get('id')) : undefined };
}

export async function applyCommand(userId: number, requestId: number, body: unknown) {
  const input: Command = parse(commandSchema, body);
  return transaction(userId, async (ctx, tx) => {
    const c = await loadCase(requestId, ctx, tx, true);
    const a = await access(c);
    if (!a.read && !a.actions.length) throw ApiError.notFound('Movement request not found');
    if (input.revision !== c.rev) throw ApiError.conflict('Stale movement revision');
    if (c.legacy && (input.action !== 'WITHDRAW' || !a.actions.includes('WITHDRAW')))
      throw ApiError.conflict('Legacy Staff Movement records are read-only');
    if (!a.actions.includes(input.action)) throw ApiError.forbidden('This action is not available to you at this stage');
    if (input.form && input.action !== 'EDIT') throw ApiError.badRequest('Save the form before taking a workflow action');
    const me = ctx.actor;
    let to = c.state;
    let event: string;
    let categoryId: number | undefined;
    switch (input.action) {
      case 'EDIT': {
        const subject = await requireCurrentSupervisor(me, c.subject, tx);
        const form = input.form ?? c.form;
        const destination = await resolveDestination(subject, me.employee.id, form, tx, false);
        c.form = form;
        if (input.savedStep !== undefined) c.route.savedStep = input.savedStep;
        await c.detail.update(
          {
            form,
            proposedCompanyId: destination.company?.id ?? null,
            proposedDepartmentId: destination.department?.id ?? null,
            receivingSupervisorId: destination.receiver?.id ?? null,
          },
          { transaction: tx },
        );
        event = 'EDITED';
        break;
      }
      case 'SUBMIT':
      case 'RESUBMIT': {
        const submitted = await submit(c);
        to = submitted.to;
        categoryId = submitted.categoryId;
        event = input.action === 'SUBMIT' ? 'SUBMITTED' : 'RESUBMITTED';
        break;
      }
      case 'WITHDRAW':
        if (c.legacy) {
          if (!input.comments) throw ApiError.badRequest('A reason is required to withdraw a legacy draft');
          await decide(c, 'LEGACY_WITHDRAWAL', 'WITHDRAW', input.comments);
          event = 'LEGACY_WITHDRAWN';
        } else event = 'DISCARDED';
        to = 'WITHDRAWN';
        break;
      case 'AUTHORIZE': {
        await assertNoPendingAmendment(c.subject, tx);
        const stage = c.state === OFFICER_STAGE ? 'HR_OFFICER' : 'HR_MANAGER';
        if (stage === 'HR_MANAGER' && !authorizers(await decisionsOf(c), 'HR_OFFICER', c.route.cycle).size)
          throw ApiError.conflict('HR Officer authorization is required first');
        await decide(c, stage, 'AUTHORIZE', input.comments);
        to = stage === 'HR_OFFICER' ? MANAGER_STAGE : HANDOFF;
        if (to === HANDOFF) {
          const receiver = Number(c.detail.get('receivingSupervisorId'));
          c.route.handedOffTo = [...new Set([...(c.route.handedOffTo ?? []), receiver])];
        }
        event = stage + '_AUTHORIZED';
        break;
      }
      case 'RETURN':
        if (!input.comments) throw ApiError.badRequest('A reason is required to return the request');
        await decide(c, c.state === OFFICER_STAGE ? 'HR_OFFICER' : 'HR_MANAGER', 'RETURN', input.comments);
        to = 'RETURNED';
        event = 'RETURNED';
        break;
      case 'CANCEL': {
        if (!input.comments) throw ApiError.badRequest('A reason is required to cancel the request');
        const byInitiator = a.maker && !authorizers(await decisionsOf(c), 'HR_OFFICER').size;
        await decide(c, byInitiator ? 'INITIATOR' : 'HR_MANAGER', 'CANCEL', input.comments);
        to = 'CANCELLED';
        event = 'CANCELLED';
        break;
      }
    }
    await c.detail.update({ routing: c.route }, { transaction: tx });
    const result = await persistMovementTransition(c.id, c.state, to, c.rev, userId, tx, {
      effectiveDate: c.legacy ? undefined : c.form.expectedResumptionDate,
      categoryId,
      audit: { action: input.action, cycle: c.route.cycle, event },
    });
    // Revision 5 subscribes to the recorded `event`; no notifications are dispatched for revised requests yet,
    // and the subject employee is never a stage recipient (D9).
    return { id: c.id, reference: c.detail.get('reference') ?? null, statusLabel: STATUS_LABELS[result.status], ...result };
  });
}

type Names = { company: Map<number, string>; department: Map<number, string>; employee: Map<number, Employee> };
const names = (): Names => ({ company: new Map(), department: new Map(), employee: new Map() });
async function nameOf(kind: 'company' | 'department', key: unknown, cache: Names, tx: Transaction) {
  const k = Number(key);
  if (!k) return null;
  if (!cache[kind].has(k)) {
    const row =
      kind === 'company' ? await Company.findByPk(k, { transaction: tx }) : await Department.findByPk(k, { transaction: tx });
    cache[kind].set(k, row?.name ?? '');
  }
  return cache[kind].get(k) || null;
}
async function personOf(key: unknown, cache: Names, tx: Transaction) {
  const k = Number(key);
  if (!k) return null;
  if (!cache.employee.has(k)) {
    const row = await Employee.findByPk(k, { attributes: ['id', 'firstName', 'lastName', 'staffId'], transaction: tx });
    if (row) cache.employee.set(k, row);
  }
  return cache.employee.get(k) ?? null;
}

async function summarize(c: Case, a: Awaited<ReturnType<typeof access>>, cache: Names) {
  const subject = await personOf(c.subject, cache, c.tx);
  const receiver = await personOf(c.detail.get('receivingSupervisorId'), cache, c.tx);
  const currentSupervisor = await personOf(c.detail.get('currentSupervisorId'), cache, c.tx);
  const base = {
    id: c.id,
    reference: c.detail.get('reference') ?? null,
    path: c.detail.get('path'),
    legacy: c.legacy,
    status: c.state,
    statusLabel: STATUS_LABELS[c.state] ?? c.state,
    revision: c.rev,
    permittedActions: a.actions,
    updatedAt: c.request.get('updatedAt'),
    createdAt: c.request.get('createdAt'),
  };
  if (a.stale) return { ...base, stale: true }; // a former supervisor may only discard their draft
  return {
    ...base,
    savedStep: c.route.savedStep ?? 0,
    cycle: c.route.cycle,
    employee: subject && { id: subject.id, name: fullName(subject), staffId: subject.staffId },
    current: {
      companyId: Number(c.detail.get('companyId')),
      companyName: await nameOf('company', c.detail.get('companyId'), cache, c.tx),
      departmentId: Number(c.detail.get('currentDepartmentId')),
      departmentName: await nameOf('department', c.detail.get('currentDepartmentId'), cache, c.tx),
      supervisorId: currentSupervisor?.id ?? null,
      supervisorName: currentSupervisor ? fullName(currentSupervisor) : null,
    },
    proposed: {
      companyId: c.detail.get('proposedCompanyId') ?? null,
      companyName: await nameOf('company', c.detail.get('proposedCompanyId'), cache, c.tx),
      departmentId: c.detail.get('proposedDepartmentId') ?? null,
      departmentName: await nameOf('department', c.detail.get('proposedDepartmentId'), cache, c.tx),
      receivingSupervisorId: receiver?.id ?? null,
      receivingSupervisorName: receiver ? fullName(receiver) : null,
    },
    crossSbu:
      c.detail.get('proposedCompanyId') != null &&
      Number(c.detail.get('proposedCompanyId')) !== Number(c.detail.get('companyId')),
    expectedResumptionDate: c.request.get('effectiveDate') ?? null,
  };
}

async function detailView(c: Case, a: Awaited<ReturnType<typeof access>>) {
  const summary = await summarize(c, a, names());
  const decisions = await decisionsOf(c);
  const confidential = a.hr; // decision notes are HR-only
  const decisionRows = decisions.map((d) => ({
    stage: d.get('stageCode') ?? null,
    decision: d.get('decision'),
    cycle: d.get('approvalCycle') ?? null,
    requestRevision: d.get('requestRevision') ?? null,
    createdAt: d.get('createdAt'),
    ...(confidential ? { actorUserId: d.get('actorUserId'), notes: d.get('notes') ?? null } : {}),
  }));
  const lastReturn =
    a.maker && c.state === 'RETURNED' ? [...decisions].reverse().find((d) => d.get('decision') === 'RETURN') : undefined;
  const snapshots =
    a.hr || a.maker
      ? await MovementAssignmentSnapshot.findAll({
          where: { requestId: c.id, kind: { [Op.in]: ['CURRENT', 'PROPOSED'] } },
          attributes: ['kind', 'assignment'],
          transaction: c.tx,
        })
      : [];
  const history = a.hr
    ? await MovementAudit.findAll({
        where: { resource: 'sm_requests', recordId: c.id },
        attributes: ['actorUserId', 'action', 'changes', 'createdAt'],
        order: [['id', 'ASC']],
        transaction: c.tx,
      })
    : undefined;
  return {
    ...summary,
    form: a.hr || a.maker ? c.form : undefined,
    returnReason: lastReturn ? { reason: lastReturn.get('notes'), at: lastReturn.get('createdAt') } : undefined,
    decisions: decisionRows,
    snapshots,
    history,
  };
}

export function readRequest(userId: number, requestId: number) {
  return transaction(userId, async (ctx, tx) => {
    const c = await loadCase(requestId, ctx, tx);
    const a = await access(c);
    if (a.stale) throw ApiError.forbidden('You no longer supervise this employee. The draft can only be discarded.');
    if (!a.read) throw ApiError.notFound('Movement request not found');
    return detailView(c, a);
  });
}

const VIEWS = ['accessible', 'outgoing', 'initiated', 'drafts', 'incoming', 'assigned', 'history'] as const;
const querySchema = z.strictObject({
  page: z.coerce.number().int().positive().max(100000).default(1),
  rows: z.coerce.number().int().min(1).max(100).default(20),
  view: z.enum(VIEWS).default('accessible'),
  status: z.string().max(40).optional(),
  search: z.string().trim().max(80).optional(),
});

function candidates(view: (typeof VIEWS)[number], ctx: ActorContext, userId: number, status?: string) {
  const open = { [Op.notIn]: ['DRAFT', ...TERMINAL_STATES] };
  const request: WhereOptions = {
    drafts: { initiatedBy: userId, status: 'DRAFT' },
    outgoing: { initiatedBy: userId, status: open },
    initiated: { initiatedBy: userId, status: open },
    incoming: { status: HANDOFF },
    assigned: { status: { [Op.in]: [OFFICER_STAGE, MANAGER_STAGE] } },
    history: { status: { [Op.in]: [...TERMINAL_STATES] } },
    accessible: {},
  }[view];
  const detail: WhereOptions = view === 'incoming' ? { receivingSupervisorId: ctx.actor.employee.id } : {};
  return { request: status ? { ...request, status } : request, detail };
}

export function listRequests(userId: number, query: unknown) {
  const input = parse(querySchema, query);
  return transaction(userId, async (ctx, tx) => {
    if (!ctx.capable) throw ApiError.forbidden('Staff Movement access required');
    const where = candidates(input.view, ctx, userId, input.status);
    const cache = names();
    const rows: Awaited<ReturnType<typeof summarize>>[] = [];
    let total = 0,
      last = 0;
    for (;;) {
      const batch = await MovementRequestDetail.findAll({
        attributes: ['id'],
        where: { ...where.detail, id: { [Op.gt]: last } },
        include: [{ model: MovementRequest, as: 'request', attributes: [], required: true, where: where.request }],
        order: [['id', 'ASC']],
        limit: 100,
        transaction: tx,
      });
      if (!batch.length) break;
      for (const record of batch) {
        last = Number(record.get('id'));
        const c = await loadCase(last, ctx, tx);
        const a = await access(c);
        const visible = a.read || (input.view === 'drafts' && a.stale);
        if (!visible) continue;
        if (input.view === 'assigned' && !a.actions.includes('AUTHORIZE')) continue;
        if (input.view === 'incoming' && !a.receiver) continue;
        if (input.view === 'history' && c.detail.get('reference') == null) continue;
        const item = await summarize(c, a, cache);
        if (input.search) {
          const needle = input.search.toLowerCase();
          const haystack = [item.reference, String(item.id), 'employee' in item ? item.employee?.name : null];
          if (
            !haystack.some((v) =>
              String(v ?? '')
                .toLowerCase()
                .includes(needle),
            )
          )
            continue;
        }
        if (total >= (input.page - 1) * input.rows && rows.length < input.rows) rows.push(item);
        total++;
      }
    }
    return { rows, total, page: input.page };
  });
}
