/**
 * Revision 3: receiving supervisor acceptance, resumption, automatic reassignment and payroll safety on local MySQL.
 * Every record is synthetic (fresh SBUs, departments, roles and people) and removed in `after`.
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
import { PayrollService } from '../../payroll/payroll.service';
import { PayrollRepository } from '../../payroll/payroll.repository';
import { currentPayPeriod, shiftPeriod } from '../../payroll/payroll-transfer.guard';
import { AuthorizationService } from '../../../pending-authorization/pending-authorization.service';
import { MovementHrScope, MovementRequest, MovementResumption } from '../staff-movement.models';
import { applyCommand, createDraft, readRequest } from '../staff-movement.requests';
import { receivingSupervisors } from '../staff-movement.portal';
import { resolveRecipients } from '../staff-movement.events';
import { businessDate } from '../staff-movement.intake';
import * as scope from '../staff-movement.scope';
import { EmployeeRepository } from '../../employee/employee.repository';

const tag = randomUUID().slice(0, 6);
const users: number[] = [],
  roles: number[] = [],
  companies: number[] = [];
const org = { A: 0, B: 0, a1: 0, a2: 0, a3: 0, b1: 0 };
const role: Record<string, number> = {};
const p: Record<string, { user: number; employee: number }> = {};
let seq = 0;
const today = businessDate();
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const P = currentPayPeriod();
const Q = shiftPeriod(P, -1);

async function person(name: string, company: number, dept: number, r: string, supervisor?: string, status = 'ACTIVE') {
  const email = `rv3-${tag}-${seq++}@example.invalid`;
  const user = await User.create({
    email,
    firstName: 'Rev3',
    lastName: name,
    password: 'not-a-login-hash', // NOSONAR: synthetic fixture account, never used to sign in
    status: 'ACTIVE',
  });
  users.push(user.id);
  await db.query(
    "INSERT INTO employees (company_id,department_id,job_role_id,created_by,staff_id,email,first_name,last_name,phone,dob,hire_date,annual_basic_salary,nhf_applicable,status,supervisor_id,bank_name,account_name,created_at,updated_at) VALUES (?,?,?,?,?,?,'Rev3',?,'000','1990-01-01','2020-01-01',1200000,0,?,?,'TEST BANK','REV3 FIXTURE',NOW(),NOW())",
    {
      replacements: [
        company,
        dept,
        role[r],
        user.id,
        `${tag.slice(0, 5)}${seq}`,
        email,
        name,
        status,
        supervisor ? p[supervisor].employee : null,
      ],
    },
  );
  p[name] = { user: user.id, employee: (await Employee.findOne({ where: { email } }))!.id };
  await user.update({ employeeId: p[name].employee });
}
const setStatus = (who: string, status: string) =>
  db.query('UPDATE employees SET status = ? WHERE id = ?', { replacements: [status, p[who].employee] });
const act = (who: string, r: { id: number; revision: number }, action: string, extra: object = {}) =>
  applyCommand(p[who].user, r.id, { revision: r.revision, action, ...extra });
const formFor = (cross: boolean, expected: string) =>
  cross
    ? {
        destinationCompanyId: org.B,
        destinationDepartmentId: org.b1,
        receivingSupervisorId: p.receiverB.employee,
        expectedResumptionDate: expected,
        reason: 'Group transfer',
      }
    : {
        destinationCompanyId: org.A,
        destinationDepartmentId: org.a2,
        receivingSupervisorId: p.receiverA.employee,
        expectedResumptionDate: expected,
        reason: 'Team change',
      };
async function handoff(subject: string, cross = false, expected = today, period = P) {
  let r = await createDraft(p.supervisor.user, { employeeId: p[subject].employee, form: formFor(cross, expected) });
  r = await act('supervisor', r, 'SUBMIT');
  r = await act('officer', r, 'AUTHORIZE');
  return act('manager', r, 'AUTHORIZE', cross ? { payrollReadiness: { confirmed: true, payrollPeriod: period } } : {});
}
const emp = (who: string) => Employee.findByPk(p[who].employee, { raw: true }) as unknown as Promise<Record<string, unknown>>;
const generate = (companyId: number, payPeriod: string) =>
  PayrollService.generateBatch({ payPeriod: payPeriod as never, makerId: p.officer.user, overwrite: false, companyId });
const payrollOf = (who: string) =>
  db.query<{ pay_period: string; company_id: number }>(
    'SELECT pb.pay_period, p.company_id FROM payrolls p JOIN payroll_batches pb ON pb.batch_id = p.batch_id WHERE p.employee_id = ? ORDER BY pb.pay_period',
    { replacements: [p[who].employee], type: QueryTypes.SELECT },
  );

before(async () => {
  assert.equal(env.DB_NAME, 'orbit_core_test');
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME));
  mock.method(NotificationService, 'notify', async () => ({ deliveries: [] }));
  org.A = (await Company.create({ name: 'RV3 A ' + tag })).id;
  org.B = (await Company.create({ name: 'RV3 B ' + tag })).id;
  companies.push(org.A, org.B);
  org.a1 = (await Department.create({ name: 'Source', companyId: org.A })).id;
  org.a2 = (await Department.create({ name: 'Target', companyId: org.A })).id;
  org.a3 = (await Department.create({ name: 'Management', companyId: org.A })).id;
  org.b1 = (await Department.create({ name: 'Remote', companyId: org.B })).id;
  for (const [name, permissions] of Object.entries({
    plain: [],
    lead: ['SUPERVISE_EMPLOYEES'],
    officer: ['REVIEW_STAFF_MOVEMENT'],
    manager: ['APPROVE_STAFF_MOVEMENT'],
  })) {
    role[name] = (await JobRole.create({ departmentId: org.a3, title: `RV3 ${name} ${tag}` })).id;
    roles.push(role[name]);
    for (const permission of permissions) await JobRolePermissions.create({ jobRoleId: role[name], permission });
  }
  await person('supervisor', org.A, org.a3, 'plain');
  for (const s of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'x1', 'x2', 'x3', 'x4', 'x6'])
    await person(s, org.A, org.a1, 'plain', 'supervisor');
  await person('s5report', org.A, org.a1, 'plain', 's5'); // D18
  await person('receiverA', org.A, org.a2, 'lead'); // newly appointed: permission, no reports
  await person('plainA2', org.A, org.a2, 'plain'); // ordinary employee: not eligible
  await person('veteranA2', org.A, org.a2, 'plain'); // eligible through an approved reporting line
  await person('veteranReport', org.A, org.a3, 'plain', 'veteranA2');
  await person('receiverB', org.B, org.b1, 'lead');
  await person('officer', org.A, org.a3, 'officer');
  await person('manager', org.A, org.a3, 'manager');
  await person('narrowHr', org.A, org.a3, 'officer');
  const grant = (who: string, authority: string, companyId: number | null) =>
    MovementHrScope.create({
      userId: p[who].user,
      authority,
      companyId,
      startsOn: '2020-01-01',
      active: true,
      grantedBy: p.officer.user,
    });
  await grant('officer', 'HR_OFFICER', null);
  await grant('manager', 'HR_MANAGER', null);
  await grant('narrowHr', 'HR_OFFICER', org.A);
});

after(async () => {
  mock.restoreAll();
  try {
    await db.transaction(async (transaction) => {
      const r = { users, roles, companies };
      const del = (sql: string) => db.query(sql, { replacements: r, transaction });
      const emps = 'SELECT id FROM employees WHERE created_by IN (:users)';
      const reqs = `SELECT id FROM sm_requests WHERE employee_id IN (${emps})`;
      await del(`DELETE FROM sm_resumptions WHERE request_id IN (${reqs})`);
      await del(`DELETE FROM sm_approval_decisions WHERE request_id IN (${reqs})`);
      await del(`DELETE FROM sm_assignment_snapshots WHERE request_id IN (${reqs})`);
      await del('DELETE FROM sm_audit_events WHERE actor_user_id IN (:users)');
      await del(`DELETE FROM sm_request_details WHERE id IN (${reqs})`);
      await del(`DELETE FROM sm_requests WHERE id IN (SELECT id FROM (${reqs}) x)`);
      await del('DELETE FROM sm_hr_scopes WHERE user_id IN (:users)');
      await del(`DELETE FROM employee_assignment_history WHERE employee_id IN (${emps})`);
      await del(`DELETE FROM leaves WHERE employee_id IN (${emps})`);
      await del(`DELETE FROM loan_payments WHERE company_id IN (:companies)`).catch(() => undefined);
      await del(`DELETE FROM payrolls WHERE employee_id IN (${emps}) OR company_id IN (:companies)`);
      await del('DELETE FROM payroll_batches WHERE company_id IN (:companies)');
      await del('DELETE FROM notifications WHERE recipient_user_id IN (:users)');
      await del(
        'DELETE FROM employee_drafts WHERE request_id IN (SELECT id FROM employee_change_requests WHERE requested_by IN (:users))',
      );
      await del('DELETE FROM employee_change_requests WHERE requested_by IN (:users)');
      await del('UPDATE employees SET supervisor_id = NULL WHERE created_by IN (:users)');
      await del('DELETE FROM employees WHERE created_by IN (:users)');
      await del('DELETE FROM users WHERE id IN (:users)');
      await del('DELETE FROM job_role_permissions WHERE job_role_id IN (:roles)');
      await del('DELETE FROM job_roles WHERE id IN (:roles)');
      await del('DELETE FROM departments WHERE company_id IN (:companies)');
      await del('DELETE FROM companies WHERE id IN (:companies)');
    });
  } finally {
    await db.close();
  }
});

test('D21: only authoritatively eligible receiving supervisors can be selected', async () => {
  const draft = await createDraft(p.supervisor.user, { employeeId: p.s1.employee, form: {} });
  await assert.rejects(
    act('supervisor', draft, 'EDIT', { form: { ...formFor(false, today), receivingSupervisorId: p.plainA2.employee } }),
    /not authorized to supervise/,
  );
  let r = await act('supervisor', draft, 'EDIT', {
    form: { ...formFor(false, today), receivingSupervisorId: p.veteranA2.employee },
  });
  r = await act('supervisor', r, 'EDIT', { form: formFor(false, today) }); // newly appointed (permission)
  const offered = await receivingSupervisors(p.supervisor.user, {
    departmentId: String(org.a2),
    employeeId: String(p.s1.employee),
  });
  const ids = offered.map((o) => o.id);
  assert.ok(ids.includes(p.receiverA.employee) && ids.includes(p.veteranA2.employee));
  assert.ok(!ids.includes(p.plainA2.employee));
  await act('supervisor', r, 'WITHDRAW');
});

test('acceptance and decline: designated receiver only, no employee change, decline returns to the initiator', async () => {
  const before = await emp('s1');
  let r = await handoff('s1');
  await assert.rejects(act('veteranA2', r, 'ACCEPT'), { code: 404 }); // unrelated supervisor
  await assert.rejects(act('receiverA', r, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), { code: 403 });
  await assert.rejects(act('receiverA', r, 'DECLINE'), /reason/);
  r = await act('receiverA', r, 'DECLINE', { comments: 'Team at capacity this month' });
  assert.equal(r.status, 'RETURNED');
  r = await act('supervisor', r, 'RESUBMIT');
  assert.equal(r.status, 'PENDING_HR_OFFICER_AUTHORIZATION');
  r = await act('officer', r, 'AUTHORIZE');
  r = await act('manager', r, 'AUTHORIZE');
  r = await act('receiverA', r, 'ACCEPT');
  assert.equal(r.status, 'AWAITING_RESUMPTION');
  assert.deepEqual(await emp('s1'), before);
  // D17 setup: a pending leave decided by the current supervisor.
  await db.query(
    "INSERT INTO leaves (employee_id, start_date, end_date, type, status, created_at, updated_at) VALUES (?, ?, ?, 'annual', 'PENDING_APPROVAL', NOW(), NOW())",
    {
      replacements: [p.s1.employee, addDays(today, 30), addDays(today, 31)],
    },
  );
  const leavesFor = async (who: string) => {
    const { breakdown } = await AuthorizationService.getBadgeCounts([], p[who].user, p[who].employee);
    return Object.entries(breakdown)
      .filter(([k]) => /leave/i.test(k))
      .reduce((n, [, v]) => n + Number(v), 0);
  };
  const oldBefore = await leavesFor('supervisor');
  const newBefore = await leavesFor('receiverA');

  // Same-SBU completion.
  await assert.rejects(act('officer', r, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), { code: 403 });
  const userBefore = await User.findByPk(p.s1.user, { raw: true });
  const done = await act('receiverA', r, 'CONFIRM_RESUMPTION', { actualResumptionDate: today });
  assert.equal(done.status, 'COMPLETED');
  const after = await emp('s1');
  assert.equal(after.departmentId, org.a2);
  assert.equal(after.supervisorId, p.receiverA.employee);
  assert.equal(after.companyId, org.A);
  for (const field of ['id', 'staffId', 'jobRoleId', 'annualBasicSalary', 'hireDate', 'email', 'status'])
    assert.deepEqual(after[field], before[field], field);
  const userAfter = await User.findByPk(p.s1.user, { raw: true });
  assert.equal(userAfter!.employeeId, userBefore!.employeeId);
  assert.equal(userAfter!.password, userBefore!.password);
  const history = await db.query<Record<string, unknown>>(
    "SELECT * FROM employee_assignment_history WHERE employee_id = ? AND source = 'STAFF_MOVEMENT'",
    { replacements: [p.s1.employee], type: QueryTypes.SELECT },
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].previous_department_id, org.a1);
  assert.equal(history[0].new_supervisor_id, p.receiverA.employee);
  const resumption = (await MovementResumption.findByPk(r.id, { raw: true })) as unknown as Record<string, unknown>;
  assert.equal(resumption.expectedDate, today);
  assert.equal(resumption.actualDate, today);
  assert.ok(resumption.confirmedAt instanceof Date);
  const slot = await db.query<{ slot: number | null }>('SELECT active_slot slot FROM sm_requests WHERE id = ?', {
    replacements: [r.id],
    type: QueryTypes.SELECT,
  });
  assert.equal(slot[0].slot, null);
  await assert.rejects(act('receiverA', done, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), { code: 403 }); // no repeat
  // D17: the pending leave moved to the new supervisor; the old one lost it.
  assert.equal(await leavesFor('supervisor'), oldBefore - 1);
  assert.equal(await leavesFor('receiverA'), newBefore + 1);
  // D8: a completed movement is immutable; a reversal is a new request by the new supervisor.
  await assert.rejects(act('supervisor', done, 'CANCEL', { comments: 'Undo' }), { code: 403 });
  const reversal = await createDraft(p.receiverA.user, { employeeId: p.s1.employee, form: {} });
  assert.equal(reversal.status, 'DRAFT');
  await act('receiverA', reversal, 'WITHDRAW');
});

test('early resumption needs HR authorization; late resumption needs a reason; dates stay distinct', async () => {
  let early = await handoff('s2', false, addDays(today, 7));
  early = await act('receiverA', early, 'ACCEPT');
  await assert.rejects(act('receiverA', early, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /HR authorization/);
  await assert.rejects(act('receiverA', early, 'AUTHORIZE_RESUMPTION_DATE', { revisedResumptionDate: today, comments: 'x' }), {
    code: 403,
  });
  await assert.rejects(act('officer', early, 'AUTHORIZE_RESUMPTION_DATE', { revisedResumptionDate: today }), /reason/);
  early = await act('officer', early, 'AUTHORIZE_RESUMPTION_DATE', {
    revisedResumptionDate: today,
    comments: 'Handover finished early',
  });
  assert.equal(early.status, 'AWAITING_RESUMPTION');
  early = await act('receiverA', early, 'CONFIRM_RESUMPTION', { actualResumptionDate: today });
  const e = (await MovementResumption.findByPk(early.id, { raw: true })) as unknown as Record<string, unknown>;
  assert.equal(e.expectedDate, addDays(today, 7));
  assert.equal(e.actualDate, today);
  assert.ok(e.dateAuthorizationId);

  let late = await handoff('s3');
  late = await act('receiverA', late, 'ACCEPT');
  await db.query('UPDATE sm_requests SET effective_date = ? WHERE id = ?', { replacements: [addDays(today, -1), late.id] });
  await assert.rejects(act('receiverA', late, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /late resumption/);
  late = await act('receiverA', late, 'CONFIRM_RESUMPTION', { actualResumptionDate: today, comments: 'Transport delay' });
  const l = (await MovementResumption.findByPk(late.id, { raw: true })) as unknown as Record<string, unknown>;
  assert.equal(l.lateReason, 'Transport delay');
  assert.equal(l.expectedDate, addDays(today, -1));
});

test('failure to resume, direct reports, stale source, amendments, concurrency and rollback', async () => {
  let fail = await handoff('s4');
  fail = await act('receiverA', fail, 'ACCEPT');
  await assert.rejects(act('officer', fail, 'CANCEL', { comments: 'No show' }), { code: 403 });
  fail = await act('manager', fail, 'CANCEL', { comments: 'Employee did not resume' }); // D7
  assert.equal(fail.status, 'CANCELLED');
  assert.equal((await emp('s4')).departmentId, org.a1);

  let lead = await handoff('s5');
  lead = await act('receiverA', lead, 'ACCEPT');
  await assert.rejects(act('receiverA', lead, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /direct reports/); // D18

  let stale = await handoff('s6');
  stale = await act('receiverA', stale, 'ACCEPT');
  await db.query('UPDATE employees SET department_id = ? WHERE id = ?', { replacements: [org.a3, p.s6.employee] });
  await assert.rejects(act('receiverA', stale, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /changed after approval/);
  await db.query('UPDATE employees SET department_id = ? WHERE id = ?', { replacements: [org.a1, p.s6.employee] });

  // D19 inside completion.
  let amend = await handoff('s8');
  amend = await act('receiverA', amend, 'ACCEPT');
  await db.query(
    "INSERT INTO employee_change_requests (employee_id, requested_by, action_type, status, created_at) VALUES (?, ?, 'UPDATE', 'PENDING_APPROVAL', NOW())",
    {
      replacements: [p.s8.employee, p.officer.user],
    },
  );
  await assert.rejects(
    act('receiverA', amend, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }),
    /pending employee-record amendment/,
  );

  // Injected failure rolls everything back.
  const before = await emp('s6');
  const failing = mock.method(MovementResumption, 'create', async () => {
    throw new Error('injected failure');
  });
  await assert.rejects(act('receiverA', stale, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /injected failure/);
  failing.mock.restore();
  assert.deepEqual(await emp('s6'), before);
  assert.equal((await MovementRequest.findByPk(stale.id))!.get('status'), 'AWAITING_RESUMPTION');
  const history = await db.query<{ n: number }>('SELECT COUNT(*) n FROM employee_assignment_history WHERE employee_id = ?', {
    replacements: [p.s6.employee],
    type: QueryTypes.SELECT,
  });
  assert.equal(Number(history[0].n), 0);

  // Concurrent confirmations: exactly one succeeds.
  const race = await Promise.allSettled([
    act('receiverA', stale, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }),
    act('receiverA', stale, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }),
  ]);
  assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((race.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason.code, 409);
  const once = await db.query<{ n: number }>('SELECT COUNT(*) n FROM employee_assignment_history WHERE employee_id = ?', {
    replacements: [p.s6.employee],
    type: QueryTypes.SELECT,
  });
  assert.equal(Number(once[0].n), 1);
});

test('cross-SBU completion is payroll-safe and payroll eligibility follows the SBU (D22–D26)', async () => {
  // Origin payroll history: x4 paid two periods ago but not last period; x3 never paid.
  await setStatus('x3', 'CANCELLED');
  const older = await generate(org.A, shiftPeriod(P, -2));
  await setStatus('x4', 'CANCELLED');
  const last = await generate(org.A, Q);
  await PayrollService.approveBatch({ id: last.id, checkerId: p.manager.user, approverNote: 'ok' });
  await setStatus('x4', 'ACTIVE');
  assert.ok(older.id && last.id);

  let x1 = await handoff('x1', true);
  const hrView = (await readRequest(p.officer.user, x1.id)) as unknown as { payrollReadiness: { payrollPeriod: string } };
  assert.equal(hrView.payrollReadiness.payrollPeriod, P);
  x1 = await act('receiverB', x1, 'ACCEPT');
  x1 = await act('receiverB', x1, 'CONFIRM_RESUMPTION', { actualResumptionDate: today });
  assert.equal(x1.status, 'COMPLETED');
  const moved = await emp('x1');
  assert.equal(moved.companyId, org.B);
  const movementHistory = await db.query<{ payroll_start_period: string }>(
    'SELECT payroll_start_period FROM employee_assignment_history WHERE employee_id = ? AND source = ?',
    { replacements: [p.x1.employee, 'STAFF_MOVEMENT'], type: QueryTypes.SELECT },
  );
  assert.equal(movementHistory[0].payroll_start_period, P);
  assert.equal(moved.departmentId, org.b1);
  assert.equal(moved.annualBasicSalary, (await emp('x2')).annualBasicSalary);

  // Origin generates P without x1; then x2 (now paid P by A) cannot move for P.
  await setStatus('x3', 'CANCELLED');
  await setStatus('x4', 'CANCELLED');
  const originP = await generate(org.A, P);
  await setStatus('x3', 'ACTIVE');
  await setStatus('x4', 'ACTIVE');
  assert.ok(!(await payrollOf('x1')).some((row) => row.pay_period === P));
  // D25: an unguarded SBU change (simulated) must be resolved before the destination generates payroll.
  await db.query('UPDATE employees SET company_id = ?, department_id = ? WHERE id = ?', {
    replacements: [org.B, org.b1, p.x2.employee],
  });
  await assert.rejects(generate(org.B, P), /already included in another company's payroll/);
  await db.query('UPDATE employees SET company_id = ?, department_id = ? WHERE id = ?', {
    replacements: [org.A, org.a1, p.x2.employee],
  });
  const destinationP = await generate(org.B, P);
  assert.ok(originP.id && destinationP.id);
  const x1Rows = await payrollOf('x1');
  assert.deepEqual(
    x1Rows.map((row) => [row.pay_period, row.company_id]),
    [
      [shiftPeriod(P, -2), org.A],
      [Q, org.A],
      [P, org.B],
    ],
  );
  const x2Rows = await payrollOf('x2');
  assert.equal(x2Rows.filter((row) => row.pay_period === P).length, 1); // no duplicate
  assert.equal(x2Rows.find((row) => row.pay_period === P)!.company_id, org.A);
  const payslips = await PayrollRepository.getByEmployee({ employeeId: p.x1.employee, filters: {}, rows: 10, page: 1 });
  assert.ok(JSON.stringify(payslips).includes(Q)); // approved history stays visible after the transfer

  let x2 = await handoff('x2', true);
  x2 = await act('receiverB', x2, 'ACCEPT');
  await assert.rejects(act('receiverB', x2, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }), /already includes/);
  let x3 = await handoff('x3', true);
  x3 = await act('receiverB', x3, 'ACCEPT');
  await assert.rejects(
    act('receiverB', x3, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }),
    /destination SBU has already generated/,
  );
  let x4 = await handoff('x4', true, today, shiftPeriod(P, 1)); // destination has no batch for P+1
  x4 = await act('receiverB', x4, 'ACCEPT');
  await assert.rejects(
    act('receiverB', x4, 'CONFIRM_RESUMPTION', { actualResumptionDate: today }),
    /originating SBU has not yet generated/,
  );
  assert.equal((await emp('x4')).companyId, org.A);

  // Same-SBU movement is not affected by payroll checks (s7 has no payroll rows and no readiness needed).
  let s7 = await handoff('s7');
  s7 = await act('receiverA', s7, 'ACCEPT');
  assert.equal((await act('receiverA', s7, 'CONFIRM_RESUMPTION', { actualResumptionDate: today })).status, 'COMPLETED');

  // Employee Management SBU changes follow the same guard and record history (D26).
  await act('manager', x3, 'CANCEL', { comments: 'Payroll period closed' });
  const blocked = await EmployeeService.initiateEmployeeMaintenance({
    employeeId: p.x3.employee,
    payload: { companyId: org.B, departmentId: org.b1, supervisorId: p.receiverB.employee },
    makerId: p.officer.user,
  });
  await assert.rejects(
    EmployeeService.approveMaintenance(blocked.id, p.manager.user, 'ok'),
    /destination SBU has already generated/,
  );
  const allowed = await EmployeeService.initiateEmployeeMaintenance({
    employeeId: p.x6.employee,
    payload: { companyId: org.B, departmentId: org.b1, supervisorId: p.receiverB.employee },
    makerId: p.officer.user,
  });
  await EmployeeService.approveMaintenance(allowed.id, p.manager.user, 'ok');
  assert.equal((await emp('x6')).companyId, org.B);
  const emHistory = await db.query<{ source: string; payroll_start_period: string }>(
    'SELECT source, payroll_start_period FROM employee_assignment_history WHERE employee_id = ?',
    {
      replacements: [p.x6.employee],
      type: QueryTypes.SELECT,
    },
  );
  assert.deepEqual(
    emHistory.map((h) => h.source),
    ['EMPLOYEE_MAINTENANCE'],
  );
  assert.equal(emHistory[0].payroll_start_period, shiftPeriod(P, 1));
});

test('event recipients use explicit HR scope and never include the employee before completion', async () => {
  const ctx = {
    companies: [org.A, org.B],
    makerUserId: p.supervisor.user,
    subjectEmployeeId: p.x1.employee,
    receiverEmployeeId: p.receiverB.employee,
    currentSupervisorEmployeeId: p.supervisor.employee,
    handedOff: true,
  };
  const tx = await db.transaction();
  try {
    const accepted = await resolveRecipients('ACCEPTED', ctx, tx);
    assert.ok(accepted.includes(p.supervisor.user) && accepted.includes(p.officer.user) && accepted.includes(p.manager.user));
    assert.ok(!accepted.includes(p.narrowHr.user)); // scope covers only SBU A
    assert.ok(!accepted.includes(p.x1.user));
    const completed = await resolveRecipients('COMPLETED', ctx, tx);
    assert.ok(completed.includes(p.x1.user));
    const payroll = await resolveRecipients('PAYROLL_ELIGIBILITY_REASSIGNED', ctx, tx);
    assert.ok(!payroll.includes(p.x1.user) && payroll.includes(p.manager.user));
  } finally {
    await tx.rollback();
  }
});

function gate() {
  let open!: () => void;
  let reach!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  const reached = new Promise<void>((r) => (reach = r));
  return { open, opened, reach, reached };
}
const stillPending = (promise: Promise<unknown>, ms = 800) =>
  Promise.race([
    promise.then(
      () => 'settled',
      () => 'settled',
    ),
    new Promise((resolve) => setTimeout(() => resolve('pending'), ms)),
  ]);

test('payroll generation and cross-SBU completion serialize in both orders (no wrong SBU ownership)', async () => {
  const C = (await Company.create({ name: 'RV3 C ' + tag })).id;
  const D = (await Company.create({ name: 'RV3 D ' + tag })).id;
  companies.push(C, D);
  const c1 = (await Department.create({ name: 'Origin', companyId: C })).id;
  const d1 = (await Department.create({ name: 'Destination', companyId: D })).id;
  await person('y1', C, c1, 'plain', 'supervisor');
  await person('y2', C, c1, 'plain', 'supervisor');
  await person('receiverD', D, d1, 'lead');
  await generate(C, Q); // payroll history: both paid for Q by C
  const accepted = async (who: string, period: string) => {
    let r = await createDraft(p.supervisor.user, {
      employeeId: p[who].employee,
      form: {
        destinationCompanyId: D,
        destinationDepartmentId: d1,
        receivingSupervisorId: p.receiverD.employee,
        expectedResumptionDate: today,
        reason: 'Race check',
      },
    });
    r = await act('supervisor', r, 'SUBMIT');
    r = await act('officer', r, 'AUTHORIZE');
    r = await act('manager', r, 'AUTHORIZE', { payrollReadiness: { confirmed: true, payrollPeriod: period } });
    return act('receiverD', r, 'ACCEPT');
  };
  const original = EmployeeRepository.payrollCandidates;

  // Order 1: the origin's generation for P holds the SBU lock first; completion waits, then is refused.
  const y1 = await accepted('y1', P);
  const g1 = gate();
  const generation = mock.method(EmployeeRepository, 'payrollCandidates', async (args: Parameters<typeof original>[0]) => {
    if (args.companyId === C) {
      g1.reach();
      await g1.opened;
    }
    return original(args);
  });
  const originRun = generate(C, P);
  await g1.reached;
  const completion1 = act('receiverD', y1, 'CONFIRM_RESUMPTION', { actualResumptionDate: today });
  assert.equal(await stillPending(completion1), 'pending'); // blocked on the SBU lock
  g1.open();
  await originRun;
  await assert.rejects(completion1, /already includes/);
  generation.mock.restore();
  assert.equal((await emp('y1')).companyId, C);
  assert.deepEqual(
    (await payrollOf('y1')).map((row) => [row.pay_period, row.company_id]),
    [
      [Q, C],
      [P, C],
    ],
  );

  // Order 2: completion holds the SBU locks first; the origin's generation for P+1 waits and then excludes the employee.
  const next = shiftPeriod(P, 1);
  const y2 = await accepted('y2', next);
  const g2 = gate();
  const originalCheck = scope.assertNoPendingAmendment;
  const pause = mock.method(scope, 'assertNoPendingAmendment', async (...args: Parameters<typeof originalCheck>) => {
    g2.reach();
    await g2.opened;
    return originalCheck(...args);
  });
  const completion2 = act('receiverD', y2, 'CONFIRM_RESUMPTION', { actualResumptionDate: today });
  await g2.reached; // completion holds the SBU and employee locks here
  const originNext = generate(C, next);
  assert.equal(await stillPending(originNext), 'pending'); // blocked on the SBU lock
  g2.open();
  assert.equal((await completion2).status, 'COMPLETED');
  await originNext;
  pause.mock.restore();
  await generate(D, next);
  const y2Rows = await payrollOf('y2');
  assert.deepEqual(
    y2Rows.map((row) => [row.pay_period, row.company_id]),
    [
      [Q, C],
      [P, C],
      [next, D],
    ],
  ); // origin paid through P, destination from P+1: no duplicate, no gap, correct ownership
  assert.equal((await emp('y2')).companyId, D);
  const history = await db.query<{ n: number }>('SELECT COUNT(*) n FROM employee_assignment_history WHERE employee_id = ?', {
    replacements: [p.y2.employee],
    type: QueryTypes.SELECT,
  });
  assert.equal(Number(history[0].n), 1);
});
