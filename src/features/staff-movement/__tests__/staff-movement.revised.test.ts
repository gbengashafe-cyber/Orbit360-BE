/**
 * Revision 2: supervisor initiation and HR authorization against the local MySQL database.
 * Every record is synthetic and removed in `after`. Existing development records are not touched.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { QueryTypes } from 'sequelize';
import { db } from '../../../db';
import { env } from '../../../config/env';
import { Company } from '../../company/company.model';
import { Department } from '../../department/department.model';
import { JobRole } from '../../job-role/job-role.model';
import { User } from '../../users/user.model';
import { Employee } from '../../employee/employee.model';
import { EmployeeService } from '../../employee/employee.service';
import { JobRolePermissions } from '../../permissions/permission.model';
import { NotificationService } from '../../notifications/notification.service';
import { startServer, authHeadersFor } from '../../notifications/__tests__/test-helpers';
import { MovementHrScope, MovementRequest } from '../staff-movement.models';
import { applyCommand, createDraft, listRequests, readRequest } from '../staff-movement.requests';
import { destinationDepartments, portalOptions, receivingSupervisors } from '../staff-movement.portal';
import { StaffMovementService } from '../staff-movement.service';
import { configurationHandlers } from '../staff-movement.configuration';
import { currentPayPeriod } from '../../payroll/payroll-transfer.guard';

const tag = randomUUID().slice(0, 8);
const ids = { users: [] as number[], roles: [] as number[], companies: [] as number[], requests: [] as number[] };
const org = { A: 0, B: 0, a1: 0, a2: 0, a3: 0, b1: 0 };
type Person = { user: number; employee: number };
const p: Record<string, Person> = {};
const roles: Record<string, number> = {};
const notified: unknown[] = [];
let seq = 0;

async function person(
  name: string,
  company: number,
  department: number,
  role: string,
  opts: { supervisor?: string; status?: string } = {},
) {
  const email = `sm-${tag}-${seq++}@example.invalid`;
  const user = await User.create({
    email,
    firstName: 'Test',
    lastName: name,
    password: 'not-a-login-hash', // NOSONAR: synthetic fixture account, never used to sign in
    status: 'ACTIVE',
  });
  ids.users.push(user.id);
  await db.query(
    "INSERT INTO employees (company_id,department_id,job_role_id,created_by,staff_id,email,first_name,last_name,phone,dob,hire_date,annual_basic_salary,nhf_applicable,status,supervisor_id,created_at,updated_at) VALUES (?,?,?,?,?,?,'Test',?,'000','1990-01-01','2020-01-01',0,0,?,?,NOW(),NOW())",
    {
      replacements: [
        company,
        department,
        roles[role],
        user.id,
        `${tag.slice(0, 5)}${seq}`,
        email,
        name,
        opts.status ?? 'ACTIVE',
        opts.supervisor ? p[opts.supervisor].employee : null,
      ],
    },
  );
  p[name] = { user: user.id, employee: (await Employee.findOne({ where: { email } }))!.id };
  await user.update({ employeeId: p[name].employee });
}
const scope = (who: string, authority: 'HR_OFFICER' | 'HR_MANAGER', companyId: number | null) =>
  MovementHrScope.create({
    userId: p[who].user,
    authority,
    companyId,
    startsOn: '2020-01-01',
    active: true,
    grantedBy: p[who].user,
  });
const form = (extra: object = {}) => ({
  destinationCompanyId: org.A,
  destinationDepartmentId: org.a2,
  receivingSupervisorId: p.receiverA.employee,
  expectedResumptionDate: '2090-02-01',
  reason: 'Operational need',
  ...extra,
});
const draft = async (who: string, subject: string, data: object = form()) => {
  const r = await createDraft(p[who].user, { employeeId: p[subject].employee, form: data });
  ids.requests.push(r.id);
  return r;
};
const act = (who: string, r: { id: number; revision: number }, action: string, extra: object = {}) =>
  applyCommand(p[who].user, r.id, { revision: r.revision, action, ...extra });
const status = async (id: number) => (await MovementRequest.findByPk(id))!.get('status');

before(async () => {
  assert.equal(env.DB_NAME, 'orbit_core_test');
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME));
  mock.method(NotificationService, 'notify', async (...args: unknown[]) => {
    notified.push(args);
    return { deliveries: [] };
  });
  org.A = (await Company.create({ name: 'SM A ' + tag })).id;
  org.B = (await Company.create({ name: 'SM B ' + tag })).id;
  ids.companies.push(org.A, org.B);
  org.a1 = (await Department.create({ name: 'Source', companyId: org.A })).id;
  org.a2 = (await Department.create({ name: 'Target', companyId: org.A })).id;
  org.a3 = (await Department.create({ name: 'Management', companyId: org.A })).id;
  org.b1 = (await Department.create({ name: 'Remote', companyId: org.B })).id;
  for (const [role, permissions] of Object.entries({
    plain: [],
    officer: ['REVIEW_STAFF_MOVEMENT'],
    manager: ['APPROVE_STAFF_MOVEMENT'],
    both: ['REVIEW_STAFF_MOVEMENT', 'APPROVE_STAFF_MOVEMENT'],
    config: ['MANAGE_STAFF_MOVEMENT_CONFIGURATION'],
    lead: ['SUPERVISE_EMPLOYEES'], // D21 supervisory eligibility
  })) {
    roles[role] = (await JobRole.create({ departmentId: org.a3, title: `SM ${role} ${tag}` })).id;
    ids.roles.push(roles[role]);
    for (const permission of permissions) await JobRolePermissions.create({ jobRoleId: roles[role], permission });
  }
  await person('supervisor', org.A, org.a3, 'plain');
  await person('other', org.A, org.a3, 'plain');
  for (const s of ['s1', 's2', 's3', 's4', 's5', 's6', 's7'])
    await person(s, org.A, org.a1, 'plain', { supervisor: 'supervisor' });
  await person('otherReport', org.A, org.a1, 'plain', { supervisor: 'other' });
  await person('receiverA', org.A, org.a2, 'lead');
  await person('receiverB', org.B, org.b1, 'lead');
  await person('inactive', org.A, org.a2, 'plain', { status: 'SUSPENDED' });
  await person('underling', org.A, org.a2, 'lead', { supervisor: 's1' });
  await person('officer', org.A, org.a3, 'officer');
  await person('officer2', org.A, org.a3, 'officer');
  await person('manager', org.A, org.a3, 'manager');
  await person('both', org.A, org.a3, 'both');
  await person('oneSide', org.A, org.a3, 'officer');
  await person('unscoped', org.A, org.a3, 'officer');
  await person('hrSupervisor', org.A, org.a3, 'both');
  await person('hrReport', org.A, org.a1, 'plain', { supervisor: 'hrSupervisor' });
  await person('configurator', org.A, org.a3, 'config');
  await scope('officer', 'HR_OFFICER', null);
  await scope('officer2', 'HR_OFFICER', null);
  await scope('manager', 'HR_MANAGER', org.A);
  await scope('manager', 'HR_MANAGER', org.B);
  await scope('both', 'HR_OFFICER', null);
  await scope('both', 'HR_MANAGER', null);
  await scope('oneSide', 'HR_OFFICER', org.A);
  await scope('hrSupervisor', 'HR_OFFICER', null);
  await scope('hrSupervisor', 'HR_MANAGER', null);
});

after(async () => {
  mock.restoreAll();
  try {
    await db.transaction(async (transaction) => {
      const del = (sql: string, replacements: Record<string, unknown>) => db.query(sql, { replacements, transaction });
      const r = { users: ids.users, roles: ids.roles, companies: ids.companies };
      const requests = 'SELECT id FROM sm_requests WHERE employee_id IN (SELECT id FROM employees WHERE created_by IN (:users))';
      await del(`DELETE FROM sm_approval_decisions WHERE request_id IN (${requests})`, r);
      await del(`DELETE FROM sm_assignment_snapshots WHERE request_id IN (${requests})`, r);
      await del(`DELETE FROM sm_audit_events WHERE actor_user_id IN (:users)`, r);
      await del(`DELETE FROM sm_request_details WHERE id IN (${requests})`, r);
      await del(`DELETE FROM sm_requests WHERE id IN (SELECT id FROM (${requests}) x)`, r);
      await del('DELETE FROM sm_hr_scopes WHERE user_id IN (:users)', r);
      await del('DELETE FROM notifications WHERE recipient_user_id IN (:users)', r);
      await del(
        'DELETE FROM employee_drafts WHERE request_id IN (SELECT id FROM employee_change_requests WHERE requested_by IN (:users))',
        r,
      );
      await del('DELETE FROM employee_change_requests WHERE requested_by IN (:users)', r);
      await del('UPDATE employees SET supervisor_id = NULL WHERE created_by IN (:users)', r);
      await del('DELETE FROM employees WHERE created_by IN (:users)', r);
      await del('DELETE FROM users WHERE id IN (:users)', r);
      await del('DELETE FROM job_role_permissions WHERE job_role_id IN (:roles)', r);
      await del('DELETE FROM job_roles WHERE id IN (:roles)', r);
      await del('DELETE FROM departments WHERE company_id IN (:companies)', r);
      await del('DELETE FROM companies WHERE id IN (:companies)', r);
    });
  } finally {
    await db.close();
  }
});

test('only the current supervisor can initiate; drafts persist without legacy workflows', async () => {
  await assert.rejects(createDraft(p.s2.user, { employeeId: p.s1.employee, form: {} }), { code: 403 }); // ordinary employee
  await assert.rejects(createDraft(p.s1.user, { employeeId: p.s1.employee, form: {} }), { code: 403 }); // self
  await assert.rejects(createDraft(p.officer.user, { employeeId: p.s1.employee, form: {} }), { code: 403 }); // HR, no relationship
  await assert.rejects(createDraft(p.other.user, { employeeId: p.s1.employee, form: {} }), { code: 403 }); // unrelated supervisor
  await assert.rejects(createDraft(p.hrSupervisor.user, { employeeId: p.s1.employee, form: {} }), { code: 403 });
  await assert.rejects(
    createDraft(p.supervisor.user, { employeeId: p.s1.employee, path: 'EMPLOYEE_VOLUNTARY', form: {} }),
    /no longer available/,
  );
  // An HR user who is a current supervisor initiates under the same supervisor rule (D1).
  const hrOwn = await draft('hrSupervisor', 'hrReport', {});
  await act('hrSupervisor', hrOwn, 'WITHDRAW');

  const race = await Promise.allSettled([
    createDraft(p.supervisor.user, { employeeId: p.s1.employee, form: {} }),
    createDraft(p.supervisor.user, { employeeId: p.s1.employee, form: {} }),
  ]);
  const won = race.filter((r) => r.status === 'fulfilled');
  assert.equal(won.length, 1);
  assert.equal((race.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code, 409);
  const first = (won[0] as PromiseFulfilledResult<{ id: number; revision: number }>).value;
  ids.requests.push(first.id);
  assert.equal((await MovementRequest.findByPk(first.id))!.get('workflowVersionId'), null);
  const saved = await act('supervisor', first, 'EDIT', { form: { destinationCompanyId: org.A }, savedStep: 1 });
  const view = (await readRequest(p.supervisor.user, first.id)) as { savedStep: number; form: object };
  assert.equal(view.savedStep, 1);
  assert.deepEqual(view.form, { destinationCompanyId: org.A });
  await assert.rejects(readRequest(p.s1.user, first.id), { code: 404 }); // subject (D9)
  await assert.rejects(readRequest(p.officer.user, first.id), { code: 404 }); // drafts are not in HR queues
  assert.equal((await listRequests(p.supervisor.user, { view: 'drafts' })).total, 1);
  assert.ok(!(await listRequests(p.officer.user, { view: 'assigned' })).rows.some((row) => row.id === first.id));
  await assert.rejects(act('supervisor', saved, 'SUBMIT'), /destination SBU, department and receiving supervisor/);
  await act('supervisor', saved, 'WITHDRAW');
  assert.equal(await status(first.id), 'WITHDRAWN');
});

test('destination validation for same-SBU and cross-SBU movements', async () => {
  const r = await draft('supervisor', 's2', {});
  const edit = (data: object) => act('supervisor', r, 'EDIT', { form: data });
  await assert.rejects(edit({ destinationCompanyId: 999999999 }), /existing destination SBU/);
  await assert.rejects(edit({ destinationCompanyId: org.B, destinationDepartmentId: org.a2 }), /does not belong/);
  await assert.rejects(edit({ destinationCompanyId: org.A, destinationDepartmentId: org.a1 }), /different from/);
  await assert.rejects(edit(form({ receivingSupervisorId: p.inactive.employee })), /active receiving supervisor/);
  await assert.rejects(edit(form({ receivingSupervisorId: p.receiverB.employee })), /active receiving supervisor/);
  await assert.rejects(edit(form({ receivingSupervisorId: p.s2.employee })), /themselves|active receiving/);
  await assert.rejects(
    edit(form({ destinationDepartmentId: org.a3, receivingSupervisorId: p.supervisor.employee })),
    /initiating supervisor/,
  );
  const cross = await edit(
    form({ destinationCompanyId: org.B, destinationDepartmentId: org.b1, receivingSupervisorId: p.receiverB.employee }),
  );
  const submitted = await act('supervisor', cross, 'SUBMIT');
  assert.equal(submitted.status, 'PENDING_HR_OFFICER_AUTHORIZATION');
  const view = (await readRequest(p.supervisor.user, r.id)) as unknown as { crossSbu: boolean; reference: string };
  assert.equal(view.crossSbu, true);
  assert.match(view.reference, /^ORB\/SM\/\d{4}\/\d{4,}$/);
  const category = await db.query<{ code: string }>(
    'SELECT c.code FROM sm_requests r JOIN sm_categories c ON c.id = r.category_id WHERE r.id = ?',
    { replacements: [r.id], type: QueryTypes.SELECT },
  );
  assert.equal(category[0].code, 'INTRAGROUP_TRANSFER');
  // One-sided scope cannot see or count a cross-SBU request (D20).
  await assert.rejects(readRequest(p.oneSide.user, r.id), { code: 404 });
  assert.ok(!(await listRequests(p.oneSide.user, { view: 'assigned' })).rows.some((row) => row.id === r.id));
  const authorized = await act('officer', submitted, 'AUTHORIZE');
  // D24 (Revision 3): cross-SBU HR Manager authorization requires explicit payroll readiness.
  await assert.rejects(act('manager', authorized, 'AUTHORIZE'), /payroll readiness/);
  const handed = await act('manager', authorized, 'AUTHORIZE', {
    payrollReadiness: { confirmed: true, payrollPeriod: currentPayPeriod() },
  });
  assert.equal(handed.status, 'PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE');
  assert.ok((await listRequests(p.receiverB.user, { view: 'incoming' })).rows.some((row) => row.id === r.id));

  // Circular reporting: s1 supervises `underling`, who cannot become s1's supervisor.
  const loop = await draft('supervisor', 's1', {});
  await assert.rejects(
    act('supervisor', loop, 'EDIT', { form: form({ receivingSupervisorId: p.underling.employee }) }),
    /circular/,
  );
  await act('supervisor', loop, 'WITHDRAW');
});

test('fixed sequence, separation of duties, concurrency and no employee changes', async () => {
  const before = await Employee.findByPk(p.s3.employee, { raw: true });
  let r = await draft('supervisor', 's3');
  r = await act('supervisor', r, 'SUBMIT');
  await assert.rejects(act('manager', r, 'AUTHORIZE'), { code: 403 }); // manager cannot act first
  await assert.rejects(act('s3', r, 'AUTHORIZE'), { code: 404 }); // subject
  await assert.rejects(act('supervisor', r, 'AUTHORIZE'), { code: 403 }); // initiator
  await assert.rejects(act('unscoped', r, 'AUTHORIZE'), { code: 404 }); // permission without scope cannot even read
  await assert.rejects(act('officer', { ...r, revision: r.revision - 1 }, 'AUTHORIZE'), { code: 409 });
  const contenders = await Promise.allSettled([act('officer', r, 'AUTHORIZE'), act('both', r, 'AUTHORIZE')]);
  assert.equal(contenders.filter((c) => c.status === 'fulfilled').length, 1);
  assert.equal((contenders.find((c) => c.status === 'rejected') as PromiseRejectedResult).reason.code, 409);
  r = (contenders.find((c) => c.status === 'fulfilled') as PromiseFulfilledResult<typeof r>).value;
  const officerDecision = await db.query<{ actor: number }>(
    "SELECT actor_user_id actor FROM sm_approval_decisions WHERE request_id = ? AND stage_code = 'HR_OFFICER'",
    { replacements: [r.id], type: QueryTypes.SELECT },
  );
  if (officerDecision[0].actor === p.both.user) await assert.rejects(act('both', r, 'AUTHORIZE'), { code: 403 });
  r = await act('manager', r, 'AUTHORIZE');
  assert.equal(r.status, 'PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE');
  await assert.rejects(act('manager', r, 'AUTHORIZE'), { code: 403 }); // no duplicate authorization
  const rows = await db.query<{ stage_code: string; approval_cycle: number; stage_id: number | null }>(
    'SELECT stage_code, approval_cycle, stage_id FROM sm_approval_decisions WHERE request_id = ? ORDER BY id',
    { replacements: [r.id], type: QueryTypes.SELECT },
  );
  assert.deepEqual(
    rows.map((d) => [d.stage_code, d.approval_cycle, d.stage_id]),
    [
      ['HR_OFFICER', 1, null],
      ['HR_MANAGER', 1, null],
    ],
  );
  assert.deepEqual(await Employee.findByPk(p.s3.employee, { raw: true }), before);
  const receiver = (await readRequest(p.receiverA.user, r.id)) as {
    decisions: { actorName?: string; notes?: unknown }[];
    form?: unknown;
    history?: unknown;
  };
  assert.equal(receiver.form, undefined);
  assert.equal(receiver.history, undefined);
  assert.ok(receiver.decisions.every((d) => !('notes' in d)));
  assert.ok(receiver.decisions.every((d) => d.actorName));
  const hrView = (await readRequest(p.officer.user, r.id)) as {
    history: { actorName?: string }[];
    decisions: { actorName?: string }[];
  };
  assert.ok(hrView.decisions.every((d) => d.actorName));
  assert.ok(hrView.history.every((entry) => entry.actorName));
  // HTTP: subject and ordinary employees see nothing; the assigned HR queue is scoped.
  const server = await startServer();
  try {
    const get = async (who: string, path: string) =>
      fetch(new URL('/api/v1/staff-movement/requests' + path, server.baseUrl), {
        headers: { ...authHeadersFor(p[who].user, (await User.findByPk(p[who].user))!.accessVersion), Connection: 'close' },
      });
    assert.equal((await get('s3', '/' + r.id)).status, 404);
    assert.equal((await get('s5', '')).status, 403);
    assert.equal((await get('s5', '/options')).status, 403);
    assert.equal((await get('receiverA', '/' + r.id)).status, 200);
    assert.equal((await get('other', '/' + r.id)).status, 404);
  } finally {
    await server.close();
  }
});

test('return restarts at HR Officer; cancellation follows D4 and releases the slot', async () => {
  let r = await draft('supervisor', 's4');
  r = await act('supervisor', r, 'SUBMIT');
  await assert.rejects(act('officer', r, 'RETURN'), /reason/);
  r = await act('officer', r, 'RETURN', { comments: 'Add more detail' });
  const returned = (await readRequest(p.supervisor.user, r.id)) as { returnReason: { reason: string } };
  assert.equal(returned.returnReason.reason, 'Add more detail');
  r = await act('supervisor', r, 'EDIT', { form: form({ reason: 'Updated reason' }) });
  r = await act('supervisor', r, 'RESUBMIT');
  assert.equal(r.status, 'PENDING_HR_OFFICER_AUTHORIZATION');
  // One account holding both HR permissions cannot authorize both stages of the same request.
  r = await act('both', r, 'AUTHORIZE');
  await assert.rejects(act('both', r, 'AUTHORIZE'), { code: 403 });
  r = await act('manager', r, 'RETURN', { comments: 'Confirm date' });
  r = await act('supervisor', r, 'RESUBMIT');
  // Earlier authorizations remain history and do not satisfy the new cycle.
  await assert.rejects(act('manager', r, 'AUTHORIZE'), { code: 403 });
  const history = await db.query<{ n: number }>('SELECT COUNT(*) n FROM sm_approval_decisions WHERE request_id = ?', {
    replacements: [r.id],
    type: QueryTypes.SELECT,
  });
  assert.equal(Number(history[0].n), 3);
  // After an HR Officer authorization only the HR Manager may cancel (D4).
  await assert.rejects(act('supervisor', r, 'CANCEL', { comments: 'No longer needed' }), { code: 403 });
  await assert.rejects(act('officer', r, 'CANCEL', { comments: 'No' }), { code: 403 });
  await assert.rejects(act('manager', r, 'CANCEL'), /reason/);
  r = await act('manager', r, 'CANCEL', { comments: 'Business change' });
  assert.equal(r.status, 'CANCELLED');
  await assert.rejects(act('officer', r, 'AUTHORIZE'), { code: 403 });
  // Slot released: a new request for the same employee is allowed.
  let next = await draft('supervisor', 's4');
  next = await act('supervisor', next, 'SUBMIT');
  next = await act('supervisor', next, 'CANCEL', { comments: 'Raised in error' }); // before HR Officer authorization
  assert.equal(next.status, 'CANCELLED');
  assert.ok((await listRequests(p.supervisor.user, { view: 'history' })).rows.some((row) => row.id === next.id));
});

test('a changed reporting line invalidates an outdated draft', async () => {
  const r = await draft('supervisor', 's5', {});
  await db.query('UPDATE employees SET supervisor_id = ? WHERE id = ?', { replacements: [p.other.employee, p.s5.employee] });
  try {
    await assert.rejects(readRequest(p.supervisor.user, r.id), /no longer supervise/);
    await assert.rejects(act('supervisor', r, 'EDIT', { form: {} }), { code: 403 });
    await assert.rejects(act('supervisor', r, 'SUBMIT'), { code: 403 });
    const drafts = await listRequests(p.supervisor.user, { view: 'drafts' });
    const stale = drafts.rows.find((row) => row.id === r.id)!;
    assert.deepEqual(stale.permittedActions, ['WITHDRAW']);
    assert.ok(!('employee' in stale));
    await act('supervisor', r, 'WITHDRAW');
  } finally {
    await db.query('UPDATE employees SET supervisor_id = ? WHERE id = ?', {
      replacements: [p.supervisor.employee, p.s5.employee],
    });
  }
});

test('legacy employee-created drafts are read-only and withdrawn only by scoped HR with a reason', async () => {
  const [requestId] = await db.query(
    "INSERT INTO sm_requests (employee_id, initiated_by, status, revision, created_at, updated_at) VALUES (?, ?, 'DRAFT', 1, NOW(), NOW())",
    { replacements: [p.s6.employee, p.s6.user], type: QueryTypes.INSERT },
  );
  ids.requests.push(Number(requestId));
  await db.query(
    "INSERT INTO sm_request_details (id, company_id, current_department_id, path, form, routing, created_at, updated_at) VALUES (?, ?, ?, 'EMPLOYEE_VOLUNTARY', JSON_OBJECT(), JSON_OBJECT('cycle', 0), NOW(), NOW())",
    { replacements: [requestId, org.A, org.a1] },
  );
  const legacy = { id: Number(requestId), revision: 1 };
  await assert.rejects(readRequest(p.s6.user, legacy.id), { code: 404 });
  await assert.rejects(act('s6', legacy, 'SUBMIT'), { code: 404 });
  await assert.rejects(act('supervisor', legacy, 'EDIT', { form: {} }), { code: 404 });
  const hrView = (await readRequest(p.officer.user, legacy.id)) as { legacy: boolean; permittedActions: string[] };
  assert.equal(hrView.legacy, true);
  assert.deepEqual(hrView.permittedActions, ['WITHDRAW']);
  await assert.rejects(act('officer', legacy, 'SUBMIT'), /read-only/);
  await assert.rejects(applyCommand(p.officer.user, legacy.id, { revision: 1, action: 'FORWARD' }), { code: 400 });
  await assert.rejects(act('officer', legacy, 'WITHDRAW'), /reason/);
  const done = await act('officer', legacy, 'WITHDRAW', { comments: 'Superseded employee-created request' });
  assert.equal(done.status, 'WITHDRAWN');
  const audit = await db.query<{ action: string }>(
    "SELECT JSON_UNQUOTE(JSON_EXTRACT(changes, '$.event')) action FROM sm_audit_events WHERE resource = 'sm_requests' AND record_id = ? ORDER BY id DESC LIMIT 1",
    { replacements: [legacy.id], type: QueryTypes.SELECT },
  );
  assert.equal(audit[0].action, 'LEGACY_WITHDRAWN');
});

test('employee amendments and submitted movements block each other (D19)', async () => {
  let r = await draft('supervisor', 's7');
  r = await act('supervisor', r, 'SUBMIT');
  await assert.rejects(
    EmployeeService.initiateEmployeeMaintenance({
      employeeId: p.s7.employee,
      payload: { lastName: 'Changed' },
      makerId: p.officer.user,
    }),
    /Staff Movement request in progress/,
  );
  // An amendment raised before the guard existed cannot be approved while the movement is open.
  await db.query(
    "INSERT INTO employee_change_requests (employee_id, requested_by, action_type, status, created_at) VALUES (?, ?, 'UPDATE', 'PENDING_APPROVAL', NOW())",
    { replacements: [p.s7.employee, p.officer.user] },
  );
  const [pending] = await db.query<{ id: number }>(
    "SELECT id FROM employee_change_requests WHERE employee_id = ? AND status = 'PENDING_APPROVAL'",
    { replacements: [p.s7.employee], type: QueryTypes.SELECT },
  );
  await assert.rejects(
    EmployeeService.approveMaintenance(pending.id, p.manager.user, 'ok'),
    /Staff Movement request in progress/,
  );
  // And the movement cannot advance while that amendment is pending.
  await assert.rejects(act('officer', r, 'AUTHORIZE'), /pending employee-record amendment/);
  const cancelled = await act('supervisor', r, 'CANCEL', { comments: 'Resolve amendment first' });
  assert.equal(cancelled.status, 'CANCELLED');
  let again = await draft('supervisor', 's7');
  await assert.rejects(act('supervisor', again, 'SUBMIT'), /pending employee-record amendment/);
  again = await act('supervisor', again, 'WITHDRAW');
  assert.equal(again.status, 'WITHDRAWN');
});

test('options are scoped to the supervisor and real organizational records', async () => {
  const options = await portalOptions(p.supervisor.user);
  assert.equal(options.capabilities.initiate, true);
  assert.deepEqual(
    options.team.map((t) => t.id).sort((a, b) => a - b),
    ['s1', 's2', 's3', 's4', 's5', 's6', 's7'].map((s) => p[s].employee).sort((a, b) => a - b),
  );
  assert.ok(options.companies.some((c) => c.id === org.B));
  const departments = await destinationDepartments(p.supervisor.user, { companyId: String(org.B) });
  assert.deepEqual(
    departments.map((d) => d.id),
    [org.b1],
  );
  const receivers = await receivingSupervisors(p.supervisor.user, {
    departmentId: String(org.a2),
    employeeId: String(p.s1.employee),
  });
  assert.ok(receivers.some((r) => r.id === p.receiverA.employee));
  assert.ok(!receivers.some((r) => r.id === p.inactive.employee));
  await assert.rejects(
    receivingSupervisors(p.supervisor.user, { departmentId: String(org.a2), employeeId: String(p.otherReport.employee) }),
    { code: 403 },
  );
  await assert.rejects(destinationDepartments(p.officer.user, { companyId: String(org.A) }), { code: 403 });
  const hr = await portalOptions(p.officer.user);
  assert.deepEqual(hr.team, []);
  assert.equal(hr.capabilities.hrOfficer, true);
  await assert.rejects(portalOptions(p.s2.user), { code: 403 }); // ordinary employee
});

test('legacy configuration is frozen and HR scope grants are administered explicitly', async () => {
  const invoke = async (handler: (typeof configurationHandlers)['create'], params: object, body: object = {}) => {
    let error: unknown;
    await handler(
      { params, body, user: { id: p.configurator.user } } as never,
      { json() {} } as never,
      ((e: unknown) => {
        error = e;
      }) as never,
    );
    return error as { code?: number; message?: string } | undefined;
  };
  for (const resource of ['workflows', 'hodAssignments', 'approverAssignments', 'delegations'])
    assert.match(String((await invoke(configurationHandlers.create, { resource }))?.message), /frozen/);
  assert.match(String((await invoke(configurationHandlers.createVersion, { workflowId: '1' }))?.message), /frozen/);
  assert.match(
    String((await invoke(configurationHandlers.activateVersion, { workflowId: '1', versionId: '1' }))?.message),
    /frozen/,
  );
  const manage = <T>(fn: (s: StaffMovementService) => Promise<T>) => StaffMovementService.configure(p.configurator.user, fn);
  const grant = (input: object) =>
    manage((s) => s.grantHrScope({ authority: 'HR_OFFICER', startsOn: '2020-01-01', ...input } as never));
  await assert.rejects(grant({ userId: p.configurator.user, companyId: org.A }), /yourself/);
  const groupScope = await grant({ userId: p.unscoped.user, companyId: null });
  assert.equal(groupScope.get('companyId'), null);
  await manage((s) => s.revokeHrScope(Number(groupScope.get('id'))));
  const otherCompanyScope = await grant({ userId: p.unscoped.user, companyId: org.B });
  assert.equal(otherCompanyScope.get('companyId'), org.B);
  await manage((s) => s.revokeHrScope(Number(otherCompanyScope.get('id'))));
  await assert.rejects(grant({ userId: p.s1.user, companyId: org.A }), /matching HR permission/);
  const row = await grant({ userId: p.unscoped.user, companyId: org.A });
  assert.ok((await listRequests(p.unscoped.user, { view: 'accessible' })).total >= 0);
  await manage((s) => s.revokeHrScope(Number(row.get('id'))));
  await assert.rejects(listRequests(p.unscoped.user, { view: 'accessible' }), { code: 403 });
});

test('Revision 5 dispatches scoped Staff Movement events and never sends internal stages to the employee', async () => {
  await new Promise((resolve) => setImmediate(resolve));
  const movement = notified.filter((args) =>
    ['SUBMITTED', 'RESUBMITTED', 'HR_OFFICER_AUTHORIZED', 'HR_MANAGER_AUTHORIZED', 'RETURNED', 'CANCELLED'].includes(
      String((args as unknown[])[0]),
    ),
  ) as [string, { userId: number; employeeId: number; occurrence: number }][];
  assert.ok(movement.some(([event]) => event === 'SUBMITTED'));
  assert.ok(movement.some(([event]) => event === 'HR_OFFICER_AUTHORIZED'));
  assert.ok(movement.some(([event]) => event === 'HR_MANAGER_AUTHORIZED'));
  assert.ok(movement.some(([event]) => event === 'RESUBMITTED'));
  for (const [event, payload] of movement) {
    const subjectUser = Object.values(p).find(({ employee }) => employee === payload.employeeId)?.user;
    assert.notEqual(payload.userId, subjectUser, `${event} must not notify the subject employee`);
    assert.ok(payload.occurrence > 0);
  }
  const rows = await db.query<{ n: number }>(
    "SELECT COUNT(*) n FROM notifications WHERE entity_type = 'staff_movement' AND recipient_user_id IN (:users)",
    { replacements: { users: ids.users }, type: QueryTypes.SELECT },
  );
  assert.equal(Number(rows[0].n), 0); // notify is mocked; persistence is covered by NotificationService integration tests.
});
