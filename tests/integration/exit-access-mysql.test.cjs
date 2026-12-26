'use strict';
// Exit Request API access, through the real app, sign-in checks and local MySQL. It creates its own companies, job roles,
// accounts and exits, and removes them. Emails and notifications are replaced, so nobody is contacted. Run it with:
//   ORBIT_EXIT_ACCESS_MYSQL=1 node --test --test-force-exit tests/integration/exit-access-mysql.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

test(
  'exit requests are limited to their owner and in-scope HR',
  { skip: !process.env.ORBIT_EXIT_ACCESS_MYSQL, timeout: 55000 },
  async (t) => {
    require('ts-node/register/transpile-only');
    const { env } = require('../../src/config/env');
    assert.equal(env.DB_NAME, 'orbit360_dev');
    assert.ok(['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME), 'local MySQL only');
    const emailPath = require.resolve('../../src/utils/email.service.ts');
    const emailService = new Proxy({}, { get: () => async () => undefined });
    require.cache[emailPath] = { id: emailPath, filename: emailPath, loaded: true, exports: { emailService } };

    const { db } = require('../../src/db');
    db.options.logging = false;
    const { app } = require('../../src/app');
    const { NotificationService } = require('../../src/features/notifications/notification.service');
    const events = [];
    NotificationService.notify = async (type) => void events.push(type);
    const { Exit } = require('../../src/features/exit/exit.model');
    const { AuthUtil, TOKEN_FINGERPRINT_COOKIE_NAME } = require('../../src/features/authentication/auth.utils');
    const { TokenUtil } = require('../../src/features/authentication/token.util');

    const tag = randomBytes(3).toString('hex');
    const created = [];
    const insert = async (table, values) => {
      const row = { created_at: new Date(), updated_at: new Date(), ...values };
      const columns = Object.keys(row);
      const [id] = await db.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`, {
        replacements: Object.values(row),
        type: db.QueryTypes.INSERT,
      });
      created.push([table, id]);
      return id;
    };
    const employeeIds = [];
    const ownedExits = () => Exit.findAll({ where: { employeeId: employeeIds } });
    let server;
    try {
      const org = {};
      for (const key of ['A', 'B']) {
        const company = await insert('companies', { name: `EXIT FIXTURE ${key} ${tag}` });
        org[key] = {
          company,
          department: await insert('departments', { name: `EXIT FIXTURE ${key} ${tag}`, company_id: company }),
        };
      }
      const role = async (title, permissions) => {
        const id = await insert('job_roles', { title: `EXIT FIXTURE ${title} ${tag}`, department_id: org.A.department });
        for (const permission of permissions) await insert('job_role_permissions', { job_role_id: id, permission });
        return id;
      };
      const roles = {
        staff: await role('staff', []),
        officer: await role('officer', ['MANAGE_EXITS']),
        manager: await role('manager', ['APPROVE_EXITS']),
      };
      const accounts = {};
      const account = async (name, roleName, company, { supervisor = null, scope } = {}) => {
        const email = `exit.${name}.${tag}@example.invalid`;
        const person = { first_name: 'Exit', last_name: name, email };
        const employeeId = await insert('employees', {
          ...person,
          company_id: org[company].company,
          department_id: org[company].department,
          job_role_id: roles[roleName],
          staff_id: `X${tag}${employeeIds.length}`,
          phone: `0${tag}${employeeIds.length}`,
          dob: '1990-01-01',
          hire_date: '2020-01-01',
          annual_basic_salary: 1,
          nhf_applicable: 0,
          created_by: 1,
          supervisor_id: supervisor,
          status: 'ACTIVE',
        });
        employeeIds.push(employeeId);
        const userId = await insert('users', { ...person, employee_id: employeeId, profile_type: 'EMPLOYEE', status: 'ACTIVE' });
        if (scope !== undefined) {
          await insert('hr_organizational_scopes', {
            user_id: userId,
            company_id: scope,
            starts_on: '2020-01-01',
            granted_by: userId,
            active: 1,
          });
        }
        const [[{ access_version: ver }]] = await db.query('SELECT access_version FROM users WHERE id=?', {
          replacements: [userId],
        });
        const fingerprint = randomBytes(16).toString('hex');
        const token = TokenUtil.generateToken({ sub: String(userId), ctx: AuthUtil.hashUserContext(fingerprint), ver });
        accounts[name] = {
          employeeId,
          userId,
          headers: {
            Authorization: `Bearer ${token}`,
            Cookie: `${TOKEN_FINGERPRINT_COOKIE_NAME}=${fingerprint}`,
            'Content-Type': 'application/json',
          },
        };
      };
      await account('supervisor', 'staff', 'A');
      await account('owner', 'staff', 'A', { supervisor: accounts.supervisor.employeeId });
      await account('stranger', 'staff', 'A');
      await account('outsider', 'staff', 'B');
      await account('officer', 'officer', 'A', { scope: org.A.company });
      await account('unscoped', 'officer', 'A');
      await account('officerB', 'officer', 'B', { scope: org.B.company });
      await account('manager', 'manager', 'A', { scope: null });
      await account('managerB', 'manager', 'B', { scope: org.B.company });

      server = app.listen(0, '127.0.0.1');
      await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
      const call = async (who, method, path, body) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${path}`, {
          method,
          headers: accounts[who]?.headers ?? {},
          body: body && JSON.stringify(body),
        });
        return { status: response.status, body: await response.json().catch(() => null) };
      };
      const exitFor = (who, values = {}) =>
        Exit.create({
          employeeId: accounts[who].employeeId,
          resignationDate: new Date(),
          lastWorkingDate: new Date('2027-01-31'),
          noticePeriod: 30,
          ...values,
        });
      const expectStatus = async (expected, who, ...request) =>
        assert.equal(
          (await call(who, ...request)).status,
          expected,
          `${who} ${request[0]} ${request[1].replace(/[0-9a-f-]{36}/, ':id')}`,
        );
      const others = ['supervisor', 'stranger', 'outsider', 'unscoped', 'officerB', 'managerB'];

      await t.test("reading one request, or one employee's requests", async () => {
        const exit = await exitFor('owner');
        const byEmployee = `/exits/employee/${accounts.owner.employeeId}`;
        for (const path of [`/exits/${exit.id}`, byEmployee]) {
          for (const who of ['owner', 'officer', 'manager']) await expectStatus(200, who, 'GET', path);
          for (const who of others) await expectStatus(403, who, 'GET', path);
          await expectStatus(401, 'nobody', 'GET', path);
        }
        await expectStatus(400, 'owner', 'GET', `/exits/employee/${accounts.owner.employeeId}abc`);
      });

      await t.test('listing requests needs an exit permission and shows only the assigned SBU', async () => {
        const [a, b] = [await exitFor('owner'), await exitFor('outsider')];
        for (const who of ['owner', 'supervisor', 'stranger', 'unscoped']) await expectStatus(403, who, 'GET', '/exits');
        const list = async (who) => await call(who, 'GET', '/exits?page=1&rows=100');
        const ids = async (who) => (await list(who)).body.data.map((exit) => exit.id);
        const [officer, officerB, manager] = [await ids('officer'), await ids('officerB'), await ids('manager')];
        assert.ok(officer.includes(a.id) && !officer.includes(b.id));
        assert.ok(officerB.includes(b.id) && !officerB.includes(a.id));
        assert.ok(manager.includes(a.id) && manager.includes(b.id));
        assert.equal((await list('officerB')).body.pagination.total, officerB.length, 'the total must not count other SBUs');
      });

      await t.test('creating a request is for yourself, without decisions or clearances', async () => {
        const body = (who, extra) => ({
          employeeId: accounts[who].employeeId,
          resignationDate: '2026-12-25',
          lastWorkingDate: '2027-01-31',
          status: 'submitted',
          ...extra,
        });
        for (const who of ['supervisor', 'officer', 'manager']) await expectStatus(403, who, 'POST', '/exits', body('stranger'));
        for (const extra of [
          { status: 'approved' },
          { finalApprovalStatus: 'approved' },
          { hrClearance: true },
          { itClearanceStatus: 'cleared' },
          { reviewerId: 1 },
        ]) {
          await expectStatus(400, 'stranger', 'POST', '/exits', body('stranger', extra));
        }
        assert.equal(await Exit.count({ where: { employeeId: accounts.stranger.employeeId } }), 0);
        await expectStatus(201, 'stranger', 'POST', '/exits', body('stranger', { handoverDetails: 'Files' }));
        const saved = await Exit.findOne({ where: { employeeId: accounts.stranger.employeeId } });
        assert.deepEqual([saved.status, saved.finalApprovalStatus, saved.handoverDetails], ['submitted', 'pending', 'Files']);
      });

      await t.test('updating clearances is for the in-scope HR Officer', async () => {
        const exit = await exitFor('owner');
        const path = `/exits/${exit.id}`;
        for (const who of ['owner', 'manager', ...others]) await expectStatus(403, who, 'PUT', path, { hrClearance: true });
        assert.equal((await exit.reload()).hrClearance, false);
        await expectStatus(200, 'officer', 'PUT', path, {
          hrClearance: true,
          itClearanceStatus: 'cleared',
          supervisorApprovalStatus: 'approved',
        });
        assert.equal((await exit.reload()).hrClearance, true);
        for (const change of [
          { employeeId: accounts.stranger.employeeId },
          { status: 'approved' },
          { status: 'approved ' },
          { status: 4 },
          { finalApprovalStatus: 'cleared' },
        ]) {
          await expectStatus(400, 'officer', 'PUT', path, change);
        }
        await expectStatus(409, 'officer', 'PUT', path, { status: 'completed' });
        assert.deepEqual([(await exit.reload()).employeeId, exit.status], [accounts.owner.employeeId, 'submitted']);
        const rejected = await exitFor('owner', { status: 'rejected', finalApprovalStatus: 'rejected' });
        await expectStatus(409, 'officer', 'PUT', `/exits/${rejected.id}`, { status: 'submitted' });
        const own = await exitFor('officer');
        await expectStatus(403, 'officer', 'PUT', `/exits/${own.id}`, { hrClearance: true });
      });

      await t.test('deleting is for the owner, until a decision is made', async () => {
        const exit = await exitFor('owner');
        for (const who of ['officer', 'manager', ...others]) await expectStatus(403, who, 'DELETE', `/exits/${exit.id}`);
        assert.ok(await Exit.findByPk(exit.id));
        await expectStatus(200, 'owner', 'DELETE', `/exits/${exit.id}`);
        assert.equal(await Exit.findByPk(exit.id), null);
        for (const status of ['approved', 'completed', 'rejected']) {
          const decided = await exitFor('owner', {
            status,
            finalApprovalStatus: status === 'rejected' ? 'rejected' : 'approved',
          });
          await expectStatus(409, 'owner', 'DELETE', `/exits/${decided.id}`);
        }
      });

      await t.test('review, then approval, then completion', async () => {
        const exit = await exitFor('owner');
        const path = `/exits/${exit.id}`;
        const note = { comment: 'Checked' };
        await expectStatus(409, 'manager', 'POST', `${path}/approval`, note);
        for (const who of ['owner', 'manager', ...others]) {
          for (const decision of ['approval', 'rejection'])
            await expectStatus(403, who, 'POST', `${path}/review/${decision}`, note);
        }
        events.length = 0;
        await expectStatus(200, 'officer', 'POST', `${path}/review/approval`, note);
        await expectStatus(409, 'officer', 'POST', `${path}/review/approval`, note);
        for (const who of ['owner', 'officer', ...others]) {
          for (const decision of ['approval', 'rejection']) await expectStatus(403, who, 'POST', `${path}/${decision}`, note);
        }
        const queue = async (who) => (await call(who, 'GET', '/pending-authorization/exits?page=1&rows=100')).body;
        assert.ok((await queue('manager')).data.some((item) => item.id === exit.id));
        assert.ok(!(await queue('managerB')).data.some((item) => item.id === exit.id), 'the approval queue must follow the SBU');
        const { AuthorizationService } = require('../../src/pending-authorization/pending-authorization.service');
        const waiting = async (who) =>
          (await AuthorizationService.getBadgeCounts(['APPROVE_EXITS'], accounts[who].userId, accounts[who].employeeId)).breakdown
            .exits;
        assert.equal(await waiting('manager'), (await queue('manager')).pagination.total);
        assert.equal(await waiting('managerB'), 0);
        await expectStatus(200, 'manager', 'POST', `${path}/approval`, note);
        await expectStatus(409, 'officer', 'POST', `${path}/review/rejection`, note);
        await expectStatus(409, 'manager', 'POST', `${path}/rejection`, note);
        await expectStatus(409, 'officer', 'PUT', path, { status: 'under_review' });
        await expectStatus(200, 'officer', 'PUT', path, { status: 'completed' });
        assert.deepEqual(events, ['EXIT_AUTHORIZATION', 'EXIT_APPROVED', 'EXIT_COMPLETED']);
        assert.deepEqual([(await exit.reload()).status, exit.finalApprovalStatus], ['completed', 'approved']);

        const refused = await exitFor('owner');
        await expectStatus(200, 'officer', 'POST', `/exits/${refused.id}/review/rejection`, note);
        await expectStatus(409, 'manager', 'POST', `/exits/${refused.id}/approval`, note);
      });

      await t.test('nobody reviews or approves their own request', async () => {
        const mine = await exitFor('officer');
        await expectStatus(403, 'officer', 'POST', `/exits/${mine.id}/review/approval`, { comment: null });
        const cleared = await exitFor('manager', { finalApprovalStatus: 'cleared' });
        await expectStatus(403, 'manager', 'POST', `/exits/${cleared.id}/approval`, { comment: null });
      });
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (employeeIds.length) await Exit.destroy({ where: { employeeId: employeeIds } });
      const left = employeeIds.length ? (await ownedExits()).length : 0;
      const failures = [];
      for (const [table, id] of created.reverse()) {
        await db
          .query(`DELETE FROM ${table} WHERE id=?`, { replacements: [id] })
          .catch((error) => failures.push(`${table} ${id}: ${error.message}`));
      }
      await db.close();
      assert.deepEqual([left, failures], [0, []], 'fixtures must be removed');
    }
  },
);
