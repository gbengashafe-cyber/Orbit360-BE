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
const { AuthorizationRepository } = require('../src/pending-authorization/pending-authorization.repository');
const { AuthorizationService } = require('../src/pending-authorization/pending-authorization.service');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { Leave } = require('../src/features/leave/leave.model');
const { LeaveController } = require('../src/features/leave/leave.controller');

test('employee management leave reads return only the employee summary', async () => {
  const queries = [];
  const originalList = Leave.findAndCountAll;
  const originalFind = Leave.findByPk;
  Leave.findAndCountAll = async (query) => { queries.push(query); return { count: 0, rows: [] }; };
  Leave.findByPk = async (_id, query) => { queries.push(query); return {}; };
  const user = { permissions: ['MANAGE_EMPLOYEES'] };
  const res = { json: () => {} };
  try {
    await LeaveController.getAll({ user, pagination: { page: 1, rows: 10 } }, res);
    await LeaveController.getById({ user, params: { id: '1' } }, res);
    for (const query of queries) {
      assert.deepEqual(query.include[0].attributes, ['id', 'firstName', 'lastName', 'supervisorId']);
    }
  } finally {
    Leave.findAndCountAll = originalList;
    Leave.findByPk = originalFind;
  }
});

test('pending leave details are scoped to the acting supervisor and employee data is limited', async () => {
  let query;
  Leave.findAndCountAll = async (value) => { query = value; return { count: 0, rows: [] }; };
  await AuthorizationRepository.getPendingByModule({
    moduleName: 'LEAVES', page: 1, rows: 10, userId: 1, userEmployeeId: 7, limitToDirectReports: true,
  });
  assert.deepEqual(query.include[0].where, { supervisorId: 7 });
  assert.deepEqual(query.include[0].attributes, ['id', 'firstName', 'lastName']);
  assert.equal(query.include[0].include, undefined);
  await AuthorizationRepository.getPendingByModule({
    moduleName: 'LEAVES', page: 1, rows: 10, userId: 2, userEmployeeId: 8, limitToDirectReports: false,
  });
  assert.equal(query.include[0].where, undefined);
  assert.deepEqual(query.include[0].attributes, ['id', 'firstName', 'lastName']);
});

test('the grouped approval dashboard does not load unrelated modules', async () => {
  let leaveInput;
  AuthorizationRepository.getPendingLoans = async () => { throw new Error('Loans should not be loaded'); };
  AuthorizationRepository.getPendingEmployees = async () => { throw new Error('Employees should not be loaded'); };
  AuthorizationRepository.getPendingLeaves = async (value) => { leaveInput = value; return []; };
  const result = await AuthorizationService.getGroupedPending({ page: 1, rows: 10, permissions: ['AUDIT_LIST_LEAVES'], employeeId: 7 });
  assert.deepEqual(leaveInput, { limit: 10, supervisorId: 7 });
  assert.deepEqual(result.data, { loans: [], leaves: [], employees: [] });
});

test('a user without an employee record is not treated as a supervisor', async () => {
  EmployeeRepository.readWithNoCompany = async () => { throw new Error('Supervisor lookup should not run'); };
  const result = await AuthorizationService.getBadgeCounts([], 1, undefined);
  assert.deepEqual(result, { total: 0, breakdown: {} });
});
