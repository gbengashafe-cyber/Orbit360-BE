'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('../support/test-database.cjs');
const Sequelize = require('sequelize');
const { randomBytes } = require('node:crypto');

test('payroll override requests require approval and preserve the existing batch', { timeout: 30000 }, async () => {
  const adminDb = createTestDatabase();
  const schema = `orbit_payroll_${randomBytes(6).toString('hex')}_test`;
  await adminDb.query(`CREATE DATABASE \`${schema}\``);
  const db = new Sequelize({ ...adminDb.config, database: schema, dialect: 'mysql', logging: false });
  db.options.define = { underscored: true };
  let createdTable = false;
  let createdRequests = false;
  let createdUsers = false;
  let createdCompanies = false;
  const notificationTables = [];
  const preservationTables = [];
  try {
    const tables = await db.getQueryInterface().showAllTables();
    assert.equal(tables.length, 0, 'The disposable test database must be empty');
    await db.query(`CREATE TABLE payroll_batches (
      id INT PRIMARY KEY, company_id INT NOT NULL, batch_id VARCHAR(50) NOT NULL, pay_period VARCHAR(7) NOT NULL,
      total_gross DECIMAL(15,2) NOT NULL, total_net DECIMAL(15,2) NOT NULL, record_count INT NOT NULL,
      status VARCHAR(40) NOT NULL, supersedes_batch_id INT NULL, created_by INT NOT NULL, reviewed_by INT NULL, approver_note VARCHAR(1000) NULL,
      created_at DATETIME NULL, approval_date DATETIME NULL
    )`);
    createdTable = true;
    await db.query('CREATE TABLE companies (id INT PRIMARY KEY, name VARCHAR(100))');
    createdCompanies = true;
    await db.query("INSERT INTO companies VALUES (1, 'Example company')");
    await db.query('CREATE TABLE users (id INT PRIMARY KEY, first_name VARCHAR(80), last_name VARCHAR(80), email VARCHAR(100), status VARCHAR(20), deleted_at DATETIME NULL)');
    createdUsers = true;
    await db.query("INSERT INTO users (id, first_name, last_name, email, status) VALUES (1, 'Payroll', 'Maker', 'maker@example.test', 'ACTIVE'), (2, 'Payroll', 'Checker', 'checker@example.test', 'ACTIVE')");
    await db.query('CREATE TABLE employees (id INT PRIMARY KEY, email VARCHAR(100), status VARCHAR(20), job_role_id INT)');
    notificationTables.push('employees');
    await db.query("INSERT INTO employees VALUES (1, 'maker@example.test', 'ACTIVE', 1), (2, 'checker@example.test', 'ACTIVE', 2)");
    await db.query('CREATE TABLE job_role_permissions (id INT PRIMARY KEY, job_role_id INT, permission VARCHAR(100))');
    notificationTables.push('job_role_permissions');
    await db.query("INSERT INTO job_role_permissions VALUES (1, 2, 'APPROVE_PAYROLL_OVERRIDE')");
    createdRequests = true;
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by) VALUES (2, 1, 'old-pending', '2026-10', 10, 8, 1, 'PENDING_OVERRIDE_APPROVAL', 1), (3, 1, 'old-approved', '2026-11', 10, 8, 1, 'OVERRIDE_APPROVED', 1)");
    for (const table of ['payrolls', 'loan_payments', 'audit_logs']) {
      await db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY)`);
      preservationTables.push(table);
      await db.query(`INSERT INTO ${table} VALUES (1)`);
    }
    const migration = require('../../migrations/20261215170000-create-payroll-overrides.cjs');
    await migration.up(db.getQueryInterface(), Sequelize);
    const [legacy] = await db.query('SELECT status FROM payroll_batches WHERE id IN (2, 3) ORDER BY id');
    assert.deepEqual(legacy.map((row) => row.status), ['APPROVED', 'APPROVED']);
    for (const table of preservationTables) {
      const [records] = await db.query(`SELECT COUNT(*) AS total FROM ${table}`);
      assert.equal(records[0].total, 1);
    }
    await db.query("INSERT INTO payroll_batches (id, company_id, batch_id, pay_period, total_gross, total_net, record_count, status, created_by) VALUES (1, 1, 'test-batch', '2026-12', 0, 0, 0, 'PENDING_APPROVAL', 1)");
    Object.assign(process.env, { NODE_ENV: 'test', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
    const dbPath = require.resolve('../../src/db/index.ts');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
    const { PayrollService } = require('../../src/features/payroll/payroll.service');
    const { NotificationService } = require('../../src/features/notifications/notification.service');
    const { Notification } = require('../../src/features/notifications/notification.model');
    const { NotificationPreference } = require('../../src/features/notifications/notification-preference.model');
    await Notification.sync();
    notificationTables.push('notifications');
    await NotificationPreference.sync();
    notificationTables.push('notification_preferences');
    const events = [];
    const deliveries = [];
    const notifyAfterCommit = NotificationService.notifyAfterCommit.bind(NotificationService);
    NotificationService.notifyAfterCommit = (transaction, event, payload) => {
      events.push({ event, payload });
      deliveries.push(new Promise((resolve) => notifyAfterCommit(transaction, event, payload, resolve)));
    };
    await assert.rejects(PayrollService.requestOverride({ id: 1, requesterId: 1 }), { code: 409 });
    await db.query("UPDATE payroll_batches SET status = 'APPROVED' WHERE id = 1");
    await assert.rejects(PayrollService.generateBatch({ companyId: 1, payPeriod: '2026-12', makerId: 1, overwrite: true }), { code: 409 });
    const request = await PayrollService.requestOverride({ id: 1, requesterId: 1 });
    assert.equal(request.status, 'PENDING_APPROVAL');
    await assert.rejects(PayrollService.requestOverride({ id: 1, requesterId: 1 }), { code: 409 });
    await assert.rejects(PayrollService.decideOverride({ id: request.id, checkerId: 1, approved: true }), { code: 403 });
    await assert.rejects(PayrollService.decideOverride({ id: request.id, checkerId: 2, approved: false, comment: ' ' }), { code: 400 });
    const { AuthorizationRepository } = require('../../src/pending-authorization/pending-authorization.repository');
    const counts = await AuthorizationRepository.getCountsByModules(['PAYROLL_OVERRIDE'], 2, 2);
    const list = await AuthorizationRepository.getPendingByModule({ moduleName: 'PAYROLL OVERRIDES', userId: 2, userEmployeeId: 2, page: 1, rows: 10 });
    assert.equal(counts[0].count, 1);
    assert.equal(list.count, 1);
    assert.equal(list.rows[0].id, request.id);
    assert.equal((await AuthorizationRepository.getCountsByModules(['PAYROLL_OVERRIDE'], 1, 1))[0].count, 0);
    const { AuthorizationService } = require('../../src/pending-authorization/pending-authorization.service');
    const badge = await AuthorizationService.getBadgeCounts(['APPROVE_PAYROLL_OVERRIDE'], 2, undefined);
    const pending = await AuthorizationService.getPendingModuleItems({
      moduleName: 'payroll overrides', userId: 2, userEmployeeId: undefined, isUserAdmin: false,
      userIsSupervisor: false, usersPermissions: ['APPROVE_PAYROLL_OVERRIDE'], page: 1, rows: 10,
    });
    assert.equal(badge.breakdown['payroll overrides'], pending.pagination.total);
    assert.equal(pending.data[0].id, request.id);
    assert.equal(pending.data[0].batch.company.name, 'Example company');
    await assert.rejects(PayrollService.decideOverride({ id: request.id, checkerId: 2, approved: false, comment: 'x'.repeat(1001) }), { code: 400 });
    await PayrollService.decideOverride({ id: request.id, checkerId: 2, approved: false, comment: 'Correct the period' });
    assert.equal(events.at(-1).event, 'PAYROLL_OVERRIDE_REJECTED');
    assert.equal(events.at(-1).payload.reason, 'Correct the period');
    const { NOTIFICATION_EVENTS } = require('../../src/features/notifications/notification.events');
    const rejection = NOTIFICATION_EVENTS.PAYROLL_OVERRIDE_REJECTED;
    const payload = rejection.schema.parse(events.at(-1).payload);
    assert.match(rejection.message(payload), /Correct the period/);
    const attempts = await Promise.allSettled([
      PayrollService.requestOverride({ id: 1, requesterId: 1 }),
      PayrollService.requestOverride({ id: 1, requesterId: 1 }),
    ]);
    assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === 'rejected').length, 1);
    const replacement = attempts.find((attempt) => attempt.status === 'fulfilled').value;
    await PayrollService.decideOverride({ id: replacement.id, checkerId: 2, approved: true });
    assert.equal(events.at(-1).event, 'PAYROLL_OVERRIDE_APPROVED');
    await assert.rejects(PayrollService.requestOverride({ id: 1, requesterId: 1 }), { code: 409 });
    const history = await PayrollService.getOverrideHistory(1);
    assert.deepEqual(history.map((item) => item.status), ['APPROVED', 'REJECTED']);
    assert.equal(history[1].approverNote, 'Correct the period');
    const [batches] = await db.query('SELECT status FROM payroll_batches WHERE id = 1');
    assert.equal(batches[0].status, 'APPROVED');
    const outcomes = await Promise.all(deliveries);
    assert.ok(outcomes.every((outcome) => outcome.status === 'delivered'));
    const notifications = await Notification.findAll({ order: [['id', 'ASC']] });
    assert.ok(notifications.some((item) => item.eventType === 'PAYROLL_OVERRIDE_AUTHORIZATION' && item.recipientUserId === 2));
    assert.ok(notifications.some((item) => item.eventType === 'PAYROLL_OVERRIDE_REJECTED' && item.recipientUserId === 1 && item.message.includes('Correct the period')));
    assert.ok(notifications.some((item) => item.eventType === 'PAYROLL_OVERRIDE_APPROVED' && item.recipientUserId === 1));
  } finally {
    if (createdRequests) await db.query('DROP TABLE IF EXISTS payroll_override_requests');
    for (const table of notificationTables.reverse()) await db.query(`DROP TABLE ${table}`);
    for (const table of preservationTables) await db.query(`DROP TABLE ${table}`);
    if (createdUsers) await db.query('DROP TABLE users');
    if (createdCompanies) await db.query('DROP TABLE companies');
    if (createdTable) await db.query('DROP TABLE payroll_batches');
    await db.close();
    await adminDb.query(`DROP DATABASE \`${schema}\``);
    await adminDb.close();
  }
});
