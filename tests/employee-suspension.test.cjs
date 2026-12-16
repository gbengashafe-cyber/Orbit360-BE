'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db: new Sequelize('mysql://test:test@localhost/test', { logging: false }) } };
const { validateUpdateEmployee } = require('../src/features/employee/employee.validators');

function validate(suspension) {
  const req = { body: { suspension } };
  validateUpdateEmployee(req, {}, () => {});
  return req.body.validated.employee.suspension;
}

test('employee maintenance accepts suspension terms and rejects invalid percentages and dates', () => {
  assert.deepEqual(validate({ requestType: 'CREATE', startDate: '2026-11-01', endDate: null, payPercentage: 0 }), { requestType: 'CREATE', startDate: '2026-11-01', endDate: null, payPercentage: 0 });
  assert.throws(() => validate({ requestType: 'CREATE', startDate: '2026-11-01', endDate: '2026-10-31', payPercentage: 50 }));
  assert.throws(() => validate({ requestType: 'CREATE', startDate: '2026-11-01', endDate: null, payPercentage: 50.5 }));
  assert.throws(() => validate({ requestType: 'CREATE', startDate: '2026-11-01', endDate: null, payPercentage: 101 }));
  assert.throws(() => validate({ requestType: 'CREATE', endDate: null, payPercentage: 50 }));
  assert.throws(() => validate({ requestType: 'CREATE', startDate: '2026-02-30', endDate: null, payPercentage: 50 }));
  assert.deepEqual(validate({ requestType: 'LIFT', suspensionId: 7, endDate: '2026-11-30' }), { requestType: 'LIFT', suspensionId: 7, endDate: '2026-11-30' });
});
