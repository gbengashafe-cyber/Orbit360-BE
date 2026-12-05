'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op, Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { Employee } = require('../src/features/employee/employee.model');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');

test('employee directory selects only the fields displayed by lists and selectors', async () => {
  let query;
  Employee.findAndCountAll = async (options) => { query = options; return { count: 0, rows: [] }; };
  await EmployeeRepository.findActiveDirectory({ page: 2, rows: 10, filters: { search: 'Ada', companyId: 5 } });
  assert.deepEqual(query.attributes, ['id', 'firstName', 'lastName', 'email', 'status', 'hireDate']);
  assert.deepEqual(query.include.map(({ as, attributes }) => ({ as, attributes })), [
    { as: 'company', attributes: ['name'] },
    { as: 'department', attributes: ['name'] },
    { as: 'jobRole', attributes: ['title'] },
  ]);
  assert.equal(query.limit, 10);
  assert.equal(query.offset, 10);
  assert.equal(query.where.companyId, 5);
  assert.equal(query.where[Op.or][0].firstName[Op.like], '%Ada%');
});
