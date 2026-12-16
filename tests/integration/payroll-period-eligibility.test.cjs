'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const Sequelize = require('sequelize');
const { createTestDatabase } = require('../support/test-database.cjs');

test('payroll uses period eligibility and approved terms, and rolls back unsafe batches', { timeout: 30000 }, async () => {
  const admin = createTestDatabase();
  const schema = `orbit_period_${randomBytes(6).toString('hex')}_test`;
  await admin.query(`CREATE DATABASE \`${schema}\``);
  const db = new Sequelize({ ...admin.config, database: schema, dialect: 'mysql', logging: false, define: { underscored: true } });
  try {
    for (const table of ['companies', 'employees', 'employee_change_requests', 'employee_drafts', 'loans', 'loan_payments', 'payroll_batches', 'payrolls', 'employee_assignment_history', 'employee_suspensions', 'exits']) {
      await db.query(`CREATE TABLE \`${table}\` LIKE \`${admin.getDatabaseName()}\`.\`${table}\``);
    }
    const assignmentColumns = await db.getQueryInterface().describeTable('employee_assignment_history');
    if (!assignmentColumns.payroll_start_period) await db.getQueryInterface().addColumn('employee_assignment_history', 'payroll_start_period', { type: Sequelize.STRING(7), allowNull: true });
    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (1, 'Example', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (1, 1, 1, 1, 'EMP1', 'Ada', 'Obi', 'ada@example.test', '111', '1990-01-01', '2026-04-16', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    const dbPath = require.resolve('../../src/db/index.ts');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
    const { NotificationService } = require('../../src/features/notifications/notification.service');
    NotificationService.notifyAfterCommit = () => {};
    const { PayrollService } = require('../../src/features/payroll/payroll.service');
    const batch = await PayrollService.generateBatch({ companyId: 1, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [rows] = await db.query('SELECT basic_salary, gross_salary, pension_deduction, nhf_deduction, paye_deduction FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: batch.batchId } });
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].basic_salary), 50000);
    assert.equal(Number(rows[0].gross_salary), 50000);
    assert.equal(Number(rows[0].pension_deduction), 4000);
    assert.equal(Number(rows[0].nhf_deduction), 0);
    assert.equal(Number(rows[0].paye_deduction), 0);
    await db.query("UPDATE payroll_batches SET status = 'PAID' WHERE batch_id = :batchId", { replacements: { batchId: batch.batchId } });
    await assert.rejects(PayrollService.generateBatch({ companyId: 1, payPeriod: '2026-04', makerId: 1, overwrite: false }), /Paid payroll/);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (2, 'Low pay', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (2, 2, 1, 1, 'EMP2', 'Sam', 'Obi', 'sam@example.test', '222', '1990-01-01', '2020-01-01', 12000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    await db.query("INSERT INTO loans (id, employee_id, loan_type_id, principal_amount, interest_rate, tenure_months, start_date, disbursement_date, status, updated_at) VALUES (2, 2, 1, 12000, 0, 12, '2026-04-01', '2026-03-01', 'ACTIVE', NOW())");
    await assert.rejects(PayrollService.generateBatch({ companyId: 2, payPeriod: '2026-04', makerId: 1, overwrite: false }), /instalment/i);
    const [blocked] = await db.query('SELECT id FROM payroll_batches WHERE company_id = 2');
    assert.equal(blocked.length, 0);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (3, 'Suspension', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (3, 3, 1, 1, 'EMP3', 'Tola', 'Obi', 'tola@example.test', '333', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 1, 1, 'ACTIVE')`);
    await db.query("INSERT INTO employee_suspensions (employee_id, company_id, start_date, end_date, pay_percentage, status, version, created_request_id, created_at) VALUES (3, 3, '2026-04-10', '2026-04-19', 50, 'CLOSED', 1, 1, NOW())");
    await db.query("INSERT INTO employee_suspensions (employee_id, company_id, start_date, end_date, pay_percentage, status, version, created_request_id, created_at) VALUES (3, 3, '2026-04-01', '2026-04-30', 0, 'CANCELLED', 1, 2, NOW())");
    await db.query("INSERT INTO loans (id, employee_id, loan_type_id, principal_amount, interest_rate, tenure_months, start_date, disbursement_date, status, updated_at) VALUES (3, 3, 1, 1200, 0, 12, '2026-04-01', '2026-03-01', 'ACTIVE', NOW())");
    const suspensionBatch = await PayrollService.generateBatch({ companyId: 3, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [suspensionRows] = await db.query('SELECT gross_salary, pension_deduction, nhf_deduction, paye_deduction, loan_deduction FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: suspensionBatch.batchId } });
    assert.equal(Number(suspensionRows[0].gross_salary), 83333.33);
    assert.equal(Number(suspensionRows[0].pension_deduction), 6666.67);
    assert.equal(Number(suspensionRows[0].nhf_deduction), 2083.33);
    assert.equal(Number(suspensionRows[0].paye_deduction), 1187.5);
    assert.equal(Number(suspensionRows[0].loan_deduction), 100);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (4, 'Origin', NOW(), NOW()), (5, 'Destination', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (4, 5, 1, 1, 'EMP4', 'Mina', 'Obi', 'mina@example.test', '444', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    await db.query("INSERT INTO employee_assignment_history (employee_id, previous_company_id, new_company_id, effective_date, payroll_start_period, applied_at, source, source_id, applied_by_user_id, created_at, updated_at) VALUES (4, 4, 5, '2026-04-20', '2026-05', NOW(), 'EMPLOYEE_MAINTENANCE', 1, 1, NOW(), NOW())");
    const originBatch = await PayrollService.generateBatch({ companyId: 4, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [originRows] = await db.query('SELECT employee_id FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: originBatch.batchId } });
    assert.deepEqual(originRows.map((row) => row.employee_id), [4]);
    await assert.rejects(PayrollService.generateBatch({ companyId: 5, payPeriod: '2026-04', makerId: 1, overwrite: false }), /employee/i);
    const destinationBatch = await PayrollService.generateBatch({ companyId: 5, payPeriod: '2026-05', makerId: 1, overwrite: false });
    const [destinationRows] = await db.query('SELECT employee_id FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: destinationBatch.batchId } });
    assert.deepEqual(destinationRows.map((row) => row.employee_id), [4]);
    const { lockPayrollCompanies } = require('../../src/features/payroll/payroll-transfer.guard');
    const currentCompanyLock = await db.transaction();
    await lockPayrollCompanies([5], currentCompanyLock);
    let historicalFinished = false;
    const historical = PayrollService.generateBatch({ companyId: 4, payPeriod: '2026-03', makerId: 1, overwrite: false }).finally(() => { historicalFinished = true; });
    await new Promise((resolve) => setTimeout(resolve, 100));
    try {
      assert.equal(historicalFinished, false, 'historical payroll waits for the employee’s current company lock');
    } finally {
      await currentCompanyLock.commit();
    }
    await historical;

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (6, 'Leaver', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, exit_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (6, 6, 1, 1, 'EMP6', 'Lara', 'Obi', 'lara@example.test', '666', '1990-01-01', '2020-01-01', '2026-04-15', 1200000, 0, 0, 0, 0, 0, 0, 1, 'EXITED')`);
    const exitBatch = await PayrollService.generateBatch({ companyId: 6, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [exitRows] = await db.query('SELECT gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: exitBatch.batchId } });
    assert.equal(Number(exitRows[0].gross_salary), 50000);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (7, 'Approved exit', NOW(), NOW()), (8, 'Missing history', NOW(), NOW()), (9, 'Previous company', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status) VALUES
      (7, 7, 1, 1, 'EMP7', 'Bola', 'Obi', 'bola@example.test', '777', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE'),
      (8, 8, 1, 1, 'EMP8', 'Lola', 'Obi', 'lola@example.test', '888', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    await db.query("INSERT INTO exits (id, employee_id, resignation_date, last_working_date, status, final_approval_status, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000007', 7, '2026-03-01', '2026-04-20', 'approved', 'approved', NOW(), NOW())");
    const approvedExitBatch = await PayrollService.generateBatch({ companyId: 7, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [approvedExitRows] = await db.query('SELECT gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: approvedExitBatch.batchId } });
    assert.equal(Number(approvedExitRows[0].gross_salary), 66666.67);
    await db.query("INSERT INTO employee_assignment_history (employee_id, previous_company_id, new_company_id, effective_date, applied_at, source, source_id, applied_by_user_id, created_at, updated_at) VALUES (8, 9, 8, '2026-04-20', NOW(), 'EMPLOYEE_MAINTENANCE', 2, 1, NOW(), NOW())");
    await assert.rejects(PayrollService.generateBatch({ companyId: 8, payPeriod: '2026-04', makerId: 1, overwrite: false }), /history is incomplete/);
    const [blockedHistory] = await db.query('SELECT id FROM payroll_batches WHERE company_id = 8');
    assert.equal(blockedHistory.length, 0);
    await db.query("INSERT INTO payrolls (company_id, batch_id, employee_id, gross_salary, basic_salary, created_at, updated_at) VALUES (4, :batchId, 8, 100, 100, NOW(), NOW())", { replacements: { batchId: originBatch.batchId } });
    await assert.rejects(PayrollService.generateBatch({ companyId: 8, payPeriod: '2026-04', makerId: 1, overwrite: false }), /history is incomplete/);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (10, 'Missing suspension', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (10, 10, 1, 1, 'EMP10', 'Tayo', 'Obi', 'tayo@example.test', '1010', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'SUSPENDED')`);
    await assert.rejects(PayrollService.generateBatch({ companyId: 10, payPeriod: '2026-04', makerId: 1, overwrite: false }), /Suspension history is missing/);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (11, 'Ongoing suspension', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (11, 11, 1, 1, 'EMP11', 'Ife', 'Obi', 'ife@example.test', '1111', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'SUSPENDED')`);
    await db.query("INSERT INTO employee_suspensions (employee_id, company_id, start_date, end_date, pay_percentage, status, version, created_request_id, created_at) VALUES (11, 11, '2026-04-16', NULL, 0, 'ACTIVE', 1, 3, NOW())");
    const ongoing = await PayrollService.generateBatch({ companyId: 11, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [ongoingRows] = await db.query('SELECT gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: ongoing.batchId } });
    assert.equal(Number(ongoingRows[0].gross_salary), 50000);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (15, 'Missing exit date', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (15, 15, 1, 1, 'EMP15', 'No', 'Exit', 'noexit@example.test', '1515', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'EXITED')`);
    await assert.rejects(PayrollService.generateBatch({ companyId: 15, payPeriod: '2026-04', makerId: 1, overwrite: false }), /exit date is missing/i);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (12, 'Joiners', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status) VALUES
      (12, 12, 1, 1, 'EMP12', 'Future', 'Obi', 'future@example.test', '1212', '1990-01-01', '2026-05-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE'),
      (13, 12, 1, 1, 'EMP13', 'Last', 'Obi', 'last@example.test', '1313', '1990-01-01', '2026-04-30', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    const joiners = await PayrollService.generateBatch({ companyId: 12, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [joinerRows] = await db.query('SELECT employee_id, gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: joiners.batchId } });
    assert.deepEqual(joinerRows.map((row) => row.employee_id), [13]);
    assert.equal(Number(joinerRows[0].gross_salary), 3333.33);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (14, 'Concurrent exit', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (14, 14, 1, 1, 'EMP14', 'Kemi', 'Obi', 'kemi@example.test', '1414', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    await db.query("INSERT INTO exits (id, employee_id, resignation_date, last_working_date, status, final_approval_status, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000014', 14, '2026-03-01', '2026-04-15', 'submitted', 'cleared', NOW(), NOW())");
    const { ExitDecisionService } = require('../../src/features/exit/exit-decision.service');
    const { Exit } = require('../../src/features/exit/exit.model');
    const { Employee } = require('../../src/features/employee/employee.model');
    let releaseApproval;
    let signalLocked;
    const locked = new Promise((resolve) => { signalLocked = resolve; });
    const gate = new Promise((resolve) => { releaseApproval = resolve; });
    const exitService = new ExitDecisionService(Exit, Employee, { sendExitApprovalEmail: async () => {} }, { info() {}, error() {} }, db,
      { deactivateUser: async () => false, schedule() {} }, async (companies, transaction) => { await lockPayrollCompanies(companies, transaction); signalLocked(); await gate; });
    const approval = exitService.decide({ id: '00000000-0000-4000-8000-000000000014', action: 'approved', checkerId: 2, comment: null });
    await locked;
    let payrollFinished = false;
    const concurrentPayroll = PayrollService.generateBatch({ companyId: 14, payPeriod: '2026-04', makerId: 1, overwrite: false }).finally(() => { payrollFinished = true; });
    await new Promise((resolve) => setTimeout(resolve, 100));
    try {
      assert.equal(payrollFinished, false, 'payroll waits for the exit approval transaction');
    } finally {
      releaseApproval();
    }
    await approval;
    const afterExit = await concurrentPayroll;
    const [afterExitRows] = await db.query('SELECT gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: afterExit.batchId } });
    assert.equal(Number(afterExitRows[0].gross_salary), 50000);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (16, 'Pending staff changes', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status) VALUES
      (16, 16, 1, 1, 'EMP16', 'Existing', 'Obi', 'existing@example.test', '1616', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'PENDING_APPROVAL'),
      (17, 16, 1, 1, 'EMP17', 'Pending', 'Obi', 'pending@example.test', '1717', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'PENDING_APPROVAL')`);
    await db.query("INSERT INTO employee_change_requests (id, employee_id, action_type, requested_by, status, created_at) VALUES (16, 16, 'UPDATE', 1, 'PENDING_APPROVAL', NOW()), (17, 17, 'CREATE', 1, 'PENDING_APPROVAL', NOW())");
    await db.query("INSERT INTO employee_drafts (request_id, previous_status, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, nhf_applicable, created_at, updated_at) VALUES (16, 'ACTIVE', 16, 1, 1, 'EMP16', 'Existing', 'Obi', 'existing@example.test', '1616', '1990-01-01', '2020-01-01', 3600000, 0, NOW(), NOW())");
    const pendingBatch = await PayrollService.generateBatch({ companyId: 16, payPeriod: '2026-04', makerId: 1, overwrite: false });
    const [pendingRows] = await db.query('SELECT employee_id, gross_salary FROM payrolls WHERE batch_id = :batchId', { replacements: { batchId: pendingBatch.batchId } });
    assert.deepEqual(pendingRows.map((row) => row.employee_id), [16]);
    assert.equal(Number(pendingRows[0].gross_salary), 100000);

    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (18, 'Concurrent generation', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (18, 18, 1, 1, 'EMP18', 'Race', 'Obi', 'race@example.test', '1818', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    const concurrent = await Promise.allSettled([1, 2].map((makerId) => PayrollService.generateBatch({ companyId: 18, payPeriod: '2026-04', makerId, overwrite: false })));
    assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
    const rejected = concurrent.find((result) => result.status === 'rejected');
    assert.match(rejected.reason.message, /pending approval/);
    const [concurrentBatches] = await db.query('SELECT id FROM payroll_batches WHERE company_id = 18');
    assert.equal(concurrentBatches.length, 1);
  } finally {
    await db.close();
    await admin.query(`DROP DATABASE \`${schema}\``);
    await admin.close();
  }
});

test('assignment migration preserves recorded movement payroll periods without guessing older ones', { timeout: 30000 }, async () => {
  const admin = createTestDatabase();
  const schema = `orbit_period_migration_${randomBytes(6).toString('hex')}_test`;
  await admin.query(`CREATE DATABASE \`${schema}\``);
  const db = new Sequelize({ ...admin.config, database: schema, dialect: 'mysql', logging: false });
  try {
    await db.query('CREATE TABLE employee_assignment_history (id INT PRIMARY KEY, source VARCHAR(32), source_id INT, previous_company_id INT, new_company_id INT)');
    await db.query('CREATE TABLE sm_resumptions (request_id INT PRIMARY KEY, payroll_period VARCHAR(7))');
    await db.query("INSERT INTO employee_assignment_history VALUES (1, 'STAFF_MOVEMENT', 10, 1, 2), (2, 'EMPLOYEE_MAINTENANCE', 20, 2, 3)");
    await db.query("INSERT INTO sm_resumptions VALUES (10, '2026-05')");
    const migration = require('../../migrations/20261216130000-record-assignment-payroll-start.cjs');
    await migration.up(db.getQueryInterface(), Sequelize);
    const [rows] = await db.query('SELECT id, payroll_start_period FROM employee_assignment_history ORDER BY id');
    assert.deepEqual(rows.map((row) => row.payroll_start_period), ['2026-05', null]);
    await migration.down(db.getQueryInterface());
    assert.equal((await db.getQueryInterface().describeTable('employee_assignment_history')).payroll_start_period, undefined);
  } finally {
    await db.close();
    await admin.query(`DROP DATABASE \`${schema}\``);
    await admin.close();
  }
});
