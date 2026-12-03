'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { JobRolePermissionService } = require('../src/features/job-role/job-role-permission.service');
const { jobRoleRoutes } = require('../src/features/job-role/job-role.routes');

test('permission catalog returns only codes and descriptions in a stable order', async () => {
  let query;
  const service = new JobRolePermissionService({ findAll: async (input) => { query = input; return [{ code: 'LIST_EMPLOYEES', description: 'View employee records' }]; } });
  assert.equal((await service.list())[0].code, 'LIST_EMPLOYEES');
  assert.deepEqual(query.attributes, ['code', 'description']);
  assert.deepEqual(query.order, [['code', 'ASC']]);
});

test('permission catalog route requires user administration', async () => {
  const route = jobRoleRoutes.stack.find((layer) => layer.route?.path === '/permissions').route;
  assert.equal(jobRoleRoutes.stack.findIndex((layer) => layer.route?.path === '/permissions') < jobRoleRoutes.stack.findIndex((layer) => layer.route?.path === '/:id'), true);
  assert.throws(() => route.stack[0].handle({ user: { profileType: 'ADMIN', permissionSet: 'AUDIT' } }, {}, () => {}), { code: 403 });
  let called = false;
  await route.stack[0].handle({ user: { profileType: 'ADMIN', permissionSet: 'USER_ADMIN' } }, {}, () => { called = true; });
  assert.equal(called, true);
});
