'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op, Sequelize } = require('sequelize');
Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { AuthorizationController } = require('../src/pending-authorization/pending-authorization.controller');
const { AuthorizationService } = require('../src/pending-authorization/pending-authorization.service');
const { AuthorizationRepository } = require('../src/pending-authorization/pending-authorization.repository');
const { UserChangeRequest } = require('../src/features/users/user-change-request.model');
const { CompanyChangeRequest } = require('../src/features/company/company-change-request.model');
const { DepartmentChangeRequest } = require('../src/features/department/department-change-request.model');
const { JobRoleChangeRequest } = require('../src/features/job-role/job-role-change-request.model');

test('only user administrators may access the users queue', async () => {
  const req = { params: { moduleName: 'users' }, pagination: { page: 1, rows: 10 }, user: { id: 1, profileType: 'ADMIN', permissionSet: 'AUDIT', permissions: [] } };
  await assert.rejects(AuthorizationController.getModulePending(req, { json: () => {} }), { code: 403 });
});

test('administrative queues remain restricted even with similarly named approval permissions', async () => {
  for (const moduleName of ['users', 'job roles', 'departments', 'companies']) {
    const req = { params: { moduleName }, pagination: { page: 1, rows: 10 }, user: { id: 1, profileType: 'EMPLOYEE', permissions: ['APPROVE_USERS', 'APPROVE_JOB_ROLES', 'APPROVE_DEPARTMENTS', 'APPROVE_COMPANIES'] } };
    await assert.rejects(AuthorizationController.getModulePending(req, { json: () => {} }), { code: 403 });
  }
  assert.deepEqual(await AuthorizationService.getBadgeCounts(['APPROVE_USERS', 'APPROVE_JOB_ROLES', 'APPROVE_DEPARTMENTS', 'APPROVE_COMPANIES'], 8, undefined, false), { total: 0, breakdown: {} });
});

test('user change counts and pages exclude the current maker', async () => {
  let countQuery;
  let listQuery;
  UserChangeRequest.count = async (query) => { countQuery = query; return 2; };
  JobRoleChangeRequest.count = async () => 0;
  DepartmentChangeRequest.count = async () => 0;
  CompanyChangeRequest.count = async () => 0;
  UserChangeRequest.findAndCountAll = async (query) => { listQuery = query; return { count: 2, rows: [] }; };
  const result = await AuthorizationService.getBadgeCounts([], 7, undefined, true);
  assert.deepEqual(result, { total: 2, breakdown: { 'users': 2, 'job roles': 0, 'departments': 0, 'companies': 0 } });
  assert.equal(countQuery.where.requestedBy[Op.ne], 7);
  await AuthorizationRepository.getPendingByModule({ moduleName: 'users', userId: 7, page: 2, rows: 10, canManageEmployees: false });
  assert.equal(listQuery.where.requestedBy[Op.ne], 7);
  assert.equal(listQuery.where.requestStatus, 'PENDING_APPROVAL');
  assert.equal(listQuery.offset, 10);
  assert.deepEqual(listQuery.attributes.exclude, ['originalStateHash']);
});

test('non-administrators do not receive user change counts', async () => {
  UserChangeRequest.count = async () => { throw new Error('User changes should not be queried'); };
  assert.deepEqual(await AuthorizationService.getBadgeCounts([], 8, undefined, false), { total: 0, breakdown: {} });
});
