'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const bcrypt = require('bcryptjs');

const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test('password setup links expire, can be resent, and are consumed once with real MySQL and HTTP', { skip: !socket, timeout: 30000 }, async () => {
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
  const { PasswordSetupToken } = require('../../src/features/authentication/password-setup-token.model');
  const { RefreshToken } = require('../../src/features/authentication/refresh-token.model');
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  const { MailUtil } = require('../../src/utils/mail.util');
  const mail = [];
  let mailSucceeds = true;
  MailUtil.sendMail = async (message) => { mail.push(message); return mailSucceeds; };
  const { passwordSetupService } = require('../../src/features/authentication/password-setup.provider');
  const createTokens = require('../../migrations/20261201180000-create-password-setup-tokens');
  const allowUnsetPassword = require('../../migrations/20261201181000-allow-unset-local-password');
  let server;
  try {
    assert.equal((await db.getQueryInterface().showAllTables()).length, 0, 'Test schema must be empty');
    await db.query('CREATE TABLE employees (id INT PRIMARY KEY)');
    await db.query('INSERT INTO employees (id) VALUES (1), (2)');
    await User.sync();
    await db.getQueryInterface().changeColumn('users', 'password', { type: Sequelize.STRING, allowNull: false });
    await db.query("INSERT INTO users (first_name,last_name,email,password,profile_type,status,access_version,created_at,updated_at) VALUES ('Existing','User','existing@example.test','test','EMPLOYEE','ACTIVE',0,NOW(),NOW())");
    await allowUnsetPassword.up(db.getQueryInterface(), Sequelize);
    assert.equal((await User.findOne({ where: { email: 'existing@example.test' } })).password, 'test');
    await createTokens.up(db.getQueryInterface(), Sequelize);
    await RefreshToken.sync();
    await AuditLog.sync();
    const user = await User.create({ firstName: 'New', lastName: 'Employee', email: 'new@example.test', password: null, employeeId: 1, status: 'ACTIVE' });
    const originalToken = await db.transaction((transaction) => passwordSetupService.issue({ userId: user.id, email: user.email, transaction }));
    const stored = await PasswordSetupToken.findOne({ where: { userId: user.id } });
    assert.notEqual(stored.tokenHash, originalToken);
    assert(Math.abs(stored.expiresAt.getTime() - Date.now() - 24 * 60 * 60 * 1000) < 10000);
    await passwordSetupService.deliver({ email: user.email, token: originalToken });
    assert.match(mail[0].body, /setup-password#token=/);
    const { app } = require('../../src/app');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}/api/auth`;
    const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close' }, body: JSON.stringify(body) });
    assert.equal((await post('/login', { email: user.email, password: 'unusable-placeholder' })).status, 401);
    assert.equal((await post('/password-setup/complete', { token: originalToken, password: 'weak' })).status, 400);
    await user.update({ email: 'changed@example.test' });
    assert.equal((await post('/password-setup/complete', { token: originalToken, password: 'ValidPassword123!' })).status, 400);
    await user.update({ email: 'new@example.test' });
    await db.query('UPDATE password_setup_tokens SET expires_at = ?, updated_at = ? WHERE id = ?', {
      replacements: ['2000-01-01 00:00:00', '2000-01-01 00:00:00', stored.id],
    });
    assert.equal((await post('/password-setup/complete', { token: originalToken, password: 'ValidPassword123!' })).status, 400);
    const missing = await post('/password-setup/request', { email: 'missing@example.test' });
    const resend = await post('/password-setup/request', { email: user.email });
    assert.equal(missing.status, 200);
    assert.equal(resend.status, 200);
    assert.equal((await missing.json()).message, (await resend.json()).message);
    assert.equal(mail.length, 2);
    const link = mail[1].body.match(/href="([^"]+)"/)[1];
    const replacementToken = new URLSearchParams(new URL(link).hash.slice(1)).get('token');
    assert.notEqual(replacementToken, originalToken);
    assert.equal((await post('/password-setup/complete', { token: originalToken, password: 'ValidPassword123!' })).status, 400);
    const outcomes = await Promise.all([
      post('/password-setup/complete', { token: replacementToken, password: 'ValidPassword123!' }),
      post('/password-setup/complete', { token: replacementToken, password: 'ValidPassword123!' }),
    ]);
    assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 400]);
    const signedIn = await post('/login', { email: user.email, password: 'ValidPassword123!' });
    assert.equal(signedIn.status, 200);
    const sessionToken = (await signedIn.json()).data.accessToken;
    const sessionCookies = signedIn.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
    const updated = await User.findByPk(user.id);
    assert.equal(updated.accessVersion, 1);
    assert.equal(await bcrypt.compare('ValidPassword123!', updated.password), true);
    await db.query('UPDATE password_setup_tokens SET updated_at = ? WHERE user_id = ?', {
      replacements: ['2000-01-01 00:00:00', user.id],
    });
    await post('/password-setup/request', { email: user.email });
    assert.equal(mail.length, 3, 'Active employees with existing passwords may request a reset');
    const resetLink = mail[2].body.match(/href="([^"]+)"/)[1];
    const resetToken = new URLSearchParams(new URL(resetLink).hash.slice(1)).get('token');
    assert.equal((await post('/password-setup/complete', { token: resetToken, password: 'AnotherPassword123!' })).status, 200);
    assert.equal((await post('/login', { email: user.email, password: 'ValidPassword123!' })).status, 401);
    assert.equal((await post('/login', { email: user.email, password: 'AnotherPassword123!' })).status, 200);
    const oldSession = await fetch(`${base}/me`, {
      headers: { Authorization: `Bearer ${sessionToken}`, Cookie: sessionCookies, Connection: 'close' },
    });
    assert.equal(oldSession.status, 401, 'Resetting a password must invalidate existing sessions');
    assert.equal((await User.findByPk(user.id)).accessVersion, 2);
    const awaiting = await User.create({ firstName: 'Pending', lastName: 'Employee', email: 'pending@example.test', password: null, employeeId: 2, status: 'ACTIVE' });
    mailSucceeds = false;
    const failedDelivery = await post('/password-setup/request', { email: awaiting.email });
    assert.equal(failedDelivery.status, 200);
    const deliveryResponse = await failedDelivery.json();
    assert.deepEqual(deliveryResponse.data, {});
    assert(await PasswordSetupToken.findOne({ where: { userId: awaiting.id } }));
    await post('/password-setup/request', { email: awaiting.email });
    assert.equal(mail.length, 4, 'Repeated requests must respect the resend cooldown');
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
