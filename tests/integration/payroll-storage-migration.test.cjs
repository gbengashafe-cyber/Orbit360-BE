'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const Sequelize = require('sequelize');
const { createTestDatabase } = require('../support/test-database.cjs');

test('replacement storage preserves current payroll and repayments without double counting', { timeout: 30000 }, async () => {
  const admin = createTestDatabase();
  const source = admin.getDatabaseName();
  assert.match(source, /^[a-zA-Z0-9_]+_test$/);
  const schema = `orbit_storage_${randomBytes(6).toString('hex')}_test`;
  await admin.query(`CREATE DATABASE \`${schema}\``);
  const db = new Sequelize({ ...admin.config, database: schema, dialect: 'mysql', logging: false, define: { underscored: true } });
  try {
    await db.query(`CREATE TABLE payroll_batches (id INT PRIMARY KEY AUTO_INCREMENT, company_id INT NOT NULL,
      batch_id VARCHAR(50) NOT NULL UNIQUE, pay_period VARCHAR(7) NOT NULL, total_gross DECIMAL(15,2) NOT NULL,
      total_net DECIMAL(15,2) NOT NULL, record_count INT NOT NULL, status VARCHAR(40), created_by INT NOT NULL,
      reviewed_by INT, approver_note VARCHAR(1000), created_at DATETIME, approval_date DATETIME,
      UNIQUE KEY company_pay_period_idx (pay_period, company_id))`);
    await db.query(`CREATE TABLE payrolls (id INT PRIMARY KEY AUTO_INCREMENT, company_id INT, batch_id VARCHAR(50) NOT NULL,
      pay_period VARCHAR(7) NOT NULL, employee_id INT NOT NULL, gross_salary DECIMAL(15,2) NOT NULL, basic_salary DECIMAL(15,2) NOT NULL,
      housing_allowance DECIMAL(15,2) DEFAULT 0, transport_allowance DECIMAL(15,2) DEFAULT 0, leave_allowance DECIMAL(15,2) DEFAULT 0,
      other_allowance DECIMAL(15,2) DEFAULT 0, pension_deduction DECIMAL(15,2) DEFAULT 0, nhf_deduction DECIMAL(15,2) DEFAULT 0,
      rent_relief DECIMAL(15,2) DEFAULT 0, loan_deduction DECIMAL(15,2) DEFAULT 0, paye_deduction DECIMAL(15,2) DEFAULT 0,
      status VARCHAR(40), payment_date DATE, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
      UNIQUE KEY unique_employee_pay_period (employee_id, pay_period))`);
    await db.query(`CREATE TABLE loan_payments (id INT PRIMARY KEY AUTO_INCREMENT, company_id INT, loan_id INT NOT NULL,
      employee_id INT NOT NULL, pay_period VARCHAR(7) NOT NULL, amount DECIMAL(15,2) NOT NULL, payment_date DATE NOT NULL,
      created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)`);
    for (const table of ['employees', 'employee_change_requests', 'employee_drafts', 'companies', 'loans', 'employee_assignment_history', 'employee_suspensions', 'exits']) await db.query(`CREATE TABLE \`${table}\` LIKE \`${source}\`.\`${table}\``);
    const assignmentColumns = await db.getQueryInterface().describeTable('employee_assignment_history');
    if (!assignmentColumns.payroll_start_period) await db.getQueryInterface().addColumn('employee_assignment_history', 'payroll_start_period', { type: Sequelize.STRING(7), allowNull: true });
    const loanColumns = await db.getQueryInterface().describeTable('loans');
    if (!loanColumns.disbursement_date) await db.getQueryInterface().addColumn('loans', 'disbursement_date', { type: Sequelize.DATEONLY, allowNull: true });
    if (!loanColumns.payoff_date) await db.getQueryInterface().addColumn('loans', 'payoff_date', { type: Sequelize.DATEONLY, allowNull: true });
    await db.query("INSERT INTO companies (id, name, created_at, updated_at) VALUES (1, 'Example', NOW(), NOW()), (3, 'Generation', NOW(), NOW()), (4, 'Rejection', NOW(), NOW())");
    await db.query(`INSERT INTO employees (id, company_id, job_role_id, department_id, staff_id, first_name, last_name, email, phone, dob, hire_date, annual_basic_salary, annual_housing_allowance, annual_transport_allowance, annual_leave_allowance, annual_other_allowances, annual_rent_amount, nhf_applicable, created_by, status)
      VALUES (1, 1, 1, 1, 'EMP1', 'Ada', 'Obi', 'ada@example.test', '111', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE'),
      (3, 3, 1, 1, 'EMP3', 'Sam', 'Obi', 'sam@example.test', '333', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE'),
      (4, 4, 1, 1, 'EMP4', 'Ola', 'Obi', 'ola@example.test', '444', '1990-01-01', '2020-01-01', 1200000, 0, 0, 0, 0, 0, 0, 1, 'ACTIVE')`);
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, created_at) VALUES (1, 1, 'old-batch', '2026-12', 120, 100, 1, 'APPROVED', 1, NOW())");
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, created_at) VALUES (10, 1, 'earlier-batch', '2026-10', 120, 100, 1, 'APPROVED', 1, NOW()), (11, 2, 'rejected-batch', '2026-09', 120, 100, 1, 'REJECTED', 1, NOW()), (12, 2, 'other-rejected', '2026-12', 120, 100, 1, 'REJECTED', 1, NOW()), (20, 4, 'legacy-pending', '2026-08', 100, 80, 1, 'PENDING_APPROVAL', 1, NOW())");
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, pay_period, employee_id, gross_salary, basic_salary, status, created_at, updated_at) VALUES (1, 1, 'old-batch', '2026-12', 1, 120, 100, 'APPROVED', NOW(), NOW())");
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, pay_period, employee_id, gross_salary, basic_salary, status, created_at, updated_at) VALUES (10, 1, 'earlier-batch', '2026-10', 1, 120, 100, 'APPROVED', NOW(), NOW())");
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, pay_period, employee_id, gross_salary, basic_salary, status, created_at, updated_at) VALUES (20, 4, 'legacy-pending', '2026-08', 4, 100, 80, 'PENDING_APPROVAL', NOW(), NOW())");
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by) VALUES (30, 3, 'mismatched-batch', '2026-07', 100, 80, 1, 'APPROVED', 1)");
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, pay_period, employee_id, gross_salary, basic_salary, status, created_at, updated_at) VALUES (30, 4, 'mismatched-batch', '2026-07', 4, 100, 80, 'APPROVED', NOW(), NOW())");
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, pay_period, amount, payment_date, created_at, updated_at) VALUES (1, 1, 1, 1, '2026-12', 20, '2026-12-01', NOW(), NOW())");
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, pay_period, amount, payment_date, created_at, updated_at) VALUES (2, NULL, 2, 1, '2026-12', 5, '2026-12-01', NOW(), NOW()), (3, NULL, 3, 99, '2026-09', 5, '2026-09-01', NOW(), NOW()), (4, NULL, 4, 1, '2026-10', 5, '2026-10-01', NOW(), NOW())");
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, pay_period, amount, payment_date, created_at, updated_at) VALUES (20, 4, 20, 4, '2026-08', 8, '2026-08-01', NOW(), NOW())");
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, pay_period, amount, payment_date, created_at, updated_at) VALUES (30, 4, 30, 4, '2026-07', 8, '2026-07-01', NOW(), NOW())");
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, pay_period, amount, payment_date, created_at, updated_at) VALUES (6, NULL, 9, 1, '2026-10', 5, '2026-10-01', NOW(), NOW()), (7, NULL, 9, 1, '2026-10', 5, '2026-10-01', NOW(), NOW())");
    const migration = require('../../migrations/20261216100000-prepare-payroll-replacement-storage.cjs');
    await db.query("UPDATE payrolls SET pay_period = '2026-11' WHERE id = 1");
    await assert.rejects(migration.up(db.getQueryInterface(), Sequelize), /unmatched payroll/);
    await db.query("UPDATE payrolls SET pay_period = '2026-12' WHERE id = 1");
    await migration.up(db.getQueryInterface(), Sequelize);
    const payrollColumns = await db.getQueryInterface().describeTable('payrolls');
    assert.equal(payrollColumns.pay_period, undefined);
    assert.equal(payrollColumns.status, undefined);
    assert.equal(payrollColumns.payment_date, undefined);
    const [payments] = await db.query('SELECT batch_id, company_id FROM loan_payments ORDER BY id');
    assert.deepEqual(payments.map((payment) => [payment.batch_id, payment.company_id]), [
      ['old-batch', 1], [null, null], [null, null], ['earlier-batch', 1], [null, null], [null, null], ['legacy-pending', 4], [null, 4],
    ]);
    await assert.rejects(db.query("UPDATE loan_payments SET batch_id = 'missing-batch' WHERE id = 1"));
    await assert.rejects(db.query("INSERT INTO payroll_batches (company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, supersedes_batch_id) VALUES (3, 'missing-parent', '2027-02', 100, 80, 1, 'PENDING_APPROVAL', 2, 9999)"));
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, amount, created_at, updated_at) VALUES (5, NULL, 5, 1, 5, NOW(), NOW())");
    const [oldClientPayment] = await db.query('SELECT batch_id FROM loan_payments WHERE id = 5');
    assert.equal(oldClientPayment[0].batch_id, null);
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, created_at, supersedes_batch_id) VALUES (2, 1, 'new-batch', '2026-12', 150, 125, 1, 'PENDING_APPROVAL', 2, NOW(), 1)");
    await assert.rejects(db.query("INSERT INTO payroll_batches (company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, supersedes_batch_id) VALUES (1, 'duplicate-pending', '2026-12', 150, 125, 1, 'PENDING_APPROVAL', 2, 1)"));
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, employee_id, gross_salary, basic_salary, created_at, updated_at) VALUES (2, 1, 'new-batch', 1, 150, 125, NOW(), NOW())");
    await assert.rejects(db.query("UPDATE payroll_batches SET status = 'APPROVED' WHERE id = 2"));
    Object.assign(process.env, { NODE_ENV: 'test', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
    const dbPath = require.resolve('../../src/db/index.ts');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
    const { PayrollRepository } = require('../../src/features/payroll/payroll.repository');
    const { PayrollService } = require('../../src/features/payroll/payroll.service');
    await assert.rejects(PayrollService.approveBatch({ id: 2, checkerId: 1, approverNote: '' }), { code: 409 });
    const current = await PayrollRepository.readByPayPeriod({ companyId: 1, filters: { payPeriod: '2026-12' }, page: 1, rows: 10 });
    assert.equal(current.count, 1);
    assert.equal(current.rows[0].get('payPeriod'), '2026-12');
    assert.equal(current.rows[0].get('status'), 'APPROVED');
    assert.equal(Number(current.totalGrossPay), 120);
    assert.equal((await PayrollRepository.payPeriodExist({ companyId: 1, payPeriod: '2026-12' })).batchId, 'old-batch');
    await db.transaction(async (transaction) => {
      await db.query("UPDATE payroll_batches SET status = 'SUPERSEDED' WHERE id = 1", { transaction });
      await db.query("UPDATE payroll_batches SET status = 'APPROVED' WHERE id = 2", { transaction });
    });
    const replacement = await PayrollRepository.readByPayPeriod({ companyId: 1, filters: { payPeriod: '2026-12' }, page: 1, rows: 10 });
    assert.equal(replacement.count, 1);
    assert.equal(Number(replacement.totalGrossPay), 150);
    assert.equal((await PayrollRepository.payPeriodExist({ companyId: 1, payPeriod: '2026-12' })).batchId, 'new-batch');
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, created_at) VALUES (3, 1, 'previous', '2026-11', 100, 80, 1, 'APPROVED', 1, NOW()), (4, 1, 'historic', '2099-01', 100, 80, 1, 'SUPERSEDED', 1, NOW())");
    await db.query("INSERT INTO payrolls (id, company_id, batch_id, employee_id, gross_salary, basic_salary, created_at, updated_at) VALUES (3, 1, 'previous', 2, 100, 80, NOW(), NOW()), (4, 1, 'historic', 2, 100, 80, NOW(), NOW())");
    const { assertPayrollSafeTransfer, nextUnpaidPeriod, currentPayPeriod } = require('../../src/features/payroll/payroll-transfer.guard');
    const nextPeriod = await db.transaction((transaction) => nextUnpaidPeriod(2, transaction));
    assert.equal(nextPeriod, currentPayPeriod() > '2026-12' ? currentPayPeriod() : '2026-12');
    await db.transaction((transaction) => assertPayrollSafeTransfer({ employeeId: 2, fromCompanyId: 1, toCompanyId: 2, period: '2026-12' }, transaction));
    await db.query("UPDATE payroll_batches SET status = 'PENDING_APPROVAL' WHERE id = 4");
    await assert.rejects(db.transaction((transaction) => assertPayrollSafeTransfer({ employeeId: 2, fromCompanyId: 1, toCompanyId: 2, period: '2026-12' }, transaction)), { code: 409 });
    const { NotificationService } = require('../../src/features/notifications/notification.service');
    NotificationService.notifyAfterCommit = () => {};
    await db.query("INSERT INTO loans (id, employee_id, loan_type_id, principal_amount, interest_rate, tenure_months, start_date, disbursement_date, status, updated_at) VALUES (7, 3, 1, 1200, 0, 12, '2026-01-01', '2025-12-01', 'ACTIVE', NOW()), (8, 4, 1, 1200, 0, 12, '2026-01-01', '2025-12-01', 'ACTIVE', NOW())");
    const generated = await PayrollService.generateBatch({ companyId: 3, payPeriod: '2026-10', makerId: 1, overwrite: false });
    assert.equal(generated.status, 'PENDING_APPROVAL');
    const [generatedPayments] = await db.query('SELECT batch_id, company_id FROM loan_payments WHERE loan_id = 7');
    assert.deepEqual(generatedPayments.map((payment) => [payment.batch_id, payment.company_id]), [[generated.batchId, 3]]);
    assert.equal((await PayrollRepository.getByEmployee({ employeeId: 3, filters: {}, rows: 10, page: 1 })).count, 0);
    await db.query("CREATE TRIGGER block_test_payroll_approval BEFORE UPDATE ON payroll_batches FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test rollback'");
    await assert.rejects(PayrollService.approveBatch({ id: generated.id, checkerId: 2, approverNote: '' }));
    const [rolledBack] = await db.query('SELECT pb.status FROM payroll_batches pb JOIN loan_payments lp ON lp.batch_id = pb.batch_id WHERE pb.id = :id', { replacements: { id: generated.id } });
    assert.equal(rolledBack[0].status, 'PENDING_APPROVAL');
    await db.query('DROP TRIGGER block_test_payroll_approval');
    await PayrollService.approveBatch({ id: generated.id, checkerId: 2, approverNote: '' });
    await PayrollService.approveBatch({ id: 20, checkerId: 2, approverNote: '' });
    const [approvedPayments] = await db.query("SELECT lp.loan_id FROM loan_payments lp JOIN payroll_batches pb ON pb.batch_id = lp.batch_id WHERE lp.loan_id IN (7, 20) AND pb.status = 'APPROVED' ORDER BY lp.loan_id");
    assert.deepEqual(approvedPayments.map((payment) => payment.loan_id), [7, 20]);
    assert.equal((await PayrollRepository.getByEmployee({ employeeId: 3, filters: {}, rows: 10, page: 1 })).count, 1);
    await db.query("INSERT INTO loan_payments (id, company_id, loan_id, employee_id, amount, created_at, updated_at) VALUES (40, NULL, 8, 4, 100, NOW(), NOW())");
    await assert.rejects(PayrollService.generateBatch({ companyId: 4, payPeriod: '2026-10', makerId: 1, overwrite: false }), /reconcil/i);
    const [blockedBatches] = await db.query("SELECT id FROM payroll_batches WHERE company_id = 4 AND pay_period = '2026-10'");
    assert.equal(blockedBatches.length, 0);
    await db.query('DELETE FROM loan_payments WHERE id = 40');
    const rejected = await PayrollService.generateBatch({ companyId: 4, payPeriod: '2026-10', makerId: 1, overwrite: false });
    await PayrollService.rejectBatch({ id: rejected.id, checkerId: 2, approverNote: 'Review required' });
    const [rejectedLines] = await db.query('SELECT pb.status FROM payrolls p JOIN payroll_batches pb ON pb.batch_id = p.batch_id WHERE p.batch_id = :batchId', { replacements: { batchId: rejected.batchId } });
    assert.deepEqual(rejectedLines.map((line) => line.status), ['REJECTED']);
    const [rejectedPayment] = await db.query('SELECT batch_id FROM loan_payments WHERE loan_id = 8');
    assert.equal(rejectedPayment[0].batch_id, rejected.batchId);
    const resubmitted = await PayrollService.generateBatch({ companyId: 4, payPeriod: '2026-10', makerId: 1, overwrite: false });
    assert.equal(resubmitted.status, 'PENDING_APPROVAL');
    const [currentPayments] = await db.query("SELECT lp.batch_id FROM loan_payments lp JOIN payroll_batches pb ON pb.batch_id = lp.batch_id WHERE lp.loan_id = 8 AND pb.status = 'APPROVED'");
    assert.deepEqual(currentPayments.map((payment) => payment.batch_id), []);
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by) VALUES (50, 1, 'race-original', '2027-01', 100, 80, 1, 'APPROVED', 1)");
    const candidates = await Promise.allSettled(['race-a', 'race-b'].map((batchId) => db.query("INSERT INTO payroll_batches (company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by, supersedes_batch_id) VALUES (1, :batchId, '2027-01', 100, 80, 1, 'PENDING_APPROVAL', 2, 50)", { replacements: { batchId } })));
    assert.equal(candidates.filter((candidate) => candidate.status === 'fulfilled').length, 1);
    assert.equal(candidates.filter((candidate) => candidate.status === 'rejected').length, 1);
    await db.query('DELETE FROM payroll_batches WHERE supersedes_batch_id = 50');
    await db.query('DELETE FROM payroll_batches WHERE id = 50');
    await assert.rejects(migration.down(db.getQueryInterface()), /dates cannot be restored/);
    await db.query('DELETE FROM payrolls WHERE id IN (2, 3, 4)');
    await db.query('DELETE FROM payroll_batches WHERE id IN (2, 3, 4)');
    await db.query("UPDATE payroll_batches SET status = 'APPROVED' WHERE id = 1");
    await db.query('DELETE FROM loan_payments WHERE loan_id = 8');
    await db.query('DELETE FROM payrolls WHERE batch_id IN (:batchIds)', { replacements: { batchIds: [rejected.batchId, resubmitted.batchId] } });
    await db.query('DELETE FROM payroll_batches WHERE id IN (:ids)', { replacements: { ids: [rejected.id, resubmitted.id] } });
    const [unmatched] = await db.query('SELECT company_id, employee_id, amount FROM loan_payments WHERE id = 3');
    assert.equal(unmatched[0].company_id, null);
    assert.equal(unmatched[0].employee_id, 99);
    assert.equal(Number(unmatched[0].amount), 5);
    await db.query('DELETE FROM loan_payments');
    await migration.down(db.getQueryInterface());
    const restoredColumns = await db.getQueryInterface().describeTable('payrolls');
    assert.equal(restoredColumns.current_slot, undefined);
    const [restored] = await db.query('SELECT batch_id, gross_salary FROM payrolls WHERE id = 1');
    assert.equal(restored[0].batch_id, 'old-batch');
    assert.equal(Number(restored[0].gross_salary), 120);
  } finally {
    await db.close();
    await admin.query(`DROP DATABASE \`${schema}\``);
    await admin.close();
  }
});
