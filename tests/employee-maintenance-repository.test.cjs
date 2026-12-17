'use strict';
require('ts-node/register/transpile-only');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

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
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { EmployeeChangeRequest } = require('../src/features/employee/employee-change-request.model');
const { Employee } = require('../src/features/employee/employee.model');
const { LoanRepository } = require('../src/features/loans/loan.repository');
const { Loan } = require('../src/features/loans/loan.model');

test('approval locks the employee and decides only a pending request within the transaction', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const find = mock.method(Employee, 'findByPk', async () => null);
  const decide = mock.method(EmployeeChangeRequest, 'update', async () => [1]);
  try {
    await EmployeeRepository.lockForApproval(7, transaction);
    await EmployeeRepository.decideChangeRequest({ requestId: 12, status: 'APPROVED', checkerId: 3, comment: 'ok', transaction });
    assert.deepEqual(find.mock.calls[0].arguments, [7, { transaction, lock: 'UPDATE' }]);
    assert.deepEqual(decide.mock.calls[0].arguments, [
      { status: 'APPROVED', reviewedBy: 3, reviewerComment: 'ok' },
      { where: { id: 12, status: 'PENDING_APPROVAL' }, transaction },
    ]);
  } finally {
    mock.restoreAll();
  }
});

test('loan cancellation remains conditional on owner and pending status', async () => {
  const update = mock.method(Loan, 'update', async () => [1]);
  try {
    await LoanRepository.cancelPending({ loanId: 11, employeeId: 7 });
    assert.deepEqual(update.mock.calls[0].arguments, [
      { status: 'CANCELLED' },
      { where: { id: 11, employeeId: 7, status: ['PENDING_APPROVAL', 'PENDING_REVIEW'] } },
    ]);
  } finally {
    mock.restoreAll();
  }
});
