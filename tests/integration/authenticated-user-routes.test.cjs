'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

test('protected pilot routes use the authenticated user and preserve employee data', async () => {
  Object.assign(process.env, {
    NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
    DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
  });
  const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const employeeRecord = { id: 8, firstName: 'Ada', department: { name: 'Finance' } };
  const user = { id: 3, email: 'user@example.test', permissions: ['APPROVE_EMPLOYEES'], employeeRecord };
  const authPath = require.resolve('../../src/features/authentication/auth.middleware.ts');
  require.cache[authPath] = {
    id: authPath, filename: authPath, loaded: true,
    exports: { validateAuthToken: (req, _res, next) => { if (!req.get('x-missing-user')) req.user = user; next(); } },
  };
  const dashboard = require('../../src/dashboard/personal-dashboard.service.ts');
  dashboard.getPersonalDashboard = async (email) => ({ email });
  const { ComplaintService } = require('../../src/features/complaints/complaint.service.ts');
  ComplaintService.listOwn = async (actor) => ({ data: [{ userId: actor.id }] });
  const { EmployeeService } = require('../../src/features/employee/employee.service.ts');
  const decisions = [];
  EmployeeService.approveMaintenance = async (id, checkerId, note) => decisions.push({ id, checkerId, note });
  EmployeeService.rejectMaintenance = async (id, checkerId, note) => decisions.push({ id, checkerId, note });

  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.pagination = { page: 1, rows: 10 }; next(); });
  app.use('/dashboard', require('../../src/dashboard/dashboard.routes.ts').dashboardRoutes);
  app.use('/complaints', require('../../src/features/complaints/complaint.routes.ts').complaintRoutes);
  app.use('/employees', require('../../src/features/employee/employee.routes.ts').employeeRoutes);
  app.use((error, _req, res, _next) => res.status(error.code || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const dashboardResponse = await fetch(`${base}/dashboard/me`);
    assert.equal(dashboardResponse.status, 200);
    assert.equal((await dashboardResponse.json()).data.email, user.email);
    const complaintResponse = await fetch(`${base}/complaints/me`);
    assert.equal(complaintResponse.status, 200);
    assert.equal((await complaintResponse.json()).data[0].userId, user.id);
    const employeeResponse = await fetch(`${base}/employees/me`);
    assert.deepEqual((await employeeResponse.json()).data, employeeRecord);
    for (const decision of ['approval', 'rejection']) {
      const response = await fetch(`${base}/employees/maintenance/12/${decision}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ comment: 'Reviewed' }),
      });
      assert.equal(response.status, 200);
    }
    assert.deepEqual(decisions, [
      { id: 12, checkerId: 3, note: 'Reviewed' }, { id: 12, checkerId: 3, note: 'Reviewed' },
    ]);
    for (const path of ['/dashboard/me', '/complaints/me']) {
      const response = await fetch(base + path, { headers: { 'x-missing-user': 'yes' } });
      assert.equal(response.status, 401);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
});
