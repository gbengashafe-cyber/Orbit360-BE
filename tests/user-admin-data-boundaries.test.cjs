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
const { employeeRoutes } = require('../src/features/employee/employee.routes');
const { payrollRoutes } = require('../src/features/payroll/payroll.routes');
const { loanRoutes } = require('../src/features/loans/loan.routes');

test('user administration alone does not grant employee, payroll or loan record access', async () => {
  for (const [router, routePath] of [
    [employeeRoutes, '/'], [employeeRoutes, '/directory'], [employeeRoutes, '/:id'],
    [payrollRoutes, '/employees/:employeeId'], [loanRoutes, '/'],
  ]) {
    const route = router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods.get).route;
    const guard = route.stack[0].handle;
    const req = { user: { profileType: 'ADMIN', permissionSet: 'USER_ADMIN', permissions: [] } };
    await assert.rejects(guard(req, {}, () => {}), { code: 403 });
  }
});
