'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

test('payroll override routes require the corresponding permission', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
  const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const authPath = require.resolve('../../src/features/authentication/auth.middleware.ts');
  require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { validateAuthToken: (req, _res, next) => {
    req.user = { id: 2, permissions: req.get('x-permission') ? [req.get('x-permission')] : [] };
    next();
  } } };
  const { PayrollService } = require('../../src/features/payroll/payroll.service');
  let decisions = 0;
  PayrollService.requestOverride = async () => {};
  PayrollService.decideOverride = async () => { decisions++; };
  const express = require('express');
  const { payrollRoutes } = require('../../src/features/payroll/payroll.routes');
  const app = express();
  app.use(express.json());
  app.use('/payrolls', payrollRoutes);
  app.use((error, _req, res, _next) => res.status(error.code || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const request = (path, permission, body = {}) => fetch(`http://127.0.0.1:${server.address().port}/payrolls/1/${path}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', 'x-permission': permission }, body: JSON.stringify(body),
    });
    assert.equal((await request('override-request', '')).status, 403);
    assert.equal((await request('override-request', 'MANAGE_PAYROLLS')).status, 200);
    assert.equal((await request('override-approval', 'MANAGE_PAYROLLS')).status, 403);
    assert.equal((await request('override-rejection', 'MANAGE_PAYROLLS', { comment: 'Reason' })).status, 403);
    assert.equal((await request('override-approval', 'APPROVE_PAYROLL_OVERRIDE')).status, 200);
    assert.equal((await request('override-rejection', 'APPROVE_PAYROLL_OVERRIDE', { comment: 'Reason' })).status, 200);
    assert.equal(decisions, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
});
