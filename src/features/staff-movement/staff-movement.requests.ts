import { Op, Transaction, WhereOptions } from 'sequelize';
import { z } from 'zod';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { User } from '../users/user.model';
import { MovementState, STATUS_LABELS, SUPERVISOR_TRANSFER, TERMINAL_STATES } from './staff-movement.foundation';
import {
  MovementApprovalDecision,
  MovementAssignmentSnapshot,
  MovementAudit,
  MovementCategory,
  MovementRequest,
  MovementRequestDetail,
  MovementResumption,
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
import { completeMovement } from './staff-movement.completion';
import { currentPayPeriod } from '../payroll/payroll-transfer.guard';
import { MovementEvent } from './staff-movement.events';
import { isNotifiableMovementEvent, scheduleMovementNotifications } from './staff-movement.notifications';

const OFFICER_STAGE: MovementState = 'PENDING_HR_OFFICER_AUTHORIZATION';
const MANAGER_STAGE: MovementState = 'PENDING_HR_MANAGER_AUTHORIZATION';
const HANDOFF: MovementState = 'PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE';
const AWAITING: MovementState = 'AWAITING_RESUMPTION';
const verbs = [
  'EDIT',
  'SUBMIT',
  'WITHDRAW',
  'AUTHORIZE',
  'RETURN',
  'RESUBMIT',
  'CANCEL',
  // Revision 3
  'ACCEPT',
  'DECLINE',
  'AUTHORIZE_RESUMPTION_DATE',
  'CONFIRM_RESUMPTION',
] as const;
type Verb = (typeof verbs)[number];
export const commandSchema = z.strictObject({
  revision: id,
  action: z.enum(verbs),
  form: supervisorFormSchema.optional(),
  savedStep: z.number().int().min(0).max(3).optional(),
  comments: note.optional(),
  /** D24: required when the HR Manager authorizes a cross-SBU request. */
  payrollReadiness: z
    .strictObject({ confirmed: z.literal(true), payrollPeriod: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
    .optional(),
  revisedResumptionDate: z.iso.date().optional(),
  actualResumptionDate: z.iso.date().optional(),
});
type Command = z.infer<typeof commandSchema>;
interface Routing {
  cycle: number;
  savedStep?: number;
  handedOffTo?: number[];
}

async function transaction<T>(userId: number, fn: (ctx: ActorContext, tx: Transaction) => Promise<T>) {
  try {
    return await db.transaction(async (tx) => {
      const ctx = await actorContext(userId, tx);
      if (!ctx) {
        throw ApiError.forbidden('Active movement identity required');
      }
      return fn(ctx, tx);
    });
  } catch (error) {
    const cause = (error as { original?: { code?: string; sqlMessage?: string } }).original;
    if (cause?.code === 'ER_DUP_ENTRY' && cause.sqlMessage?.includes('sm_request_employee_active_slot_uq')) {
      throw ApiError.conflict('An active movement already exists for this employee');
    }
    if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(cause?.code ?? '')) {
      throw ApiError.conflict('Movement changed concurrently; reload before retrying');
    }
    throw error;
  }
}

async function loadCase(requestId: number, ctx: ActorContext, tx: Transaction, write = false) {
  const options = { transaction: tx, lock: write ? tx.LOCK.UPDATE : tx.LOCK.SHARE };
  const request = await MovementRequest.findByPk(requestId, options);
  const detail = await MovementRequestDetail.findByPk(requestId, options);
  if (!request || !detail) {
    throw ApiError.notFound('Movement request not found');
  }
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
  if (me.employee.id === c.subject) {
    return result;
  } // D9: the subject never sees their movement.
  const officer = covers(c.ctx.officer, c.companies);
  const manager = covers(c.ctx.manager, c.companies);
  if (c.legacy) {
    // D14: legacy records are read-only for scoped HR; legacy drafts may be withdrawn with a reason.
    if (officer || manager) {
      Object.assign(result, { read: true, hr: true });
      if (c.state === 'DRAFT' && c.maker !== me.user.id) {
        result.actions.push('WITHDRAW');
      }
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
    if (makerCurrent) {
      result.actions.push('EDIT', 'SUBMIT', 'WITHDRAW');
    } else if (isMaker) {
      result.actions.push('WITHDRAW');
    }
    return result;
  }
  result.read = isMaker || receiver || result.hr;
  if (c.state === 'RETURNED' && makerCurrent) {
    result.actions.push('EDIT', 'RESUBMIT');
  }
  if (c.state === OFFICER_STAGE && officer && !conflicted && !managerAuthorizers.has(me.user.id)) {
    result.actions.push('AUTHORIZE', 'RETURN');
  }
  if (c.state === MANAGER_STAGE && manager && !conflicted && !officerAuthorizers.has(me.user.id)) {
    result.actions.push('AUTHORIZE', 'RETURN');
  }
  // Revision 3: only the designated receiving supervisor accepts, declines and confirms resumption.
  if (c.state === HANDOFF && receiverId === me.employee.id) {
    result.actions.push('ACCEPT', 'DECLINE');
  }
  if (c.state === AWAITING && receiverId === me.employee.id) {
    result.actions.push('CONFIRM_RESUMPTION');
  }
  if (c.state === AWAITING && (officer || manager) && !conflicted) {
    result.actions.push('AUTHORIZE_RESUMPTION_DATE');
  } // D6
  if (!TERMINAL_STATES.includes(c.state)) {
    // D4: initiator before any HR Officer authorization; HR Manager (in scope, not conflicted) after it.
    const officerAuthorized = officerAuthorizers.size > 0;
    if ((!officerAuthorized && isMaker) || (officerAuthorized && manager && !conflicted)) {
      result.actions.push('CANCEL');
    }
  }
  return result;
}

async function decide(c: Case, stageCode: string, action: string, notes?: string, evidence: object = {}) {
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
      evidence,
    },
    { transaction: c.tx },
  );
  c.decisions?.push(row);
}

const lagosDate = (value: unknown) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(value as string),
  );

/** D21: re-checks the destination and receiving supervisor eligibility against live records. */
async function revalidateDestination(c: Case) {
  const subject = await Employee.findByPk(c.subject, { transaction: c.tx, lock: c.tx.LOCK.SHARE });
  if (!subject) {
    throw ApiError.conflict('The employee record is unavailable');
  }
  const destination = await resolveDestination(subject, Number(c.detail.get('currentSupervisorId')), c.form, c.tx, false);
  if (!destination.receiver || destination.receiver.id !== Number(c.detail.get('receivingSupervisorId'))) {
    throw ApiError.conflict('The receiving supervisor no longer matches the request');
  }
}

export async function createDraft(userId: number, body: unknown) {
  const input = parse(createSchema, body);
  if (input.path && input.path !== SUPERVISOR_TRANSFER) {
    throw ApiError.badRequest(
      "This initiation path is no longer available. Only the employee's current supervisor can start a Staff Movement request.",
    );
  }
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
  if (!initial && subject.companyId !== Number(c.detail.get('companyId'))) {
    throw ApiError.conflict("The employee's SBU changed after the first submission. Cancel this request and start a new one.");
  }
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
    if (!a.read && !a.actions.length) {
      throw ApiError.notFound('Movement request not found');
    }
    if (input.revision !== c.rev) {
      throw ApiError.conflict('Stale movement revision');
    }
    if (c.legacy && (input.action !== 'WITHDRAW' || !a.actions.includes('WITHDRAW'))) {
      throw ApiError.conflict('Legacy Staff Movement records are read-only');
    }
    if (!a.actions.includes(input.action)) {
      throw ApiError.forbidden('This action is not available to you at this stage');
    }
    if (input.form && input.action !== 'EDIT') {
      throw ApiError.badRequest('Save the form before taking a workflow action');
    }
    const me = ctx.actor;
    let to = c.state;
    let event: MovementEvent;
    let categoryId: number | undefined;
    let events: MovementEvent[] | undefined;
    let payrollPeriod: string | null | undefined;
    switch (input.action) {
      case 'EDIT': {
        const subject = await requireCurrentSupervisor(me, c.subject, tx);
        const form = input.form ?? c.form;
        const destination = await resolveDestination(subject, me.employee.id, form, tx, false);
        c.form = form;
        if (input.savedStep !== undefined) {
          c.route.savedStep = input.savedStep;
        }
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
          if (!input.comments) {
            throw ApiError.badRequest('A reason is required to withdraw a legacy draft');
          }
          await decide(c, 'LEGACY_WITHDRAWAL', 'WITHDRAW', input.comments);
          event = 'LEGACY_WITHDRAWN';
        } else {
          event = 'DISCARDED';
        }
        to = 'WITHDRAWN';
        break;
      case 'AUTHORIZE': {
        await assertNoPendingAmendment(c.subject, tx);
        await revalidateDestination(c); // D21 at each HR stage
        const stage = c.state === OFFICER_STAGE ? 'HR_OFFICER' : 'HR_MANAGER';
        if (stage === 'HR_MANAGER' && !authorizers(await decisionsOf(c), 'HR_OFFICER', c.route.cycle).size) {
          throw ApiError.conflict('HR Officer authorization is required first');
        }
        let evidence: object = {};
        const [origin, destination] = [Number(c.detail.get('companyId')), Number(c.detail.get('proposedCompanyId'))];
        if (stage === 'HR_MANAGER' && origin !== destination) {
          // D24: explicit, audited readiness tied to this approval cycle; completion revalidates it (D22, D25).
          if (!input.payrollReadiness) {
            throw ApiError.badRequest(
              'Confirm destination payroll readiness and the first payroll period the destination SBU pays (YYYY-MM)',
            );
          }
          if (input.payrollReadiness.payrollPeriod < currentPayPeriod()) {
            throw ApiError.badRequest('The payroll period cannot be in the past');
          }
          evidence = {
            payrollReadiness: {
              ...input.payrollReadiness,
              originCompanyId: origin,
              destinationCompanyId: destination,
              confirmedAt: new Date().toISOString(),
            },
          };
        }
        await decide(c, stage, 'AUTHORIZE', input.comments, evidence);
        to = stage === 'HR_OFFICER' ? MANAGER_STAGE : HANDOFF;
        if (to === HANDOFF) {
          const receiver = Number(c.detail.get('receivingSupervisorId'));
          c.route.handedOffTo = [...new Set([...(c.route.handedOffTo ?? []), receiver])];
        }
        event = stage + '_AUTHORIZED';
        break;
      }
      case 'RETURN':
        if (!input.comments) {
          throw ApiError.badRequest('A reason is required to return the request');
        }
        await decide(c, c.state === OFFICER_STAGE ? 'HR_OFFICER' : 'HR_MANAGER', 'RETURN', input.comments);
        to = 'RETURNED';
        event = 'RETURNED';
        break;
      case 'ACCEPT':
        await revalidateDestination(c);
        await decide(c, 'RECEIVING_SUPERVISOR', 'ACCEPT', input.comments);
        to = AWAITING; // no employee, SBU or payroll change at acceptance
        event = 'ACCEPTED';
        break;
      case 'DECLINE':
        if (!input.comments) {
          throw ApiError.badRequest('A reason is required to decline the request');
        }
        await decide(c, 'RECEIVING_SUPERVISOR', 'DECLINE', input.comments);
        to = 'RETURNED'; // D2: back to the initiator; resubmission restarts at HR Officer
        event = 'DECLINED';
        break;
      case 'AUTHORIZE_RESUMPTION_DATE': {
        const expected = String(c.request.get('effectiveDate'));
        const revised = input.revisedResumptionDate;
        if (!revised || !input.comments) {
          throw ApiError.badRequest('Enter the revised resumption date and the reason for early resumption');
        }
        if (revised >= expected) {
          throw ApiError.badRequest('Only a date earlier than the expected resumption date needs authorization');
        }
        const [accepted] = (await decisionsOf(c))
          .filter((d) => d.get('stageCode') === 'RECEIVING_SUPERVISOR' && d.get('decision') === 'ACCEPT')
          .slice(-1);
        if (accepted && revised < lagosDate(accepted.get('createdAt'))) {
          throw ApiError.badRequest('The revised date cannot be before the acceptance date');
        }
        await decide(c, 'RESUMPTION_DATE', 'AUTHORIZE_RESUMPTION_DATE', input.comments, {
          originalDate: expected,
          revisedDate: revised,
        });
        event = 'RESUMPTION_DATE_AUTHORIZED';
        break;
      }
      case 'CONFIRM_RESUMPTION': {
        if (!input.actualResumptionDate) {
          throw ApiError.badRequest('Enter the actual resumption date');
        }
        const completed = await completeMovement(
          {
            id: c.id,
            tx,
            subject: c.subject,
            rev: c.rev,
            cycle: c.route.cycle,
            reference: (c.detail.get('reference') as string | null) ?? null,
            expectedDate: String(c.request.get('effectiveDate')),
            form: c.form,
            detail: c.detail,
            decisions: await decisionsOf(c),
            actor: { userId: me.user.id, employeeId: me.employee.id },
          },
          { actualResumptionDate: input.actualResumptionDate, lateReason: input.comments },
        );
        to = 'COMPLETED';
        event = 'COMPLETED';
        events = completed.events;
        payrollPeriod = completed.payrollPeriod;
        break;
      }
      case 'CANCEL': {
        if (!input.comments) {
          throw ApiError.badRequest('A reason is required to cancel the request');
        }
        const byInitiator = a.maker && !authorizers(await decisionsOf(c), 'HR_OFFICER').size;
        await decide(c, byInitiator ? 'INITIATOR' : 'HR_MANAGER', 'CANCEL', input.comments);
        to = 'CANCELLED';
        event = 'CANCELLED';
        break;
      }
    }
    await c.detail.update({ routing: c.route }, { transaction: tx });
    const result = await persistMovementTransition(c.id, c.state, to, c.rev, userId, tx, {
      // The expected resumption date changes only through the supervisor's form (D5); decisions never rewrite it.
      effectiveDate:
        !c.legacy && ['EDIT', 'SUBMIT', 'RESUBMIT'].includes(input.action) ? c.form.expectedResumptionDate : undefined,
      categoryId,
      audit: { action: input.action, cycle: c.route.cycle, event, ...(events ? { events, payrollPeriod } : {}) },
    });
    const recordedEvents = (events ?? [event]) as MovementEvent[];
    const notificationEvents = recordedEvents.filter(isNotifiableMovementEvent);
    if (notificationEvents.length) {
      await scheduleMovementNotifications(tx, notificationEvents, {
        recordId: c.id,
        occurrence: result.revision,
        context: {
          companies: c.companies,
          makerUserId: c.maker,
          subjectEmployeeId: c.subject,
          receiverEmployeeId: Number(c.detail.get('receivingSupervisorId')) || null,
          currentSupervisorEmployeeId: Number(c.detail.get('currentSupervisorId')) || null,
          handedOff: Boolean(c.route.handedOffTo?.length),
        },
        effectiveDate: input.actualResumptionDate ?? String(c.request.get('effectiveDate') ?? ''),
        payrollPeriod,
        previousDepartmentId: Number(c.detail.get('currentDepartmentId')) || null,
        newDepartmentId: Number(c.detail.get('proposedDepartmentId')) || null,
      });
    }
    return { id: c.id, reference: c.detail.get('reference') ?? null, statusLabel: STATUS_LABELS[result.status], ...result };
  });
}

interface Names {
  company: Map<number, string>;
  department: Map<number, string>;
  employee: Map<number, Employee>;
}
const names = (): Names => ({ company: new Map(), department: new Map(), employee: new Map() });
async function nameOf(kind: 'company' | 'department', key: unknown, cache: Names, tx: Transaction) {
  const k = Number(key);
  if (!k) {
    return null;
  }
  if (!cache[kind].has(k)) {
    const row =
      kind === 'company' ? await Company.findByPk(k, { transaction: tx }) : await Department.findByPk(k, { transaction: tx });
    cache[kind].set(k, row?.name ?? '');
  }
  return cache[kind].get(k) || null;
}
async function personOf(key: unknown, cache: Names, tx: Transaction) {
  const k = Number(key);
  if (!k) {
    return null;
  }
  if (!cache.employee.has(k)) {
    const row = await Employee.findByPk(k, { attributes: ['id', 'firstName', 'lastName', 'staffId'], transaction: tx });
    if (row) {
      cache.employee.set(k, row);
    }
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
  if (a.stale) {
    return { ...base, stale: true };
  } // a former supervisor may only discard their draft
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
  const history = a.hr
    ? await MovementAudit.findAll({
        where: { resource: 'sm_requests', recordId: c.id },
        attributes: ['actorUserId', 'action', 'changes', 'createdAt'],
        order: [['id', 'ASC']],
        transaction: c.tx,
      })
    : undefined;
  const actorIds = [
    ...decisions.map((decision) => Number(decision.get('actorUserId'))),
    ...(history?.map((entry) => Number(entry.get('actorUserId'))) ?? []),
  ].filter(Boolean);
  const actors = actorIds.length
    ? await User.findAll({
        where: { id: { [Op.in]: [...new Set(actorIds)] } },
        attributes: ['id', 'firstName', 'lastName'],
        paranoid: false,
        transaction: c.tx,
      })
    : [];
  const actorNames = new Map(
    actors.map((actor) => [actor.id, `${actor.firstName ?? ''} ${actor.lastName ?? ''}`.trim() || null]),
  );
  const confidential = a.hr; // decision notes are HR-only
  const decisionRows = decisions.map((d) => ({
    stage: d.get('stageCode') ?? null,
    decision: d.get('decision'),
    cycle: d.get('approvalCycle') ?? null,
    requestRevision: d.get('requestRevision') ?? null,
    createdAt: d.get('createdAt'),
    actorName: actorNames.get(Number(d.get('actorUserId'))) ?? null,
    ...(confidential
      ? { actorUserId: d.get('actorUserId'), notes: d.get('notes') ?? null, evidence: d.get('evidence') ?? null }
      : {}),
  }));
  const lastReturn =
    a.maker && c.state === 'RETURNED'
      ? [...decisions].reverse().find((d) => ['RETURN', 'DECLINE'].includes(String(d.get('decision'))))
      : undefined;
  const snapshots =
    a.hr || a.maker
      ? await MovementAssignmentSnapshot.findAll({
          where: { requestId: c.id, kind: { [Op.in]: ['CURRENT', 'PROPOSED'] } },
          attributes: ['kind', 'assignment'],
          transaction: c.tx,
        })
      : [];
  const resumption = await MovementResumption.findByPk(c.id, {
    attributes: ['expectedDate', 'actualDate', 'confirmedAt', ...(a.hr ? ['lateReason', 'payrollPeriod'] : [])],
    transaction: c.tx,
  });
  const readiness = a.hr
    ? decisions
        .filter((d) => d.get('stageCode') === 'HR_MANAGER' && d.get('decision') === 'AUTHORIZE')
        .map((d) => (d.get('evidence') as { payrollReadiness?: object } | null)?.payrollReadiness)
        .filter(Boolean)
        .slice(-1)[0]
    : undefined;
  return {
    ...summary,
    resumption: resumption ?? null,
    payrollReadiness: readiness ?? null,
    form: a.hr || a.maker ? c.form : undefined,
    returnReason: lastReturn ? { reason: lastReturn.get('notes'), at: lastReturn.get('createdAt') } : undefined,
    decisions: decisionRows,
    snapshots,
    history: history?.map((entry) => ({
      actorName: actorNames.get(Number(entry.get('actorUserId'))) ?? null,
      action: entry.get('action'),
      changes: entry.get('changes'),
      createdAt: entry.get('createdAt'),
    })),
  };
}

export function readRequest(userId: number, requestId: number) {
  return transaction(userId, async (ctx, tx) => {
    const c = await loadCase(requestId, ctx, tx);
    const a = await access(c);
    if (a.stale) {
      throw ApiError.forbidden('You no longer supervise this employee. The draft can only be discarded.');
    }
    if (!a.read) {
      throw ApiError.notFound('Movement request not found');
    }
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
    incoming: { status: { [Op.in]: [HANDOFF, AWAITING] } },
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
    if (!ctx.capable) {
      throw ApiError.forbidden('Staff Movement access required');
    }
    const where = candidates(input.view, ctx, userId, input.status);
    const cache = names();
    const rows: Array<Awaited<ReturnType<typeof summarize>>> = [];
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
      if (!batch.length) {
        break;
      }
      for (const record of batch) {
        last = Number(record.get('id'));
        const c = await loadCase(last, ctx, tx);
        const a = await access(c);
        const visible = a.read || (input.view === 'drafts' && a.stale);
        if (!visible) {
          continue;
        }
        if (input.view === 'assigned' && !a.actions.includes('AUTHORIZE')) {
          continue;
        }
        if (input.view === 'incoming' && !a.receiver) {
          continue;
        }
        if (input.view === 'history' && c.detail.get('reference') == null) {
          continue;
        }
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
          ) {
            continue;
          }
        }
        if (total >= (input.page - 1) * input.rows && rows.length < input.rows) {
          rows.push(item);
        }
        total++;
      }
    }
    return { rows, total, page: input.page };
  });
}
