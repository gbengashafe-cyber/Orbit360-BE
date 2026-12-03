'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const socket = process.env.ORBIT_ROLE_MYSQL_SOCKET;

test('job role approval and migration operate transactionally on MySQL', { skip: !socket, timeout: 30000 }, async () => {
  Object.assign(process.env, {
    NODE_ENV: 'development',
    PORT: '3000',
    DB_NAME: 'orbit_role_test',
    DB_USER: 'root',
    DB_PASSWORD: 'test',
    DB_HOST_NAME: 'localhost',
    DB_PORT: '3306',
    DB_TYPE: 'mysql',
    JWT_SECRET: 'test-secret',
    TEST_PASSWORD: 'test',
    AUTH_METHOD: 'LOCAL',
  });
  const db = new Sequelize('orbit_role_test', 'root', '', {
    dialect: 'mysql',
    dialectOptions: { socketPath: socket },
    logging: false,
    define: { underscored: true },
  });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const emailPath = require.resolve('../../src/utils/email.service.ts');
  require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService: {} } };
  const { Company } = require('../../src/features/company/company.model');
  const { Department } = require('../../src/features/department/department.model');
  const { JobRole } = require('../../src/features/job-role/job-role.model');
  const { Permission, JobRolePermissions } = require('../../src/features/permissions/permission.model');
  const { User } = require('../../src/features/users/user.model');
  const { JobRoleChangeRequest } = require('../../src/features/job-role/job-role-change-request.model');
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  const { JobRoleChangeService } = require('../../src/features/job-role/job-role-change.service');
  const migration = require('../../migrations/20261203100000-add-job-role-approval');
  let server;
  try {
    assert.deepEqual(await db.getQueryInterface().showAllTables(), [], 'Test schema must be empty');
    await db.query('CREATE TABLE employees (id INT PRIMARY KEY)');
    await Company.sync();
    await Department.sync();
    await JobRole.sync();
    await db.getQueryInterface().removeColumn('job_roles', 'is_active');
    await User.sync();
    await Permission.sync();
    await JobRolePermissions.sync();
    await migration.up(db.getQueryInterface(), Sequelize);
    await AuditLog.sync();
    const company = await Company.create({ name: 'Test Company' });
    const department = await Department.create({ name: 'HR', companyId: company.id });
    const account = (name) => ({
      firstName: name,
      lastName: 'Admin',
      email: `${name}@example.test`,
      password: 'test',
      profileType: 'ADMIN',
      permissionSet: 'USER_ADMIN',
      status: 'ACTIVE',
    });
    const maker = await User.create(account('maker'));
    const checker = await User.create(account('checker'));
    await Permission.bulkCreate([
      { code: 'LIST_EMPLOYEES', description: 'List' },
      { code: 'MANAGE_USERS', description: 'Users' },
    ]);
    const service = new JobRoleChangeService(
      db,
      JobRole,
      JobRolePermissions,
      Permission,
      Department,
      JobRoleChangeRequest,
      User,
      AuditLog,
    );
    const input = {
      title: 'Analyst',
      description: null,
      departmentId: department.id,
      isActive: true,
      permissions: ['LIST_EMPLOYEES'],
    };
    const created = await service.submit({ makerId: maker.id, input });
    assert.equal(await JobRole.count(), 0);
    await assert.rejects(service.review({ requestId: created.id, checkerId: maker.id, decision: 'APPROVED', comment: null }), {
      code: 403,
    });
    await service.review({ requestId: created.id, checkerId: checker.id, decision: 'APPROVED', comment: null });
    const role = await JobRole.findOne({ where: { title: 'Analyst' } });
    assert.equal(await JobRolePermissions.count({ where: { jobRoleId: role.id } }), 1);
    await JobRolePermissions.create({ jobRoleId: role.id, permission: 'MANAGE_USERS' });
    const inputWithLegacy = { ...input, description: 'Updated', permissions: ['LIST_EMPLOYEES', 'MANAGE_USERS'] };
    const change = await service.submit({ roleId: role.id, makerId: maker.id, input: inputWithLegacy });
    await assert.rejects(service.submit({ roleId: role.id, makerId: checker.id, input: inputWithLegacy }), { code: 409 });
    await service.review({ requestId: change.id, checkerId: checker.id, decision: 'APPROVED', comment: null });
    assert.equal(await JobRolePermissions.count({ where: { jobRoleId: role.id } }), 2);
    const disable = await service.submit({ roleId: role.id, makerId: maker.id, input: { ...inputWithLegacy, isActive: false } });
    await service.review({ requestId: disable.id, checkerId: checker.id, decision: 'APPROVED', comment: null });
    assert.equal((await role.reload()).isActive, false);
    assert.equal(await AuditLog.count(), 6);
    const { RefreshToken } = require('../../src/features/authentication/refresh-token.model');
    await RefreshToken.sync();
    const bcrypt = require('bcryptjs');
    const password = 'CorrectPassword123!';
    await maker.update({ password: await bcrypt.hash(password, 8) });
    await checker.update({ password: await bcrypt.hash(password, 8) });
    const { app } = require('../../src/app');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const post = (url, body, headers = {}) =>
      fetch(`${base}${url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close', ...headers },
        body: JSON.stringify(body),
      });
    const signIn = async (user) => {
      const response = await post('/auth/login', { email: user.email, password });
      assert.equal(response.status, 200);
      return {
        Cookie: response.headers
          .getSetCookie()
          .map((cookie) => cookie.split(';')[0])
          .join('; '),
        Authorization: `Bearer ${(await response.json()).data.accessToken}`,
      };
    };
    const makerSession = await signIn(maker);
    const checkerSession = await signIn(checker);
    const reactivation = await post(
      `/v1/job-roles/${role.id}/change-requests`,
      { ...inputWithLegacy, isActive: true },
      makerSession,
    );
    assert.equal(reactivation.status, 201, await reactivation.clone().text());
    const requestId = (await reactivation.json()).data.id;
    assert.equal((await post(`/v1/job-roles/change-requests/${requestId}/approval`, {}, makerSession)).status, 403);
    const approved = await post(`/v1/job-roles/change-requests/${requestId}/approval`, {}, checkerSession);
    assert.equal(approved.status, 200, await approved.text());
    assert.equal((await role.reload()).isActive, true);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
