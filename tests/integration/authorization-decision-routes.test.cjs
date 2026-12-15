'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

// Exercise the real HTTP routes, middleware and controllers with isolated service dependencies.
test('decision routes use separate operations and deliver consistent notes', { timeout: 30000 }, async () => {
  Object.assign(process.env, {
    NODE_ENV: 'development',
    PORT: '3000',
    DB_NAME: 'test',
    DB_USER: 'test',
    DB_PASSWORD: 'test',
    DB_HOST_NAME: 'localhost',
    DB_PORT: '3306',
    DB_TYPE: 'mysql',
    JWT_SECRET: 'test',
    TEST_PASSWORD: 'test',
  });
  const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const authPath = require.resolve('../../src/features/authentication/auth.middleware.ts');
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: {
      validateAuthToken: (req, _res, next) => {
        req.user = {
          id: 9,
          employeeRecord: { id: 19 },
          permissions: req.get('x-permitted')
            ? [
                'APPROVE_EMPLOYEES',
                'APPROVE_LOANS',
                'APPROVE_PAYROLLS',
                'APPROVE_EXITS',
                'APPROVE_TRAINING_REQUESTS',
                'MANAGE_TRAINING_REQUESTS',
                'MANAGE_EXITS',
              ]
            : [],
        };
        next();
      },
    },
  };
  const emailPath = require.resolve('../../src/utils/email.service.ts');
  require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService: {} } };
  const events = [];
  const { LoanRepository } = require('../../src/features/loans/loan.repository');
  LoanRepository.readById = async (id) => ({
    id: 1,
    employeeId: 22,
    reviewedBy: id === 2 ? 9 : 1,
    status: 'PENDING_APPROVAL',
    reviewerDecision: 'APPROVE',
    nextStep: 'ACTIVE',
  });
  const { Loan } = require('../../src/features/loans/loan.model');
  Loan.update = async (value) => {
    events.push({
      type: value.status === 'PENDING_DISBURSEMENT' ? 'loan-approval' : 'loan-rejection',
      note: value.approverNote,
    });
    return [1];
  };
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  AuditLog.create = async () => ({});
  const { PayrollBatch } = require('../../src/features/payroll/payroll-batch.model');
  PayrollBatch.findByPk = async (id) => ({
    createdBy: Number(id) === 2 ? 9 : 1,
    status: 'PENDING_APPROVAL',
    batchId: 'batch',
  });
  PayrollBatch.update = async (value) => {
    events.push({ type: value.status === 'APPROVED' ? 'payroll-approval' : 'payroll-rejection', note: value.approverNote });
    return [1];
  };
  const { Payroll } = require('../../src/features/payroll/payroll.model');
  Payroll.update = async () => [1];
  Payroll.destroy = async () => 1;
  const { TrainingRequestService } = require('../../src/features/training/training-request.service');
  const { EmployeeRepository } = require('../../src/features/employee/employee.repository');
  EmployeeRepository.readById = async () => ({ supervisorId: 19 });
  TrainingRequestService.getRequestById = async (id) => ({
    id,
    employeeId: id === '4' ? 19 : 22,
    status: id === '1' ? 'PENDING_SUPERVISOR_APPROVAL' : id === '2' ? 'PENDING_HR_REVIEW' : 'PENDING_HR_APPROVAL',
    set(values) {
      Object.assign(this, values);
      const labels = {
        PENDING_HR_REVIEW: 'supervisor-approval',
        SUPERVISOR_REJECTED: 'supervisor-rejection',
        PENDING_HR_APPROVAL: 'hr-approval',
        HR_REJECTED: 'hr-rejection',
        APPROVED: 'final-approval',
        REJECTED: 'final-rejection',
      };
      events.push({
        type: labels[this.status],
        note: id === '1' ? this.supervisorNote : id === '2' ? this.hrReviewerNote : this.finalNote,
      });
    },
  });
  const { TrainingRequest } = require('../../src/features/training/training-request.model');
  TrainingRequest.update = async () => [1];
  TrainingRequestService.sendApprovalNotifications = async () => {};
  TrainingRequestService.sendRejectionNotifications = async () => {};
  TrainingRequestService.sendFinalApprovalNotification = async () => {};
  TrainingRequestService.sendFinalRejectionNotification = async () => {};
  const { EmployeeService } = require('../../src/features/employee/employee.service');
  EmployeeService.approveMaintenance = async (_id, _checker, note) => {
    events.push({ type: 'employee-approval', note });
  };
  const { EmployeeChangeRequest } = require('../../src/features/employee/employee-change-request.model');
  const { EmployeeDraft } = require('../../src/features/employee/employee-draft.model');
  const { Employee } = require('../../src/features/employee/employee.model');
  EmployeeChangeRequest.findByPk = async (id) => ({
    status: 'PENDING_APPROVAL',
    requestedBy: Number(id) === 2 ? 9 : 1,
    employeeId: 22,
  });
  EmployeeChangeRequest.update = async (value) => {
    events.push({ type: 'employee-rejection', note: value.reviewerComment });
    return [1];
  };
  const { NotificationService } = require('../../src/features/notifications/notification.service');
  NotificationService.notifyAfterCommit = () => {};
  NotificationService.notify = async () => ({});
  EmployeeDraft.findOne = async () => ({ previousStatus: 'ACTIVE' });
  Employee.update = async () => [1];
  db.transaction = async (callback) => callback({});
  const { Exit } = require('../../src/features/exit/exit.model');
  const selfExitId = 'e4e6f991-3200-43a8-88c4-5c0ba4ef8c63';
  Exit.findByPk = async (id) => ({
    id,
    employeeId: id === selfExitId ? 19 : 22,
    employee: null,
    status: 'submitted',
    finalApprovalStatus: 'cleared',
    lastWorkingDate: new Date('2099-01-01T00:00:00Z'),
  });
  Exit.update = async (value) => {
    events.push({
      type: `exit-${value.status === 'approved' || value.finalApprovalStatus === 'cleared' ? 'approval' : 'rejection'}`,
      note: value.finalComments ?? value.reviewerComment,
    });
    return [1];
  };
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/employees', require('../../src/features/employee/employee.routes').employeeRoutes);
  app.use('/loans', require('../../src/features/loans/loan.routes').loanRoutes);
  app.use('/payrolls', require('../../src/features/payroll/payroll.routes').payrollRoutes);
  app.use('/training', require('../../src/features/training/training-request.routes').trainingRequestRoutes);
  app.use('/exits', require('../../src/features/exit/exit.routes').exitRoutes);
  app.use((error, _req, res, _next) => res.status(error.code || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = (path, comment, permitted = true) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(permitted ? { 'x-permitted': 'yes' } : {}) },
        body: JSON.stringify({ comment }),
      });
    const exitId = 'a8944be1-08c7-4632-8f2c-92d9f6130261';
    const cases = [
      ['/employees/maintenance/1', 'employee'],
      ['/loans/1', 'loan'],
      ['/payrolls/1', 'payroll'],
      ['/training/1/supervisor', 'supervisor'],
      ['/training/2/hr', 'hr'],
      ['/training/3/final', 'final'],
      [`/exits/${exitId}`, 'exit'],
      [`/exits/${exitId}/review`, 'exit'],
    ];
    for (const [path, type] of cases) {
      const rejection = await send(`${path}/rejection`, '   ');
      assert.equal(rejection.status, 400, `${type} must reject blank notes`);
      const decisionResponse = await send(`${path}/rejection`, '  Please revise  ');
      assert.equal(decisionResponse.status, 200, `${type} rejection: ${await decisionResponse.text()}`);
      assert.equal(events.at(-1).type, `${type}-rejection`);
      assert.equal(events.at(-1).note, 'Please revise');
      assert.equal((await send(`${path}/approval`, 'Approved note')).status, 200, `${type} approval`);
      assert.equal(events.at(-1).type, `${type}-approval`);
      assert.equal(events.at(-1).note, 'Approved note');
      assert.equal((await send(`${path}/approval`, null)).status, 200, `${type} approval without a note`);
    }
    const oldPayload = await fetch(`${base}/employees/maintenance/1/rejection`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-permitted': 'yes' },
      body: JSON.stringify({ reason: 'Legacy reason' }),
    });
    assert.equal(oldPayload.status, 400, 'employee decisions accept comment only');
    const invalidComment = await send('/loans/1/approval', 42);
    assert.equal(invalidComment.status, 400);
    for (const path of ['/employees/maintenance/2', '/loans/2', '/payrolls/2']) {
      assert.equal((await send(`${path}/rejection`, 'Reason')).status, 400, `${path} must preserve maker-checker`);
    }
    EmployeeRepository.readById = async () => ({ supervisorId: 30 });
    assert.equal((await send('/training/1/supervisor/rejection', 'Reason')).status, 403);
    const eventCountBeforeSelfDecisions = events.length;
    for (const path of ['/training/4/final/approval', '/training/4/final/rejection']) {
      assert.equal((await send(path, 'Reason')).status, 403, `${path} must prevent self-decision`);
    }
    for (const path of [`/exits/${selfExitId}/approval`, `/exits/${selfExitId}/rejection`]) {
      assert.equal((await send(path, 'Reason')).status, 403, `${path} must prevent self-decision`);
    }
    assert.equal(events.length, eventCountBeforeSelfDecisions, 'self-decisions must not update records');
    const directUpdate = await fetch(`${base}/exits/${exitId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-permitted': 'yes' },
      body: JSON.stringify({ status: 'rejected', finalComments: 'Bypass' }),
    });
    assert.equal(directUpdate.status, 400);
    for (const path of [
      '/employees/maintenance/1',
      '/loans/1',
      '/payrolls/1',
      '/training/2/hr',
      '/training/3/final',
      `/exits/${exitId}`,
      `/exits/${exitId}/review`,
    ]) {
      assert.equal((await send(`${path}/rejection`, 'Reason', false)).status, 403, `${path} must retain its permission check`);
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
