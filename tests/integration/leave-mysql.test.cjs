'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Sequelize } = require('sequelize');

const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test('leave routes enforce access and restricted projections against MySQL', { skip: !socket, timeout: 30000 }, async () => {
  assert.match(database, /^orbit_userflow_test(?:_[a-z0-9]+)?$/, 'Only a designated test schema may be used');
  const documentDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'orbit-leave-http-test-'));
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
    NODE_CONFIG: JSON.stringify({ leaveDocuments: { storagePath: documentDirectory } }),
  });
  const db = new Sequelize(database, 'root', '', {
    dialect: 'mysql',
    dialectOptions: { socketPath: socket },
    logging: false,
    define: { underscored: true },
  });
  const dbPath = require.resolve('../../src/db/index.ts');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
  const actors = {
    employee: { employeeRecord: { id: 2 }, permissions: [] },
    supervisor: { employeeRecord: { id: 1 }, permissions: [] },
    unrelated: { employeeRecord: { id: 3 }, permissions: [] },
    hr: { employeeRecord: { id: 3 }, permissions: ['MANAGE_EMPLOYEES'] },
    audit: { id: 4, employeeRecord: { id: 4 }, permissions: ['AUDIT_LIST_LEAVES'] },
    recruiter: { id: 5, permissions: ['APPROVE_JOB_POSTINGS', 'MANAGE_JOB_POSTINGS'] },
  };
  // Authenticate test identities at the boundary; all route authorization remains active.
  const authPath = require.resolve('../../src/features/authentication/auth.middleware.ts');
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: {
      validateAuthToken: (req, res, next) => {
        req.user = actors[req.get('x-test-user')];
        if (!req.user) return res.sendStatus(401);
        next();
      },
    },
  };
  const { Leave } = require('../../src/features/leave/leave.model');
  const { JobPosting } = require('../../src/features/recruitment/job-posting.model');
  const { recruitmentRoutes } = require('../../src/features/recruitment/recruitment.routes');
  const { LeaveBalance } = require('../../src/features/leave/leave-balance.model');
  const { leaveRoutes } = require('../../src/features/leave/leave.routes');
  const { leaveDocumentService } = require('../../src/features/leave/leave-document.provider');
  const { AuthorizationRepository } = require('../../src/pending-authorization/pending-authorization.repository');
  const migration = require('../../migrations/20261201170000-add-audit-leave-permission');
  const reviewNotesMigration = require('../../migrations/20261203140000-add-authorization-review-notes');
  let server;
  try {
    assert.equal((await db.getQueryInterface().showAllTables()).length, 0, 'Test schema must be empty');
    await db.query(
      'CREATE TABLE employees (id INT PRIMARY KEY, first_name VARCHAR(80), last_name VARCHAR(80), supervisor_id INT NULL, annual_basic_salary INT, account_number VARCHAR(100), status VARCHAR(20), updated_at DATETIME NULL)',
    );
    await db.query(
      "INSERT INTO employees (id, first_name, last_name, supervisor_id, annual_basic_salary, account_number, status) VALUES (1,'Sam','Supervisor',NULL,100,'secret','ACTIVE'),(2,'Emma','Employee',1,200,'secret','ACTIVE'),(3,'Ola','Other',NULL,300,'secret','ACTIVE'),(4,'Ayo','Audit',NULL,400,'secret','ACTIVE')",
    );
    await db.query(
      'CREATE TABLE permissions (code VARCHAR(100) PRIMARY KEY, description VARCHAR(255), created_at DATETIME, updated_at DATETIME)',
    );
    await db.query('CREATE TABLE job_role_permissions (permission VARCHAR(100))');
    await migration.up(db.getQueryInterface());
    await migration.up(db.getQueryInterface());
    const [permissions] = await db.query("SELECT code FROM permissions WHERE code = 'AUDIT_LIST_LEAVES'");
    assert.equal(permissions.length, 1);
    await Leave.sync();
    await db.getQueryInterface().removeColumn('leaves', 'reviewer_comment');
    await db.query('CREATE TABLE users (id INT PRIMARY KEY)');
    await db.query('INSERT INTO users VALUES (5)');
    await JobPosting.sync();
    await db.getQueryInterface().removeColumn('job_postings', 'reviewer_comment');
    await reviewNotesMigration.up(db.getQueryInterface(), Sequelize);
    await LeaveBalance.sync();
    const makeLeave = (employeeId, status = 'PENDING_APPROVAL') => ({
      employeeId,
      startDate: new Date('2026-12-07'),
      endDate: new Date('2026-12-08'),
      type: 'annual',
      status,
      reason: 'visible description',
      handover_notes: 'private note',
      emergency_contact: 'private contact',
      supporting_documents: '[{"name":"private attachment"}]',
    });
    const own = await Leave.create(makeLeave(2));
    const uploaded = await leaveDocumentService.store([
      {
        fieldname: 'supporting_documents',
        originalname: 'private.txt',
        size: 7,
        mimetype: 'text/plain',
        buffer: Buffer.from('private'),
      },
    ]);
    await own.update({ supporting_documents: JSON.stringify(uploaded.supporting) });
    const other = await Leave.create(makeLeave(3));
    const approved = await Leave.create(makeLeave(2, 'approved'));
    await LeaveBalance.create({ employeeId: 2, leaveType: 'annual', totalDays: 20, usedDays: 3, remainingDays: 17, year: 2026 });

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.pagination = { page: Number(req.query.page) || 1, rows: Number(req.query.rows) || 25 };
      next();
    });
    app.use('/leaves', leaveRoutes);
    app.use('/recruitment', recruitmentRoutes);
    app.use((error, _req, res, _next) => res.status(error.code || 500).json({ message: error.message }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const base = `http://127.0.0.1:${server.address().port}/leaves`;
    const request = (actor, path = '', options = {}) =>
      fetch(`${base}${path}`, {
        ...options,
        headers: { 'x-test-user': actor, Connection: 'close', ...options.headers },
      });
    const read = async (actor, path, status = 200) => {
      const response = await request(actor, path);
      assert.equal(response.status, status, `${actor} ${path}`);
      return response.json();
    };
    const list = await read('supervisor', '');
    assert.deepEqual(
      list.data.map((item) => item.id),
      [own.id, approved.id],
    );
    assert.deepEqual(Object.keys(list.data[0].employee).sort(), ['firstName', 'id', 'lastName', 'supervisorId']);
    const hrList = await read('hr', '');
    assert.equal(hrList.data.length, 3);
    assert.deepEqual(Object.keys(hrList.data[0].employee).sort(), ['firstName', 'id', 'lastName', 'supervisorId']);
    const ownList = await read('employee', '/employee/2');
    assert.equal(ownList.data[0].handover_notes, 'private note');
    assert.match(ownList.data[0].supporting_documents, /private.txt/);
    await read('supervisor', '/employee/2');
    await read('unrelated', '/employee/2', 403);
    await read('audit', `/` + own.id, 404);
    const balance = await read('supervisor', '/balance/2?year=2026');
    assert.equal(balance.data[0].remainingDays, 17);
    await read('unrelated', '/balance/2?year=2026', 403);
    await read('employee', '/audit', 403);
    const auditPage = await read('audit', '/audit?page=1&rows=1');
    assert.equal(auditPage.pagination.total, 3);
    assert.equal(auditPage.pagination.pages, 3);
    assert.deepEqual(Object.keys(auditPage.data[0]).sort(), [
      'createdAt',
      'employee',
      'employeeId',
      'endDate',
      'id',
      'reason',
      'startDate',
      'status',
      'updatedAt',
    ]);
    assert.deepEqual(Object.keys(auditPage.data[0].employee).sort(), ['firstName', 'lastName']);
    assert.equal(auditPage.data[0].reason, 'visible description');
    const documentPath = `/${own.id}/documents/${uploaded.supporting[0].id}`;
    for (const actor of ['employee', 'supervisor', 'hr']) {
      const response = await request(actor, documentPath);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), 'private');
    }
    assert.equal((await request('unrelated', documentPath)).status, 403);
    assert.equal((await request('audit', documentPath)).status, 403);
    assert.equal((await request('employee', `/${other.id}/documents/${uploaded.supporting[0].id}`)).status, 403);
    const pending = await AuthorizationRepository.getPendingByModule({
      moduleName: 'LEAVES',
      page: 1,
      rows: 10,
      userId: 1,
      userEmployeeId: 1,
      canManageEmployees: false,
    });
    assert.deepEqual(
      pending.rows.map((item) => item.id),
      [own.id],
    );
    assert.deepEqual(Object.keys(pending.rows[0].employee.toJSON()).sort(), ['firstName', 'id', 'lastName']);
    const hrPending = await AuthorizationRepository.getPendingByModule({
      moduleName: 'LEAVES',
      page: 1,
      rows: 10,
      userId: 3,
      userEmployeeId: 3,
      canManageEmployees: true,
    });
    assert.deepEqual(
      hrPending.rows.map((item) => item.id),
      [own.id],
    );
    assert.deepEqual(Object.keys(hrPending.rows[0].employee.toJSON()).sort(), ['firstName', 'id', 'lastName']);
    assert.equal((await request('supervisor', `/${own.id}`, { method: 'DELETE' })).status, 403);
    assert.equal((await request('employee', `/${approved.id}`, { method: 'DELETE' })).status, 400);
    assert.equal((await request('employee', `/${own.id}`, { method: 'DELETE' })).status, 200);
    await assert.rejects(fs.access(path.join(documentDirectory, uploaded.supporting[0].id)));
    assert.equal((await request('hr', `/${other.id}`, { method: 'DELETE' })).status, 200);
    assert.equal(await Leave.count(), 1);
    const toReject = await Leave.create(makeLeave(2));
    const decide = (actor, id, decision, comment) =>
      request(actor, `/${id}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment }),
      });
    assert.equal((await decide('supervisor', toReject.id, 'rejection', '  ')).status, 400);
    assert.equal((await decide('unrelated', toReject.id, 'rejection', 'Not approved')).status, 403);
    assert.equal((await decide('supervisor', toReject.id, 'rejection', '  Not approved  ')).status, 200);
    const rejected = await Leave.findByPk(toReject.id);
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.reviewerComment, 'Not approved');
    assert.equal(rejected.rejection_reason, 'Not approved');
    assert.equal((await read('supervisor', `/${toReject.id}`)).data.reviewerComment, 'Not approved');
    const restrictedAudit = await read('audit', '/audit');
    assert(restrictedAudit.data.every((item) => !Object.hasOwn(item, 'reviewerComment')));
    const toApprove = await Leave.create(makeLeave(2));
    assert.equal((await decide('supervisor', toApprove.id, 'approval', 'Proceed')).status, 200);
    assert.equal((await Leave.findByPk(toApprove.id)).reviewerComment, 'Proceed');
    const posting = await JobPosting.create({
      title: 'Analyst',
      description: 'Description',
      department: 'Operations',
      location: 'Lagos',
      employment_type: 'full_time',
      created_by: 5,
      status: 'pending_approval',
    });
    const postingUrl = `http://127.0.0.1:${server.address().port}/recruitment/postings/${posting.id}/rejection`;
    const rejectPosting = (actor, comment) =>
      fetch(postingUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': actor },
        body: JSON.stringify({ comment }),
      });
    assert.equal((await rejectPosting('recruiter', '  ')).status, 400);
    assert.equal((await rejectPosting('audit', 'Please revise')).status, 403);
    assert.equal((await rejectPosting('recruiter', '  Please revise  ')).status, 200);
    assert.equal((await posting.reload()).reviewerComment, 'Please revise');
    const postingRead = (actor) =>
      fetch(`http://127.0.0.1:${server.address().port}/recruitment/postings/${posting.id}`, {
        headers: { 'x-test-user': actor },
      });
    assert.equal(Object.hasOwn((await (await postingRead('audit')).json()).data, 'reviewerComment'), false);
    assert.equal((await (await postingRead('recruiter')).json()).data.reviewerComment, 'Please revise');
    const postingUpdate = await fetch(`http://127.0.0.1:${server.address().port}/recruitment/postings/${posting.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'recruiter' },
      body: JSON.stringify({ reviewerComment: 'Tampered' }),
    });
    assert.equal(postingUpdate.status, 200);
    assert.equal((await posting.reload()).reviewerComment, 'Please revise');
    const approvedPosting = await JobPosting.create({
      title: 'Engineer',
      description: 'Description',
      department: 'Operations',
      location: 'Lagos',
      employment_type: 'full_time',
      created_by: 5,
      status: 'pending_approval',
    });
    const postingApproval = await fetch(
      `http://127.0.0.1:${server.address().port}/recruitment/postings/${approvedPosting.id}/approval`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'recruiter' },
        body: JSON.stringify({ comment: 'Approved note' }),
      },
    );
    assert.equal(postingApproval.status, 200);
    assert.equal((await approvedPosting.reload()).reviewerComment, 'Approved note');
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await db.close();
    await fs.rm(documentDirectory, { recursive: true, force: true });
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
