'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize, Op } = require('sequelize');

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
const { LeaveDecisionService } = require('../src/features/leave/leave-decision.service');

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

test('pending leave count and list share the direct-report scope even for an HR approver', async () => {
  let countQuery;
  let listQuery;
  const originalCount = Leave.count;
  const originalList = Leave.findAndCountAll;
  Leave.count = async (query) => { countQuery = query; return 1; };
  Leave.findAndCountAll = async (query) => { listQuery = query; return { count: 1, rows: [{ id: 42 }] }; };
  try {
    const counts = await AuthorizationRepository.getCountsByModules(['LEAVES'], 1, 7);
    const result = await AuthorizationService.getPendingModuleItems({
      moduleName: 'LEAVES', page: 1, rows: 10, userId: 1, userEmployeeId: 7,
      isUserAdmin: false, userIsSupervisor: true, usersPermissions: ['APPROVE_EMPLOYEES'],
    });
    assert.equal(counts[0].count, result.pagination.total);
    assert.deepEqual(countQuery.where, listQuery.where);
    assert.equal(listQuery.where.status, 'PENDING_APPROVAL');
    assert.equal(listQuery.where.employeeId[Op.ne], 7);
    assert.deepEqual(countQuery.include[0].where, listQuery.include[0].where);
    assert.deepEqual(listQuery.include[0].where, { supervisorId: 7 });
    assert.deepEqual(listQuery.include[0].attributes, ['id', 'firstName', 'lastName']);
    assert.equal(listQuery.include[0].include, undefined);
  } finally {
    Leave.count = originalCount;
    Leave.findAndCountAll = originalList;
  }
});

test('leave requests cannot be decided without a direct supervisor or by their own employee', async () => {
  const leaveModel = { findByPk: async () => ({ id: 42, employeeId: 7, status: 'PENDING_APPROVAL' }) };
  for (const [employee, supervisorEmployeeId] of [[null, undefined], [{ id: 7, supervisorId: 7 }, 7], [{ id: 7, supervisorId: 8 }, 9]]) {
    const service = new LeaveDecisionService({}, leaveModel, { findByPk: async () => employee }, {});
    await assert.rejects(service.decide({ id: '42', action: 'approved', supervisorEmployeeId }), { code: 403 });
  }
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
