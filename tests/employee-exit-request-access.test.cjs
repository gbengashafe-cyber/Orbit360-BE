'use strict';
require('ts-node/register/transpile-only');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { EmployeeService } = require('../src/features/employee/employee.service');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { EmployeeChangeRequest } = require('../src/features/employee/employee-change-request.model');
const { EmployeeDraft } = require('../src/features/employee/employee-draft.model');
const { NotificationService } = require('../src/features/notifications/notification.service');
const movement = require('../src/features/staff-movement/staff-movement.scope');
const { userRepository } = require('../src/features/users/user.repository.provider');
const { EmployeeSuspension } = require('../src/features/employee/employee-suspension.model');

test('requesting EXITED status leaves the user account unchanged', async () => {
  const transaction = {};
  mock.method(db, 'transaction', async (callback) => callback(transaction));
  mock.method(movement, 'assertNoSubmittedMovement', async () => {});
  mock.method(EmployeeSuspension, 'findOne', async () => null);
  mock.method(EmployeeChangeRequest, 'findOne', async () => null);
  mock.method(EmployeeChangeRequest, 'create', async () => ({ id: 1, employeeId: 12 }));
  mock.method(EmployeeDraft, 'create', async () => ({}));
  mock.method(NotificationService, 'notifyAfterCommit', () => {});
  mock.method(EmployeeRepository, 'readById', async () => ({ status: 'ACTIVE', update: async () => {}, get: () => ({ status: 'ACTIVE' }) }));
  const userLookup = mock.method(userRepository, 'readByEmployeeId', async () => { throw new Error('User account must not be changed'); });
  await EmployeeService.initiateEmployeeMaintenance({ employeeId: 12, payload: { status: 'EXITED' }, makerId: 2 });
  assert.equal(userLookup.mock.calls.length, 0);
  mock.restoreAll();
});

test('ordinary employee maintenance keeps the employee status in its proposed draft', async () => {
  const employee = { status: 'ACTIVE', update: async function (values) { this.status = values.status; }, get: function () { return { status: this.status }; } };
  mock.method(db, 'transaction', async (callback) => callback({}));
  mock.method(movement, 'assertNoSubmittedMovement', async () => {});
  mock.method(EmployeeSuspension, 'findOne', async () => null);
  mock.method(EmployeeChangeRequest, 'findOne', async () => null);
  mock.method(EmployeeChangeRequest, 'create', async () => ({ id: 2, employeeId: 12 }));
  const draft = mock.method(EmployeeDraft, 'create', async () => ({}));
  mock.method(NotificationService, 'notifyAfterCommit', () => {});
  mock.method(EmployeeRepository, 'readById', async () => employee);
  await EmployeeService.initiateEmployeeMaintenance({ employeeId: 12, payload: { firstName: 'Ada' }, makerId: 2 });
  assert.equal(draft.mock.calls[0].arguments[0].status, 'ACTIVE');
  mock.restoreAll();
});
