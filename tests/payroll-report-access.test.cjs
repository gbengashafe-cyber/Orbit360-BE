'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Sequelize } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { payrollReportRoutes } = require('../src/features/payroll/reports/payroll-report.routes');
const { PayrollReportController } = require('../src/features/payroll/reports/payroll-report.controller');
const { PayrollReportRepository } = require('../src/features/payroll/reports/payroll-report.repository');

test('audit-only users cannot read, download, upload or delete payroll reports', async () => {
  for (const [routePath, method] of [['/', 'get'], ['/:id/download', 'get'], ['/', 'post'], ['/:id', 'delete']]) {
    const route = payrollReportRoutes.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route;
    const permissionGuard = route.stack[1].handle;
    await assert.rejects(permissionGuard({ user: { permissions: ['VIEW_AUDIT_LOGS'] } }, {}, () => {}), { code: 403 });
    let allowed = false;
    const permission = method === 'get' ? 'LIST_PAYROLLS' : 'MANAGE_PAYROLLS';
    await permissionGuard({ user: { permissions: [permission] } }, {}, () => { allowed = true; });
    assert.equal(allowed, true);
  }
});

test('report downloads use only the stored filename basename', async () => {
  PayrollReportRepository.findById = async () => ({ fileName: '../sensitive.csv' });
  let actual;
  await PayrollReportController.download({ params: { id: '1' } }, { download: (file, name) => { actual = { file, name }; } }, () => {});
  assert.equal(actual.name, 'sensitive.csv');
  assert.equal(path.basename(actual.file), 'sensitive.csv');
  assert.equal(path.dirname(actual.file), path.resolve('payroll-reports'));
});
