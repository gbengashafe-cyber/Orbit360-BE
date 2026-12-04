'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op, Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { AuthorizationController } = require('../src/pending-authorization/pending-authorization.controller');
const { AuthorizationRepository } = require('../src/pending-authorization/pending-authorization.repository');
const { AuthorizationService } = require('../src/pending-authorization/pending-authorization.service');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { TrainingRequest } = require('../src/features/training/training-request.model');

const request = (user) => ({ params: { moduleName: 'training requests' }, pagination: { page: 1, rows: 10 }, user });
const response = { json: (value) => value };

test('training queue requires a supervisor with reports or the final approval permission', async () => {
  EmployeeRepository.readWithNoCompany = async () => ({ count: 0 });
  await assert.rejects(AuthorizationController.getModulePending(request({ id: 1, permissions: [] }), response), { code: 403 });
  await assert.rejects(AuthorizationController.getModulePending(request({ id: 1, employeeRecord: { id: 3 }, permissions: [] }), response), { code: 403 });
  let args;
  AuthorizationService.getPendingModuleItems = async (value) => { args = value; return { data: [], pagination: {} }; };
  EmployeeRepository.readWithNoCompany = async () => ({ count: 1 });
  await AuthorizationController.getModulePending(request({ id: 1, employeeRecord: { id: 3 }, permissions: [] }), response);
  assert.equal(args.userEmployeeId, 3);
  assert.equal(args.canApproveTraining, false);
  await AuthorizationController.getModulePending(request({ id: 1, permissions: ['APPROVE_TRAINING_REQUESTS'] }), response);
  assert.equal(args.canApproveTraining, true);
});

test('training queue and counts use the same supervisor and final approval scopes', async () => {
  let listQuery;
  let countQuery;
  TrainingRequest.findAndCountAll = async (query) => { listQuery = query; return { rows: [], count: 0 }; };
  TrainingRequest.count = async (query) => { countQuery = query; return 0; };
  const supervisorScope = [{ status: 'PENDING_SUPERVISOR_APPROVAL', '$employee.supervisor_id$': 3 }];
  const approverScope = [...supervisorScope, { status: 'PENDING_HR_APPROVAL' }];
  for (const [canApproveTraining, expected] of [[false, supervisorScope], [true, approverScope]]) {
    await AuthorizationRepository.getPendingByModule({ moduleName: 'training requests', page: 1, rows: 10, userEmployeeId: 3, userId: 1, canManageEmployees: false, canApproveTraining });
    await AuthorizationRepository.getCountsByModules(['TRAINING_REQUESTS'], 1, 3, canApproveTraining);
    assert.deepEqual(listQuery.where[Op.or], expected);
    assert.deepEqual(countQuery.where[Op.or], expected);
    assert.deepEqual(listQuery.include[0].attributes, ['id', 'firstName', 'lastName', 'staffId']);
  }
});

test('supervisors receive training counts without a training approval permission', async () => {
  EmployeeRepository.readWithNoCompany = async () => ({ count: 1 });
  let modules;
  AuthorizationRepository.getCountsByModules = async (value) => { modules = value; return []; };
  await AuthorizationService.getBadgeCounts([], 1, 3);
  assert.ok(modules.includes('TRAINING_REQUESTS'));
});
