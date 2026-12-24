'use strict';
require('ts-node/register/transpile-only');
const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false, define: { underscored: true } });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { employeeValuesAt } = require('../src/features/payroll/payroll-employee-details');
const { PayrollRepository } = require('../src/features/payroll/payroll.repository');
const { Payroll } = require('../src/features/payroll/payroll.model');
const { Employee } = require('../src/features/employee/employee.model');
const { EmployeeDraft } = require('../src/features/employee/employee-draft.model');
const { EmployeeChangeRequest } = require('../src/features/employee/employee-change-request.model');
const { EmployeeAssignmentHistory } = require('../src/features/employee/employee-assignment');
const { Department } = require('../src/features/department/department.model');
const { JobRole } = require('../src/features/job-role/job-role.model');

afterEach(() => mock.restoreAll());

const day = (value) => new Date(`2026-${value}T12:00:00Z`);
const values = (staffId, departmentId, jobRoleId) => ({ staffId, departmentId, jobRoleId });
const current = values('NEW', 2, 20);
const unknown = values(null, null, null);
const change = (date, ...details) => ({ appliedAt: day(date), ...values(...details) });
const move = (date, previousDepartmentId, newDepartmentId) => ({ appliedAt: day(date), previousDepartmentId, newDepartmentId });

test('uses current details only when nothing changed after payroll', () => {
  assert.deepEqual(employeeValuesAt(day('05-01'), current, [], []), current);
  assert.deepEqual(employeeValuesAt(day('05-01'), current, [change('01-01', 'NEW', 2, 20)], [move('02-01', 1, 2)]), current);
});

test('never shows current details when a later change has no earlier record', () => {
  assert.deepEqual(employeeValuesAt(day('05-01'), current, [change('06-01', 'NEW', 2, 20)], []), unknown);
});

test('uses the approved details in force when payroll was generated', () => {
  const changes = [change('06-01', 'NEW', 2, 20), change('03-01', 'OLD', 1, 10)];
  assert.deepEqual(employeeValuesAt(day('05-01'), current, changes, []), values('OLD', 1, 10));
  assert.deepEqual(employeeValuesAt(day('02-01'), current, changes, []), unknown);
  assert.deepEqual(employeeValuesAt(day('07-01'), current, changes, []), current);
});

test('takes the department from movement history on either side of payroll', () => {
  assert.deepEqual(employeeValuesAt(day('05-01'), current, [], [move('06-01', 1, 2)]), values('NEW', 1, 20));
  assert.deepEqual(employeeValuesAt(day('05-01'), current, [], [move('07-01', 3, 2), move('06-01', 1, 3)]), values('NEW', 1, 20));
  // An earlier movement is newer than the earlier draft.
  assert.deepEqual(
    employeeValuesAt(day('05-01'), current, [change('03-01', 'OLD', 1, 10), change('06-01', 'NEW', 2, 20)], [move('04-01', 1, 5)]),
    values('OLD', 5, 10),
  );
});

test('payslips are approved only, ordered by period, paged and carry their own staff details', async () => {
  // Sequelize ignores timestamps passed to build(), so they are set directly.
  const at = (record, field, date) => {
    record.setDataValue(field, date);
    return record;
  };
  const row = (id, employeeId, date) => at(Payroll.build({ id, employeeId, payPeriod: '2026-05' }), 'createdAt', date);
  const query = mock.method(Payroll, 'findAndCountAll', async () => ({ count: 12, rows: [row(1, 4, day('05-01')), row(2, 4, day('07-01'))] }));
  mock.method(Employee, 'findAll', async () => [Employee.build({ id: 4, ...current })]);
  const request = (date, details) => {
    const built = at(EmployeeChangeRequest.build({ employeeId: 4 }), 'reviewedDate', day(date));
    built.setDataValue('employeeDraft', EmployeeDraft.build(details));
    return built;
  };
  const requests = mock.method(EmployeeChangeRequest, 'findAll', async () => [request('03-01', values('OLD', 1, 10)), request('06-01', current)]);
  mock.method(EmployeeAssignmentHistory, 'findAll', async () => []);
  mock.method(Department, 'findAll', async () => [Department.build({ id: 1, name: 'Sales' }), Department.build({ id: 2, name: 'Operations' })]);
  mock.method(JobRole, 'findAll', async () => [JobRole.build({ id: 10, title: 'Teller' }), JobRole.build({ id: 20, title: 'Manager' })]);

  const { count, rows } = await PayrollRepository.getByEmployee({ employeeId: 4, filters: {}, rows: 10, page: 2 });
  const options = query.mock.calls[0].arguments[0];
  assert.deepEqual(options.where, { employeeId: 4, status: 'APPROVED' });
  assert.deepEqual([options.limit, options.offset], [10, 10]);
  assert.deepEqual(options.order, [['payPeriod', 'DESC'], ['id', 'DESC']]);
  assert.equal(requests.mock.calls[0].arguments[0].where.status, 'APPROVED');
  assert.equal(count, 12);
  const details = JSON.parse(JSON.stringify(rows)).map((item) => item.employeeAtPayroll);
  assert.deepEqual(details, [
    { staffId: 'OLD', department: 'Sales', jobRole: 'Teller' },
    { staffId: 'NEW', department: 'Operations', jobRole: 'Manager' },
  ]);
});
