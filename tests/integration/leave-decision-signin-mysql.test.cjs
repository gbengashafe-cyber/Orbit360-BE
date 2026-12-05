'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const bcrypt = require('bcryptjs');
const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test('leave decisions use the real sign-in, access token and supervisor checks', { skip: !socket, timeout: 30000 }, async () => {
  assert.match(database, /^orbit_userflow_test(?:_[a-z0-9]+)?$/);
  Object.assign(process.env, {
    NODE_ENV: 'development',
    PORT: '3000',
    DB_NAME: database,
    DB_USER: 'root',
    DB_PASSWORD: 'test',
    DB_HOST_NAME: 'localhost',
    DB_PORT: '3306',
    DB_TYPE: 'mysql',
    JWT_SECRET: 'test-secret',
    TEST_PASSWORD: 'test',
    AUTH_METHOD: 'LOCAL',
  });
  const db = new Sequelize(database, 'root', '', {
    dialect: 'mysql',
    dialectOptions: { socketPath: socket },
    logging: false,
    define: { underscored: true },
  });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const emailPath = require.resolve('../../src/utils/email.service.ts');
  require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService: {} } };
  const { User } = require('../../src/features/users/user.model');
  const { RefreshToken } = require('../../src/features/authentication/refresh-token.model');
  const { Leave } = require('../../src/features/leave/leave.model');
  const { Employee } = require('../../src/features/employee/employee.model');
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  let server;
  try {
    assert.deepEqual(await db.getQueryInterface().showAllTables(), [], 'Test schema must be empty');
    await db.query('CREATE TABLE companies (id INT PRIMARY KEY, name VARCHAR(100), description VARCHAR(100))');
    await db.query('CREATE TABLE departments (id INT PRIMARY KEY, name VARCHAR(100), description VARCHAR(100))');
    await db.query('CREATE TABLE job_roles (id INT PRIMARY KEY, title VARCHAR(100), description VARCHAR(100))');
    await db.query('CREATE TABLE job_role_permissions (job_role_id INT, permission VARCHAR(50))');
    await db.query(
      'CREATE TABLE employees (id INT PRIMARY KEY, first_name VARCHAR(50), last_name VARCHAR(50), staff_id VARCHAR(10), email VARCHAR(100), supervisor_id INT NULL, department_id INT, company_id INT, job_role_id INT, status VARCHAR(30), updated_at DATETIME NULL)',
    );
    await db.query("INSERT INTO companies VALUES (1, 'Company', NULL)");
    await db.query("INSERT INTO departments VALUES (1, 'Operations', NULL)");
    await db.query("INSERT INTO job_roles VALUES (1, 'Employee', NULL)");
    await db.query(
      "INSERT INTO employees VALUES (1,'Sam','Supervisor','S1','supervisor@example.test',NULL,1,1,1,'ACTIVE',NULL),(2,'Ada','Employee','S2','ada@example.test',1,1,1,1,'ACTIVE',NULL),(3,'Other','Employee','S3','other@example.test',NULL,1,1,1,'ACTIVE',NULL)",
    );
    // The sign-in middleware loads employee attributes when checking whether the user supervises anyone.
    const employeeColumns = await db.getQueryInterface().describeTable('employees');
    for (const attribute of Object.values(Employee.getAttributes())) {
      const column = attribute.field || attribute.fieldName;
      if (!employeeColumns[column]) {
        await db.getQueryInterface().addColumn('employees', column, { type: Sequelize.TEXT, allowNull: true });
      }
    }
    await User.sync();
    await RefreshToken.sync();
    await AuditLog.sync();
    await Leave.sync();
    const password = 'CorrectPassword123!';
    const hash = await bcrypt.hash(password, 8);
    await User.create({
      firstName: 'Sam',
      lastName: 'Supervisor',
      email: 'supervisor@example.test',
      password: hash,
      employeeId: 1,
      profileType: 'EMPLOYEE',
      permissionSet: null,
      status: 'ACTIVE',
    });
    await User.create({
      firstName: 'Other',
      lastName: 'Employee',
      email: 'other@example.test',
      password: hash,
      employeeId: 3,
      profileType: 'EMPLOYEE',
      permissionSet: null,
      status: 'ACTIVE',
    });
    const createLeave = () =>
      Leave.create({
        employeeId: 2,
        startDate: new Date('2026-12-07'),
        endDate: new Date('2026-12-08'),
        type: 'annual',
        status: 'PENDING_APPROVAL',
        reason: 'Leave',
      });
    const rejectedLeave = await createLeave();
    const approvedLeave = await createLeave();
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use(require('cookie-parser')());
    app.use((req, _res, next) => {
      req.pagination = { page: 1, rows: 10 };
      next();
    });
    app.use('/auth', require('../../src/features/authentication/auth.routes').authRoutes);
    app.use('/leaves', require('../../src/features/leave/leave.routes').leaveRoutes);
    app.use((error, _req, res, _next) => res.status(error.code || 500).json({ message: error.message }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const signIn = async (email) => {
      const response = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      return {
        Cookie: response.headers
          .getSetCookie()
          .map((cookie) => cookie.split(';')[0])
          .join('; '),
        Authorization: `Bearer ${(await response.json()).data.accessToken}`,
        'Content-Type': 'application/json',
      };
    };
    const supervisor = await signIn('supervisor@example.test');
    const other = await signIn('other@example.test');
    const decide = (id, action, headers, comment) =>
      fetch(`${base}/leaves/${id}/${action}`, { method: 'POST', headers, body: JSON.stringify({ comment }) });
    const blankRejection = await decide(rejectedLeave.id, 'rejection', supervisor, ' ');
    assert.equal(blankRejection.status, 400, await blankRejection.text());
    assert.equal((await decide(rejectedLeave.id, 'rejection', other, 'Reason')).status, 403);
    assert.equal((await decide(rejectedLeave.id, 'rejection', supervisor, 'Not approved')).status, 200);
    assert.equal((await rejectedLeave.reload()).reviewerComment, 'Not approved');
    assert.equal((await decide(approvedLeave.id, 'approval', supervisor, 'Proceed')).status, 200);
    assert.equal((await approvedLeave.reload()).reviewerComment, 'Proceed');
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
