import test from 'node:test';
import express, { ErrorRequestHandler } from 'express';
import cookieParser from 'cookie-parser';
import { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Company } from '../../company/company.model';
import { Department } from '../../department/department.model';
import { JobRole } from '../../job-role/job-role.model';
import { User } from '../../users/user.model';
import { JobRolePermissions } from '../../permissions/permission.model';
import assert from 'node:assert/strict';
import { Sequelize, QueryTypes } from 'sequelize';
import { readFile } from 'node:fs/promises';
import { db } from '../../../db';
import { DisciplinaryService } from '../disciplinary.service';
import { DisciplinaryEvidenceService } from '../disciplinary.evidence';
import { NotificationService } from '../../notifications/notification.service';

// Opt in with a new, empty loopback test schema. This test never drops a database.
test('fictional MySQL disciplinary workflow', { skip: process.env.DISCIPLINARY_MYSQL_TEST !== '1' }, async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(db.config.host, '127.0.0.1');
  assert.match(db.getDatabaseName(), /^orbit_disc_test_[a-z0-9]+$/);
  assert.deepEqual(await db.getQueryInterface().showAllTables(), []);
  for (const model of [Company, Department, JobRole, User, JobRolePermissions]) await model.sync();
  for (const id of [1, 2, 3]) {
    await Company.create({ name: 'Fictional Company ' + id });
    await Department.create({ name: 'Fixture Dept ' + id, companyId: id });
    await JobRole.create({ title: 'Fixture Role ' + id, departmentId: id });
    await User.create({
      firstName: 'Fixture',
      lastName: 'Reviewer ' + id,
      email: `fixture${id}@example.invalid`,
      jobRoleId: id,
      departmentId: id === 3 ? 2 : 1,
      password: randomUUID(),
      role: 'user',
      status: 'ACTIVE',
    });
  }
  await db.query(
    'CREATE TABLE employees (id INT PRIMARY KEY,company_id INT, department_id INT,staff_id VARCHAR(20),first_name VARCHAR(20),last_name VARCHAR(20), email VARCHAR(150),job_role_id INT,created_at DATETIME,supervisor_id INT)',
  );
  for (const [id, company] of [
    [1, 1],
    [2, 1],
    [3, 2],
  ])
    await db.query("INSERT INTO employees VALUES (:id,:company,1,'FX','Fictional','Worker',:email,1,NOW(),NULL)", {
      replacements: { id, company, email: `fixture${id}@example.invalid` },
    });
  await db.query(
    'CREATE TABLE audit_logs (id VARCHAR(40) PRIMARY KEY,user_id INT,entity VARCHAR(100),entity_id VARCHAR(200),action VARCHAR(20),description TEXT,created_at DATETIME)',
  );
  for (const migration of [
    '20261201100000-create-disciplinary-workflow',
    '20261201110000-add-disciplinary-evidence-security',
    '20261201130000-create-disciplinary-employee-outcomes',
    '20261201160000-index-disciplinary-outcome-by-decision',
  ]) {
    await (await import(`../../../../migrations/${migration}.cjs`)).up(db.getQueryInterface(), Sequelize);
  }
  t.mock.method(NotificationService, 'notifyAfterCommit', () => {});
  const officer = { id: 1, email: 'fixture1@example.invalid', permissions: ['INITIATE_DISCIPLINARY', 'MANAGE_DISCIPLINARY'] };
  const manager = { id: 2, email: 'fixture2@example.invalid', departmentId: 1, permissions: ['APPROVE_DISCIPLINARY'] };
  const outsider = { ...manager, id: 3, email: 'fixture3@example.invalid' };
  const c = await DisciplinaryService.createCase(officer, {
    employeeId: 1,
    incidentDate: '2026-01-05',
    incidentLocation: 'Test branch',
    incidentTitle: 'Fictional discrepancy',
    incidentDescription: 'Fictional case for integration testing',
    misconductCategory: 'Test category',
    misconductSubcategory: 'Test subcategory',
    severity: 'Preliminary',
  });
  for (const [id, permissions] of [
    [1, [...officer.permissions, 'ADMINISTER_DISCIPLINARY']],
    [2, manager.permissions],
    [3, outsider.permissions],
  ] as const) {
    for (const permission of permissions) await JobRolePermissions.create({ jobRoleId: id, permission });
  }
  // Load the authenticated router only in the opt-in fixture environment.
  const { disciplinaryRoutes } = await import('../disciplinary.routes');
  const { TokenUtil } = await import('../../authentication/token.util');
  const { AuthUtil, TOKEN_FINGERPRINT_COOKIE_NAME } = await import('../../authentication/auth.utils');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json(), cookieParser());
  app.use('/v1/disciplinary', disciplinaryRoutes);
  const handler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (res.headersSent) return _next(err);
    res.status(typeof err.code === 'number' ? err.code : 500).json({ success: false, data: null, message: err.message });
  };
  app.use(handler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const fingerprint = randomUUID();
  const token = (id: number) => TokenUtil.generateToken({ sub: String(id), ctx: AuthUtil.hashUserContext(fingerprint) });
  const call = async (method: string, route: string, body?: unknown, id = 1, expected = 200) => {
    const response = await fetch(base + '/v1/disciplinary' + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + token(id),
        Cookie: TOKEN_FINGERPRINT_COOKIE_NAME + '=' + fingerprint,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = (await response.json()) as { message: string; data: any };
    assert.equal(response.status, expected, result.message);
    return result.data;
  };
  await t.test('cross-company case and review access', async () => {
    await assert.rejects(DisciplinaryService.detail(outsider, c.id), { code: 404 });
    await assert.rejects(DisciplinaryService.approval(outsider, c.id, 'APPROVED', { reportVersionId: 1 }), { code: 404 });
    assert.deepEqual((await DisciplinaryService.list(outsider, {})).data, []);
  });
  await t.test('live ClamAV evidence upload and download', { skip: !process.env.DISCIPLINARY_TEST_SCAN_CANARY }, async () => {
    assert.ok(process.env.DISCIPLINARY_CLAMDSCAN_PATH);
    const file = (content: string) =>
      ({
        buffer: Buffer.from(content),
        size: Buffer.byteLength(content),
        originalname: 'fictional.pdf',
        mimetype: 'application/pdf',
      }) as Express.Multer.File;
    const clean = file('%PDF-1.7 fictional attachment');
    const record = await DisciplinaryEvidenceService.add(officer, c.id, clean, {});
    assert.equal(record.scanStatus, 'CLEAN');
    await assert.rejects(
      DisciplinaryEvidenceService.add(officer, c.id, file('%PDF-1.7 ' + process.env.DISCIPLINARY_TEST_SCAN_CANARY), {}),
      { code: 422 },
    );
    const rows = await db.query<{ id: number }>('SELECT id FROM disciplinary_evidence_attachments', { type: QueryTypes.SELECT });
    assert.equal(rows.length, 1);
    const downloaded = await DisciplinaryEvidenceService.download(officer, rows[0].id);
    assert.deepEqual(await readFile(downloaded.absolute), clean.buffer);
    await assert.rejects(DisciplinaryEvidenceService.download({ ...outsider, permissions: ['VIEW_DISCIPLINARY'] }, rows[0].id), {
      code: 404,
    });
  });
  await t.test('authenticated hearings, findings, configuration and decisions', async () => {
    await call('POST', '/' + c.id + '/submit', {});
    await call('POST', '/' + c.id + '/transition', { status: 'UNDER_REVIEW' });
    await call('POST', '/' + c.id + '/transition', { status: 'UNDER_INVESTIGATION' });
    const hearing = await call(
      'POST',
      '/' + c.id + '/hearings',
      {
        date: '2026-01-20',
        time: '10:45',
        purpose: 'Test hearing',
        venue: 'Test room',
        members: [
          { employeeId: 1, role: 'Chairperson' },
          { employeeId: 2, role: 'Secretary' },
        ],
      },
      1,
      201,
    );
    const hearingPath = '/' + c.id + '/hearings/' + hearing.hearingId;
    await call('PATCH', hearingPath, {
      status: 'RESCHEDULED',
      date: '2026-01-21',
      time: '12:00',
      reason: 'Fictional scheduling change',
    });
    await call('PATCH', hearingPath, { status: 'IN_PROGRESS' });
    await call('PATCH', hearingPath, {
      status: 'COMPLETED',
      date: '2026-01-21',
      attendance: 'All present',
      minutes: 'Test minutes',
    });
    const allegation = (await call('GET', '/' + c.id)).allegations[0];
    await call(
      'POST',
      '/' + c.id + '/investigations',
      {
        start: '2026-01-06',
        completion: '2026-01-21',
        scope: 'Test scope',
        methodology: 'Review',
        summary: 'Test summary',
        findings: [
          {
            allegationId: allegation.id,
            outcome: 'SUBSTANTIATED',
            finding: 'Fictional finding',
            justification: 'Fixture justification',
          },
        ],
      },
      1,
      201,
    );
    const rule = {
      group: 'DC Decisions',
      key: 'WARNING',
      active: true,
      order: 1,
      value: {
        name: 'Written Warning',
        requiresImplementation: true,
        isFinalOutcome: true,
        descriptions: ['Fictional description'],
      },
    };
    await call('PUT', '/configuration', rule, 2, 403);
    await call('PUT', '/configuration', rule);
    const decision = { code: 'WARNING', allegationId: allegation.id, description: 'Fictional description' };
    await call(
      'PUT',
      '/' + c.id + '/decisions',
      { recordVersion: 0, decisions: [{ ...decision, description: 'Unknown' }] },
      1,
      422,
    );
    const draft = await call('PUT', '/' + c.id + '/decisions', { recordVersion: 0, decisions: [decision] });
    await call('GET', '/' + c.id + '/workspace', undefined, 3, 404);
    await call('POST', '/' + c.id + '/report/submit', { recordVersion: draft.recordVersion });
  });
  const [v] = await db.query<{ id: number }>('SELECT id FROM disciplinary_dc_report_versions', { type: QueryTypes.SELECT });
  await t.test('stale version and two simultaneous approvals', async () => {
    await assert.rejects(DisciplinaryService.approval(manager, c.id, 'APPROVED', { reportVersionId: v.id + 1 }), { code: 409 });
    const responses = await Promise.allSettled(
      [1, 2].map(() => DisciplinaryService.approval(manager, c.id, 'APPROVED', { reportVersionId: v.id })),
    );
    assert.equal(responses.filter((r) => r.status === 'fulfilled').length, 1);
    const rejected = responses.find((r) => r.status === 'rejected');
    assert.equal(rejected?.reason.code, 409);
    for (const sql of [
      'SELECT id FROM disciplinary_approval_actions WHERE case_id=:id',
      'SELECT id FROM disciplinary_employee_outcomes WHERE case_id=:id',
    ]) {
      const rows = await db.query(sql, { type: QueryTypes.SELECT, replacements: { id: c.id } });
      assert.equal(rows.length, 1);
    }
    assert.deepEqual(await DisciplinaryService.history(outsider, 1), []);
  });
  await t.test(
    'live browser renders analytics and records implementation progress in MySQL',
    { skip: !process.env.DISCIPLINARY_CHROME },
    async () => {
      const dist = path.resolve('../orbit360-FE/dist');
      const entry = '/fixture-' + randomUUID();
      let route = '/disciplinary-action/reports';
      app.get(entry, (_req, res) => {
        res.cookie(TOKEN_FINGERPRINT_COOKIE_NAME, fingerprint, { httpOnly: true });
        const user = { ...officer, employeeData: { jobRole: { title: 'HR Officer' } }, lastFetched: new Date() };
        res.send(
          `<script>localStorage.setItem('orbit360-access-token',${JSON.stringify(token(1))});localStorage.setItem('orbit360-current-user',${JSON.stringify(JSON.stringify(user))});location.replace(${JSON.stringify(route)})</script>`,
        );
      });
      // Drive normal form controls in the compiled application. This script is served only by the ephemeral test server.
      app.get('/config.js', (_req, res) =>
        res.type('js').send(`window.RUNTIME_CONFIG={API_URL:location.origin};
        if(location.pathname.endsWith('/history')){
          let sent=false;
          const timer=setInterval(()=>{
            const form=[...document.forms].find(f=>f.textContent.includes('Target Implementation Date'));
            if(!form || sent)return;
            const input=form.querySelector('input[type=date]');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2026-01-25');
            input.dispatchEvent(new Event('input',{bubbles:true}));
            sent=true;clearInterval(timer);
            setTimeout(()=>form.requestSubmit(),50);
          },100);
        }`),
      );
      app.use(express.static(dist));
      app.get(['/disciplinary-action/reports', '/disciplinary-action/history'], (_req, res) =>
        res.sendFile(path.join(dist, 'index.html')),
      );
      const profile = await mkdtemp(path.join(os.tmpdir(), 'orbit-fixture-chrome-'));
      const browser = () =>
        promisify(execFile)(
          process.env.DISCIPLINARY_CHROME!,
          [
            '--headless',
            '--disable-background-networking',
            '--disable-extensions',
            '--no-first-run',
            '--user-data-dir=' + profile,
            '--virtual-time-budget=15000',
            '--dump-dom',
            base + entry,
          ],
          { timeout: 45000, maxBuffer: 8 * 1024 * 1024 },
        );
      const { stdout } = await browser();
      assert.ok(
        stdout.includes('Detailed case report') && stdout.includes(c.case_reference) && stdout.includes('Fictional Worker'),
        'Expected the scoped fictional case in the rendered report table.',
      );
      const [outcome] = await call('GET', '/outcomes');
      route = '/disciplinary-action/history?case=' + encodeURIComponent(c.case_reference) + '&record=' + outcome.id;
      const history = await browser();
      assert.ok(history.stdout.includes('Sanction implementation'), 'Expected the implementation panel on the history screen.');
      assert.equal((await call('GET', '/outcomes'))[0].implementation_status, 'IN_PROGRESS');
    },
  );
  await t.test('scoped analytics, implementation and closure', async () => {
    const [row] = await call('GET', '/analytics');
    assert.equal(row.reference, c.case_reference);
    assert.equal(row.sanctions, 1);
    assert.deepEqual(await call('GET', '/analytics', undefined, 3), []);
    const [outcome] = await call('GET', '/outcomes');
    await call('POST', '/' + c.id + '/close', { date: new Date().toISOString().slice(0, 10), comments: 'Fixture' }, 1, 409);
    await call('PATCH', '/' + c.id + '/outcomes/' + outcome.id + '/implementation', {
      recordVersion: outcome.record_version,
      status: 'IMPLEMENTED',
      target: '2026-01-25',
      actual: '2026-01-25',
      comment: 'Fictional implementation',
    });
    await call('POST', '/' + c.id + '/close', { date: new Date().toISOString().slice(0, 10), comments: 'Fixture closure' });
    assert.equal((await call('GET', '/outcomes'))[0].status, 'CLOSED');
  });
});
