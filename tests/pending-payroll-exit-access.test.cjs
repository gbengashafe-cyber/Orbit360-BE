'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op, Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { AuthorizationRepository } = require('../src/pending-authorization/pending-authorization.repository');
const { PayrollBatch } = require('../src/features/payroll/payroll-batch.model');
const { Exit } = require('../src/features/exit/exit.model');

test('payroll and exit counts and lists exclude the acting user consistently', async () => {
  const counts = {};
  const lists = {};
  PayrollBatch.count = async (query) => { counts.payrolls = query.where; return 1; };
  Exit.count = async (query) => { counts.exits = query.where; return 1; };
  PayrollBatch.findAndCountAll = async (query) => { lists.payrolls = query.where; return { count: 1, rows: [] }; };
  Exit.findAndCountAll = async (query) => { lists.exits = query.where; return { count: 1, rows: [] }; };
  const options = { page: 1, rows: 10, userId: 7, userEmployeeId: 11, limitToDirectReports: false };
  await AuthorizationRepository.getCountsByModules(['PAYROLLS', 'EXITS'], options.userId, options.userEmployeeId);
  for (const moduleName of ['PAYROLLS', 'EXITS']) {
    await AuthorizationRepository.getPendingByModule({ ...options, moduleName });
  }
  assert.deepEqual(counts.payrolls, lists.payrolls);
  assert.equal(lists.payrolls.status, 'PENDING_APPROVAL');
  assert.equal(lists.payrolls.createdBy[Op.ne], 7);
  assert.deepEqual(counts.exits, lists.exits);
  assert.equal(lists.exits.finalApprovalStatus, 'cleared');
  assert.equal(lists.exits.employeeId[Op.ne], 11);
});

test('exit scope does not construct an undefined employee filter', async () => {
  let countWhere;
  let listWhere;
  Exit.count = async (query) => { countWhere = query.where; return 0; };
  Exit.findAndCountAll = async (query) => { listWhere = query.where; return { count: 0, rows: [] }; };
  await AuthorizationRepository.getCountsByModules(['EXITS'], 7, undefined);
  await AuthorizationRepository.getPendingByModule({ moduleName: 'EXITS', page: 1, rows: 10, userId: 7, userEmployeeId: undefined, limitToDirectReports: false });
  assert.deepEqual(countWhere, { finalApprovalStatus: 'cleared' });
  assert.deepEqual(listWhere, countWhere);
});
