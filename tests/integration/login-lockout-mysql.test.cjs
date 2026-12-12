'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const bcrypt = require('bcryptjs');

const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test('failed logins, concurrent lockout and maker-checker unlock work against MySQL and HTTP', { skip: !socket, timeout: 30000 }, async () => {
  assert.match(database, /^orbit_userflow_test(?:_[a-z0-9]+)?$/, 'Only a designated test schema may be used');
  Object.assign(process.env, {
    NODE_ENV: 'development', PORT: '3000', DB_NAME: database, DB_USER: 'root', DB_PASSWORD: 'test',
    DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test-secret', TEST_PASSWORD: 'test', AUTH_METHOD: 'LOCAL',
  });
  const db = new Sequelize(database, 'root', '', { dialect: 'mysql', dialectOptions: { socketPath: socket }, logging: false, define: { underscored: true } });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const emailPath = require.resolve('../../src/utils/email.service.ts');
  require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService: {} } };
  const { User } = require('../../src/features/users/user.model');
  const { RefreshToken } = require('../../src/features/authentication/refresh-token.model');
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  const addAttempts = require('../../migrations/20261202100000-add-failed-login-attempts');
  const createChanges = require('../../migrations/20261201140000-create-user-change-requests');
  const addHash = require('../../migrations/20261201150000-add-user-change-original-state-hash');
  const addUserCreation = require('../../migrations/20261203110000-user-creation-requests');
  let server;
  try {
    assert.equal((await db.getQueryInterface().showAllTables()).length, 0, 'Test schema must be empty');
    await db.query('CREATE TABLE employees (id INT PRIMARY KEY)');
    await User.sync();
    await db.getQueryInterface().removeColumn('users', 'failed_login_attempts');
    await db.query("INSERT INTO users (first_name,last_name,email,password,profile_type,status,access_version,created_at,updated_at) VALUES ('Existing','User','existing@example.test','test','EMPLOYEE','ACTIVE',0,NOW(),NOW())");
    await addAttempts.up(db.getQueryInterface(), Sequelize);
    assert.equal((await User.findOne({ where: { email: 'existing@example.test' } })).failedLoginAttempts, 0);
    await createChanges.up(db.getQueryInterface(), Sequelize);
    await addHash.up(db.getQueryInterface(), Sequelize);
    await addUserCreation.up(db.getQueryInterface(), Sequelize);
    await RefreshToken.sync();
    await AuditLog.sync();
    const password = 'CorrectPassword123!';
    const passwordHash = await bcrypt.hash(password, 8);
    const account = (name, profileType, permissionSet) => ({ firstName: name, lastName: 'Tester', email: `${name.toLowerCase()}@example.test`, password: passwordHash, status: 'ACTIVE', profileType, permissionSet });
    const employee = await User.create(account('Employee', 'EMPLOYEE', null));
    const maker = await User.create(account('Maker', 'ADMIN', 'USER_ADMIN'));
    const checker = await User.create(account('Checker', 'ADMIN', 'USER_ADMIN'));
    const { app } = require('../../src/app');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const post = (url, body, headers = {}) => fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', ...headers }, body: JSON.stringify(body) });
    const login = (user, value = password) => post('/auth/login', { email: user.email, password: value });
    const getSession = async (user) => {
      const response = await login(user);
      assert.equal(response.status, 200);
      const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
      return { Cookie: cookies, Authorization: `Bearer ${(await response.json()).data.accessToken}` };
    };
    const oldSession = await getSession(employee);
    assert.equal((await login(employee, 'wrong')).status, 401);
    assert.equal((await login(employee, 'wrong')).status, 401);
    assert.equal((await User.findByPk(employee.id)).failedLoginAttempts, 2);
    assert.equal((await login(employee)).status, 200);
    assert.equal((await User.findByPk(employee.id)).failedLoginAttempts, 0);
    const failures = await Promise.all(Array.from({ length: 5 }, () => login(employee, 'wrong')));
    assert(failures.every((response) => response.status === 401));
    const locked = await User.findByPk(employee.id);
    assert.equal(locked.status, 'LOCKED');
    assert.equal(locked.failedLoginAttempts, 5);
    assert.equal(locked.accessVersion, 1);
    assert.equal((await login(employee)).status, 401);
    assert.equal((await fetch(`${base}/auth/me`, { headers: oldSession })).status, 401);
    assert.equal((await post('/auth/refresh', {}, oldSession)).status, 401);
    const makerSession = await getSession(maker);
    const checkerSession = await getSession(checker);
    const requestResponse = await fetch(`${base}/v1/users/${employee.id}`, { method: 'PUT', headers: { ...makerSession, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ACTIVE' }) });
    assert.equal(requestResponse.status, 201);
    const requestId = (await requestResponse.json()).data.id;
    assert.equal((await User.findByPk(employee.id)).status, 'LOCKED');
    assert.equal((await post(`/v1/users/change-requests/${requestId}/approval`, {}, makerSession)).status, 403);
    assert.equal((await post(`/v1/users/change-requests/${requestId}/approval`, {}, checkerSession)).status, 200);
    const unlocked = await User.findByPk(employee.id);
    assert.equal(unlocked.status, 'ACTIVE');
    assert.equal(unlocked.failedLoginAttempts, 0);
    assert.equal(unlocked.accessVersion, 2);
    assert.equal((await login(employee)).status, 200);
    assert.equal(await AuditLog.count({ where: { entityId: String(employee.id), description: 'Account locked after failed sign-in attempts' } }), 1);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
