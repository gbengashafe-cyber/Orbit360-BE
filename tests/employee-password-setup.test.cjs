'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test', AUTH_METHOD: 'LOCAL',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { companyAssignmentService } = require('../src/features/company/company-assignment.provider');
companyAssignmentService.assertAssignable = async () => {};
const { departmentAssignmentService } = require('../src/features/department/department-assignment.provider');
departmentAssignmentService.assertAssignable = async () => {};
const { EmployeeService } = require('../src/features/employee/employee.service');
const { EmployeeChangeRequest } = require('../src/features/employee/employee-change-request.model');
const { EmployeeDraft } = require('../src/features/employee/employee-draft.model');
const { Employee } = require('../src/features/employee/employee.model');
const { Company } = require('../src/features/company/company.model');
const { userRepository } = require('../src/features/users/user.repository.provider');
const { passwordSetupService } = require('../src/features/authentication/password-setup.provider');
const { MailUtil } = require('../src/utils/mail.util');
const { env } = require('../src/config/env');
const { jobRoleAssignmentService } = require('../src/features/job-role/job-role-assignment.provider');
const { NotificationService } = require('../src/features/notifications/notification.service');

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
let committed;
let created;
let issued;
let delivered;
let welcome;
function setup(shouldCreateUser) {
  committed = false; created = undefined; issued = undefined; delivered = undefined; welcome = undefined;
  db.transaction = async (callback) => { const result = await callback(transaction); committed = true; return result; };
  EmployeeChangeRequest.findByPk = async () => ({ status: 'PENDING_APPROVAL', requestedBy: 1, employeeId: 10, actionType: 'CREATE', update: async () => {} });
  EmployeeChangeRequest.update = async () => [1];
  NotificationService.notifyAfterCommit = () => {};
  EmployeeDraft.findOne = async () => ({ companyId: 1, email: 'employee@example.test', get: () => ({ email: 'employee@example.test', firstName: 'Test', lastName: 'Person' }) });
  Employee.update = async () => {};
  Employee.findByPk = async () => ({ id: 10, companyId: 1, email: 'employee@example.test', firstName: 'Test', lastName: 'Person', shouldCreateUser });
  Company.findAll = async () => [];
  jobRoleAssignmentService.assertAssignable = async () => {};
  userRepository.readByEmployeeId = async () => null;
  userRepository.create = async (value, actualTransaction) => { assert.equal(actualTransaction, transaction); created = value; return { id: 20 }; };
  passwordSetupService.issue = async (value) => { issued = value; return 'setup-token'; };
  passwordSetupService.deliver = async (value) => { assert.equal(committed, true); delivered = value; return true; };
  MailUtil.sendMail = async (value) => { assert.equal(committed, true); welcome = value; return true; };
}

test('approved employee creation issues local setup only when account creation is selected', async () => {
  env.AUTH_METHOD = 'LOCAL';
  setup(true);
  await EmployeeService.approveMaintenance(1, 2, '');
  assert.equal(created.password, null);
  assert.equal(created.profileType, 'EMPLOYEE');
  assert.deepEqual(issued, { userId: 20, email: 'employee@example.test', transaction });
  assert.deepEqual(delivered, { email: 'employee@example.test', token: 'setup-token' });
  setup(false);
  await EmployeeService.approveMaintenance(1, 2, '');
  assert.equal(created, undefined);
  assert.equal(issued, undefined);
  assert.equal(delivered, undefined);
});

test('LDAP account creation does not issue a local setup link', async () => {
  env.AUTH_METHOD = 'LDAP';
  setup(true);
  await EmployeeService.approveMaintenance(1, 2, '');
  assert.equal(created.password, null);
  assert.equal(issued, undefined);
  assert.equal(delivered, undefined);
  assert.equal(welcome.to, 'employee@example.test');
  env.AUTH_METHOD = 'LOCAL';
});
