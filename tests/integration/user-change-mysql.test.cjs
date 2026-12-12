'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test(
  'users, migrations, locking and audit events work on an empty MySQL test schema',
  { skip: !socket, timeout: 30000 },
  async () => {
    assert.match(database, /^orbit_userflow_test(?:_[a-z0-9]+)?$/, 'Only a designated test schema may be used');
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
    });
    const db = new Sequelize(database, 'root', '', {
      dialect: 'mysql',
      dialectOptions: { socketPath: socket },
      logging: false,
      define: { underscored: true },
    });
    const dbPath = require.resolve('../../src/db/index.ts');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
    const { User } = require('../../src/features/users/user.model');
    const { UserChangeRequest } = require('../../src/features/users/user-change-request.model');
    const { AuditLog } = require('../../src/audit-log/audit-log.model');
    const { UserChangeRequestRepository } = require('../../src/features/users/user-change-request.repository');
    const { UserChangeRequestService } = require('../../src/features/users/user-change-request.service');
    const createRequests = require('../../migrations/20261201140000-create-user-change-requests');
    const addHash = require('../../migrations/20261201150000-add-user-change-original-state-hash');
    const addVersion = require('../../migrations/20261201160000-add-user-access-version');
    const addRoleChanges = require('../../migrations/20261203100000-add-job-role-approval');
    const addDepartmentChanges = require('../../migrations/20261203120000-department-approval');
    const addCompanyChanges = require('../../migrations/20261203130000-company-approval');
    const addUserCreation = require('../../migrations/20261203110000-user-creation-requests');

    try {
      const tables = await db.getQueryInterface().showAllTables();
      assert.equal(tables.length, 0, 'The explicitly designated test schema must be empty');
      await db.query('CREATE TABLE employees (id INT PRIMARY KEY)');
      await db.query('CREATE TABLE companies (id INT PRIMARY KEY)');
      await db.query('CREATE TABLE departments (id INT PRIMARY KEY)');
      await db.query('CREATE TABLE job_roles (id INT PRIMARY KEY)');
      await User.sync();
      await db.getQueryInterface().removeColumn('users', 'access_version');
      await addVersion.up(db.getQueryInterface(), Sequelize);
      await createRequests.up(db.getQueryInterface(), Sequelize);
      await addHash.up(db.getQueryInterface(), Sequelize);
      await addUserCreation.up(db.getQueryInterface(), Sequelize);
      await addRoleChanges.up(db.getQueryInterface(), Sequelize);
      await addDepartmentChanges.up(db.getQueryInterface(), Sequelize);
      await addCompanyChanges.up(db.getQueryInterface(), Sequelize);
      await AuditLog.sync();

      const account = (firstName, profileType, permissionSet) => ({
        firstName,
        lastName: 'Tester',
        email: `${firstName.toLowerCase()}@example.test`,
        password: 'test-hash',
        profileType,
        permissionSet,
        status: 'ACTIVE',
      });
      const maker = await User.create(account('Maker', 'ADMIN', 'USER_ADMIN'));
      const checker = await User.create(account('Checker', 'ADMIN', 'USER_ADMIN'));
      const employee = await User.create(account('Employee', 'EMPLOYEE', null));
      const service = new UserChangeRequestService(new UserChangeRequestRepository(User, UserChangeRequest, AuditLog), db);

      const first = await service.submit({
        userId: employee.id,
        makerId: maker.id,
        changes: { profileType: 'ADMIN', permissionSet: 'AUDIT' },
      });
      assert.equal((await User.findByPk(employee.id)).profileType, 'EMPLOYEE');
      await assert.rejects(service.approve({ requestId: first.id, checkerId: maker.id }), { code: 403 });
      await service.approve({ requestId: first.id, checkerId: checker.id });
      const elevated = await User.findByPk(employee.id);
      assert.equal(elevated.permissionSet, 'AUDIT');
      assert.equal(elevated.accessVersion, 1);

      const second = await service.submit({ userId: employee.id, makerId: maker.id, changes: { status: 'INACTIVE' } });
      await service.reject({ requestId: second.id, checkerId: checker.id, comment: 'Please revise' });
      assert.equal((await User.findByPk(employee.id)).status, 'ACTIVE');

      const stale = await service.submit({ userId: employee.id, makerId: maker.id, changes: { status: 'INACTIVE' } });
      await User.update({ firstName: 'Updated' }, { where: { id: employee.id } });
      await assert.rejects(service.approve({ requestId: stale.id, checkerId: checker.id }), { code: 409 });
      await service.reject({ requestId: stale.id, checkerId: checker.id, comment: 'Please revise' });

      const concurrent = await Promise.allSettled([
        service.submit({ userId: employee.id, makerId: maker.id, changes: { status: 'INACTIVE' } }),
        service.submit({ userId: employee.id, makerId: checker.id, changes: { status: 'INACTIVE' } }),
      ]);
      assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(concurrent.filter((result) => result.status === 'rejected' && result.reason.code === 409).length, 1);
      assert.equal(await UserChangeRequest.count({ where: { userId: employee.id, requestStatus: 'PENDING_APPROVAL' } }), 1);
      assert.equal(await AuditLog.count(), 7);

      const pending = await UserChangeRequest.findOne({ where: { userId: employee.id, requestStatus: 'PENDING_APPROVAL' } });
      const reviewerId = pending.requestedBy === maker.id ? checker.id : maker.id;
      const originalCreate = AuditLog.create;
      AuditLog.create = async () => {
        throw new Error('Simulated audit failure');
      };
      try {
        await assert.rejects(service.approve({ requestId: pending.id, checkerId: reviewerId }), /Simulated audit failure/);
      } finally {
        AuditLog.create = originalCreate;
      }
      assert.equal((await User.findByPk(employee.id)).status, 'ACTIVE');
      assert.equal((await UserChangeRequest.findByPk(pending.id)).requestStatus, 'PENDING_APPROVAL');
      await service.reject({ requestId: pending.id, checkerId: reviewerId, comment: 'Please revise' });

      const lastAdminRequest = await service.submit({
        userId: maker.id,
        makerId: checker.id,
        changes: { profileType: 'EMPLOYEE', permissionSet: null },
      });
      await checker.update({ status: 'INACTIVE' });
      await assert.rejects(service.approve({ requestId: lastAdminRequest.id, checkerId: maker.id }), { code: 409 });
      assert.equal((await User.findByPk(maker.id)).permissionSet, 'USER_ADMIN');
      await checker.update({ status: 'ACTIVE' });
      await service.reject({ requestId: lastAdminRequest.id, checkerId: maker.id, comment: 'Please revise' });

      // Exercise the mounted HTTP routes without initializing the application's SMTP connection.
      const emailPath = require.resolve('../../src/utils/email.service.ts');
      require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService: {} } };
      const { PasswordSetupToken } = require('../../src/features/authentication/password-setup-token.model');
      await PasswordSetupToken.sync();
      const { RefreshToken } = require('../../src/features/authentication/refresh-token.model');
      await RefreshToken.sync();
      const { MailUtil } = require('../../src/utils/mail.util');
      let setupMail;
      MailUtil.sendMail = async (mail) => {
        setupMail = mail;
        return true;
      };
      const { app } = require('../../src/app');
      const { TokenUtil } = require('../../src/features/authentication/token.util');
      const { AuthUtil, TOKEN_FINGERPRINT_COOKIE_NAME } = require('../../src/features/authentication/auth.utils');
      const server = app.listen(0, '127.0.0.1');
      await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const credentials = (user) => {
          const fingerprint = `fingerprint-${user.id}`;
          return {
            Authorization: `Bearer ${TokenUtil.generateToken({ sub: String(user.id), ctx: AuthUtil.hashUserContext(fingerprint), ver: user.accessVersion })}`,
            Cookie: `${TOKEN_FINGERPRINT_COOKIE_NAME}=${fingerprint}`,
            'Content-Type': 'application/json',
            Connection: 'close',
          };
        };
        const makerHeaders = credentials(await User.findByPk(maker.id));
        const checkerHeaders = credentials(await User.findByPk(checker.id));
        const oldEmployeeHeaders = credentials(await User.findByPk(employee.id));
        const send = (path, options) => fetch(`${base}${path}`, options);
        const create = async (status) => {
          const response = await send(`/api/v1/users/${employee.id}`, {
            method: 'PUT',
            headers: makerHeaders,
            body: JSON.stringify({ status }),
          });
          assert.equal(response.status, 201);
          return (await response.json()).data.id;
        };
        const review = async (id, headers) =>
          send(`/api/v1/users/change-requests/${id}/approval`, {
            method: 'POST',
            headers,
            body: JSON.stringify({}),
          });
        const disableId = await create('INACTIVE');
        const makerCounts = await (await send('/api/v1/pending-authorization/counts', { headers: makerHeaders })).json();
        const checkerCounts = await (await send('/api/v1/pending-authorization/counts', { headers: checkerHeaders })).json();
        assert.equal(makerCounts.data.breakdown['users'], 0);
        assert.equal(checkerCounts.data.breakdown['users'], 1);
        const checkerQueue = await send('/api/v1/pending-authorization/users?page=1&rows=10', {
          headers: checkerHeaders,
        });
        assert.equal(checkerQueue.status, 200);
        assert.deepEqual(
          (await checkerQueue.json()).data.map((item) => item.id),
          [disableId],
        );
        const makerQueue = await send('/api/v1/pending-authorization/users?page=1&rows=10', { headers: makerHeaders });
        assert.deepEqual((await makerQueue.json()).data, []);
        assert.equal((await send('/api/v1/pending-authorization/users', { headers: oldEmployeeHeaders })).status, 403);
        assert.equal((await review(disableId, makerHeaders)).status, 403);
        assert.equal((await review(disableId, checkerHeaders)).status, 200);
        assert.equal((await send('/api/auth/me', { headers: oldEmployeeHeaders })).status, 401);
        const enableId = await create('ACTIVE');
        assert.equal((await review(enableId, checkerHeaders)).status, 200);
        assert.equal((await send('/api/auth/me', { headers: oldEmployeeHeaders })).status, 401);
        assert.equal((await send('/api/v1/users/change-requests', { headers: makerHeaders })).status, 200);
        assert.equal((await send('/api/v1/users', { method: 'POST', headers: makerHeaders, body: '{}' })).status, 404);
        const creation = {
          firstName: 'External',
          lastName: 'Auditor',
          email: 'external@example.test',
          profileType: 'ADMIN',
          permissionSet: 'AUDIT',
        };
        const postCreation = (headers) =>
          send('/api/v1/users/change-requests', { method: 'POST', headers, body: JSON.stringify(creation) });
        assert.equal((await postCreation(credentials(await User.findByPk(employee.id)))).status, 403);
        const creationResponse = await postCreation(makerHeaders);
        assert.equal(creationResponse.status, 201, await creationResponse.clone().text());
        const creationId = (await creationResponse.json()).data.id;
        assert.equal(await User.findOne({ where: { email: creation.email } }), null);
        assert.equal((await postCreation(checkerHeaders)).status, 409);
        assert.equal((await review(creationId, makerHeaders)).status, 403);
        const queue = await send('/api/v1/pending-authorization/users?page=1&rows=10', { headers: checkerHeaders });
        assert((await queue.json()).data.some((request) => request.id === creationId && request.actionType === 'CREATE'));
        assert.equal((await review(creationId, checkerHeaders)).status, 200);
        const newUser = await User.findOne({ where: { email: creation.email } });
        assert.equal(newUser.employeeId, null);
        assert.equal(newUser.permissionSet, 'AUDIT');
        assert.equal(newUser.password, null);
        assert.equal(setupMail.to, creation.email);
        const setupToken = setupMail.body.match(/token=([a-f0-9]{64})/)[1];
        const setupResponse = await send('/api/auth/password-setup/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: setupToken, password: 'ValidPassword123!' }),
        });
        assert.equal(setupResponse.status, 200, await setupResponse.text());
        const signIn = await send('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: creation.email, password: 'ValidPassword123!' }),
        });
        assert.equal(signIn.status, 200, await signIn.text());
        const reused = await send('/api/auth/password-setup/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: setupToken, password: 'ValidPassword123!' }),
        });
        assert.equal(reused.status, 400);
        await db.query('UPDATE password_setup_tokens SET updated_at = DATE_SUB(NOW(), INTERVAL 2 MINUTE) WHERE user_id = ?', {
          replacements: [newUser.id],
        });
        setupMail = null;
        const resend = await send('/api/auth/password-setup/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: creation.email }),
        });
        assert.equal(resend.status, 200);
        assert.equal(setupMail.to, creation.email);
        const concurrentEmail = 'concurrent@example.test';
        const submitConcurrent = (headers) =>
          send('/api/v1/users/change-requests', {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...creation, email: concurrentEmail }),
          });
        const concurrentCreation = await Promise.all([submitConcurrent(makerHeaders), submitConcurrent(checkerHeaders)]);
        assert.deepEqual(concurrentCreation.map((response) => response.status).sort(), [201, 409]);
        const rejectedEmail = 'declined@example.test';
        const rejected = await send('/api/v1/users/change-requests', {
          method: 'POST',
          headers: makerHeaders,
          body: JSON.stringify({ ...creation, email: rejectedEmail }),
        });
        const rejectedId = (await rejected.json()).data.id;
        const emptyRejection = await send(`/api/v1/users/change-requests/${rejectedId}/rejection`, {
          method: 'POST',
          headers: checkerHeaders,
          body: JSON.stringify({ comment: '  ' }),
        });
        assert.equal(emptyRejection.status, 400);
        assert.equal(
          (
            await send(`/api/v1/users/change-requests/${rejectedId}/rejection`, {
              method: 'POST',
              headers: checkerHeaders,
              body: JSON.stringify({ comment: 'Please revise' }),
            })
          ).status,
          200,
        );
        assert.equal(await User.findOne({ where: { email: rejectedEmail } }), null);
        assert.equal(
          (
            await send('/api/v1/users/change-requests', {
              method: 'POST',
              headers: makerHeaders,
              body: JSON.stringify({ ...creation, email: rejectedEmail }),
            })
          ).status,
          201,
        );
      } finally {
        await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      }
    } finally {
      await db.close();
      const loggerPath = require.resolve('../../src/utils/logger.ts');
      require.cache[loggerPath]?.exports.logger.close();
    }
  },
);
