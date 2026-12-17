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
  const { JobRoleChangeRepository } = require('../../src/features/job-role/job-role-change.repository');
  const { AuditLog } = require('../../src/audit-log/audit-log.model');
  const { JobRoleChangeService } = require('../../src/features/job-role/job-role-change.service');
  const migration = require('../../migrations/20261203100000-add-job-role-approval');
  const departmentMigration = require('../../migrations/20261203120000-department-approval');
  const companyMigration = require('../../migrations/20261203130000-company-approval');
  let server;
  try {
    assert.deepEqual(await db.getQueryInterface().showAllTables(), [], 'Test schema must be empty');
    await db.query('CREATE TABLE employees (id INT PRIMARY KEY, department_id INT, company_id INT)');
    await Company.sync();
    await db.getQueryInterface().removeColumn('companies', 'is_active');
    await Department.sync();
    await db.getQueryInterface().removeColumn('departments', 'is_active');
    await JobRole.sync();
    await db.getQueryInterface().removeColumn('job_roles', 'is_active');
    await User.sync();
    await companyMigration.up(db.getQueryInterface(), Sequelize);
    await departmentMigration.up(db.getQueryInterface(), Sequelize);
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
    const repository = new JobRoleChangeRepository(
      JobRole,
      JobRolePermissions,
      Permission,
      Department,
      JobRoleChangeRequest,
      User,
      AuditLog,
    );
    const service = new JobRoleChangeService(repository, db);
    const input = {
      title: 'Analyst',
      description: null,
      departmentId: department.id,
      permissions: ['LIST_EMPLOYEES'],
    };
    const created = await service.create({ makerId: maker.id, input });
    assert.equal(await JobRole.count(), 0);
    await assert.rejects(service.review({ requestId: created.id, checkerId: maker.id, decision: 'APPROVED', comment: null }), {
      code: 403,
    });
    await service.review({ requestId: created.id, checkerId: checker.id, decision: 'APPROVED', comment: null });
    const role = await JobRole.findOne({ where: { title: 'Analyst' } });
    assert.equal(await JobRolePermissions.count({ where: { jobRoleId: role.id } }), 1);
    await JobRolePermissions.create({ jobRoleId: role.id, permission: 'MANAGE_USERS' });
    const inputWithLegacy = {
      ...input,
      description: 'Updated',
      isActive: true,
      permissions: ['LIST_EMPLOYEES', 'MANAGE_USERS'],
    };
    const change = await service.update({ roleId: role.id, makerId: maker.id, input: inputWithLegacy });
    await assert.rejects(service.update({ roleId: role.id, makerId: checker.id, input: inputWithLegacy }), { code: 409 });
    await service.review({ requestId: change.id, checkerId: checker.id, decision: 'APPROVED', comment: null });
    assert.equal(await JobRolePermissions.count({ where: { jobRoleId: role.id } }), 2);
    const disable = await service.update({ roleId: role.id, makerId: maker.id, input: { ...inputWithLegacy, isActive: false } });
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
    const roleQueue = await fetch(`${base}/v1/pending-authorization/job%20roles?page=1&rows=10`, { headers: checkerSession });
    assert.equal(roleQueue.status, 200);
    assert((await roleQueue.json()).data.some((item) => item.id === requestId));
    assert.equal((await post(`/v1/job-roles/change-requests/${requestId}/approval`, {}, makerSession)).status, 403);
    const approved = await post(`/v1/job-roles/change-requests/${requestId}/approval`, {}, checkerSession);
    assert.equal(approved.status, 200, await approved.text());
    assert.equal((await role.reload()).isActive, true);
    const roleToReject = await post('/v1/job-roles/change-requests', { ...input, title: 'To Reject' }, makerSession);
    assert.equal(roleToReject.status, 201);
    const roleToRejectId = (await roleToReject.json()).data.id;
    assert.equal((await post(`/v1/job-roles/change-requests/${roleToRejectId}/rejection`, {}, checkerSession)).status, 400);
    assert.equal(
      (await post(`/v1/job-roles/change-requests/${roleToRejectId}/rejection`, { comment: '   ' }, checkerSession)).status,
      400,
    );
    assert.equal(
      (await post(`/v1/job-roles/change-requests/${roleToRejectId}/rejection`, { comment: 'Please revise' }, checkerSession))
        .status,
      200,
    );

    const newDepartment = { name: 'Operations', description: null, companyId: company.id, isActive: true };
    const newDepartmentResponse = await post('/v1/departments/change-requests', newDepartment, makerSession);
    assert.equal(newDepartmentResponse.status, 201, await newDepartmentResponse.clone().text());
    const departmentRequestId = (await newDepartmentResponse.json()).data.id;
    assert.equal(await Department.findOne({ where: { name: 'Operations' } }), null);
    assert.equal((await post(`/v1/departments/change-requests/${departmentRequestId}/approval`, {}, makerSession)).status, 403);
    const queue = await fetch(`${base}/v1/pending-authorization/departments?page=1&rows=10`, {
      headers: checkerSession,
    });
    assert.equal(queue.status, 200);
    assert((await queue.json()).data.some((item) => item.id === departmentRequestId));
    assert.equal((await post(`/v1/departments/change-requests/${departmentRequestId}/approval`, {}, checkerSession)).status, 200);
    const targetDepartment = await Department.findOne({ where: { name: 'Operations' } });
    const deactivate = {
      name: department.name,
      description: department.description ?? null,
      companyId: company.id,
      isActive: false,
    };
    assert.equal((await post(`/v1/departments/${department.id}/change-requests`, deactivate, makerSession)).status, 409);
    const transfer = await post(
      `/v1/job-roles/${role.id}/change-requests`,
      { ...inputWithLegacy, isActive: true, departmentId: targetDepartment.id },
      makerSession,
    );
    assert.equal(transfer.status, 201, await transfer.clone().text());
    const transferId = (await transfer.json()).data.id;
    assert.equal((await post(`/v1/job-roles/change-requests/${transferId}/approval`, {}, checkerSession)).status, 200);
    await db.query('INSERT INTO employees (id, department_id) VALUES (77, ?)', { replacements: [department.id] });
    assert.equal((await post(`/v1/departments/${department.id}/change-requests`, deactivate, makerSession)).status, 409);
    await db.query('UPDATE employees SET department_id = ? WHERE id = 77', { replacements: [targetDepartment.id] });
    const deactivation = await post(`/v1/departments/${department.id}/change-requests`, deactivate, makerSession);
    assert.equal(deactivation.status, 201, await deactivation.clone().text());
    const deactivationId = (await deactivation.json()).data.id;
    await db.query('UPDATE employees SET department_id = ? WHERE id = 77', { replacements: [department.id] });
    assert.equal((await post(`/v1/departments/change-requests/${deactivationId}/approval`, {}, checkerSession)).status, 409);
    await db.query('UPDATE employees SET department_id = ? WHERE id = 77', { replacements: [targetDepartment.id] });
    assert.equal((await post(`/v1/departments/change-requests/${deactivationId}/approval`, {}, checkerSession)).status, 200);
    assert.equal((await department.reload()).isActive, false);
    const nonAdmin = await User.create({
      firstName: 'Regular',
      lastName: 'User',
      email: 'regular@example.test',
      password: await bcrypt.hash(password, 8),
      profileType: 'EMPLOYEE',
      permissionSet: null,
      status: 'ACTIVE',
    });
    const nonAdminSession = await signIn(nonAdmin);
    assert.equal((await post('/v1/departments/change-requests', newDepartment, nonAdminSession)).status, 403);
    assert.equal((await fetch(`${base}/v1/departments/manage`, { headers: nonAdminSession })).status, 403);
    const reactivateDepartment = await post(
      `/v1/departments/${department.id}/change-requests`,
      { ...deactivate, isActive: true },
      makerSession,
    );
    assert.equal(reactivateDepartment.status, 201);
    const reactivateDepartmentId = (await reactivateDepartment.json()).data.id;
    assert.equal(
      (await post(`/v1/departments/change-requests/${reactivateDepartmentId}/rejection`, {}, checkerSession)).status,
      400,
    );
    assert.equal(
      (await post(`/v1/departments/change-requests/${reactivateDepartmentId}/rejection`, { comment: '  ' }, checkerSession))
        .status,
      400,
    );
    assert.equal(
      (
        await post(
          `/v1/departments/change-requests/${reactivateDepartmentId}/rejection`,
          { comment: 'Please revise' },
          checkerSession,
        )
      ).status,
      200,
    );
    assert.equal((await department.reload()).isActive, false);

    const { departmentAssignmentService } = require('../../src/features/department/department-assignment.provider');
    await assert.rejects(
      db.transaction((transaction) => departmentAssignmentService.assertAssignable({ departmentId: department.id, transaction })),
      { code: 400 },
    );
    assert.equal((await post('/v1/departments', newDepartment, makerSession)).status, 404);
    const nextCompanyDetails = { name: 'OTHER COMPANY', description: null, isActive: true };
    const nextCompanyResponse = await post('/v1/companies/change-requests', nextCompanyDetails, makerSession);
    assert.equal(nextCompanyResponse.status, 201, await nextCompanyResponse.clone().text());
    const nextCompanyRequest = (await nextCompanyResponse.json()).data.id;
    assert.equal(await Company.findOne({ where: { name: nextCompanyDetails.name } }), null);
    assert.equal((await post('/v1/companies/change-requests', nextCompanyDetails, checkerSession)).status, 409);
    assert.equal((await post(`/v1/companies/change-requests/${nextCompanyRequest}/approval`, {}, makerSession)).status, 403);
    const companyQueue = await fetch(`${base}/v1/pending-authorization/companies?page=1&rows=10`, {
      headers: checkerSession,
    });
    assert.equal(companyQueue.status, 200);
    assert((await companyQueue.json()).data.some((item) => item.id === nextCompanyRequest));
    assert.equal((await post(`/v1/companies/change-requests/${nextCompanyRequest}/approval`, {}, checkerSession)).status, 200);
    const nextCompany = await Company.findOne({ where: { name: nextCompanyDetails.name } });
    await db.query(
      'CREATE TABLE payrolls (id INT PRIMARY KEY, company_id INT NOT NULL, FOREIGN KEY (company_id) REFERENCES companies(id))',
    );
    await db.query(
      'CREATE TABLE loan_payments (id INT PRIMARY KEY, company_id INT NOT NULL, FOREIGN KEY (company_id) REFERENCES companies(id))',
    );
    await db.query('INSERT INTO payrolls VALUES (1, ?)', { replacements: [company.id] });
    await db.query('INSERT INTO loan_payments VALUES (1, ?)', { replacements: [company.id] });
    const closeCompany = { name: company.name, description: company.description ?? null, isActive: false };
    assert.equal((await post(`/v1/companies/${company.id}/change-requests`, closeCompany, makerSession)).status, 409);
    for (const moved of [department, targetDepartment]) {
      const transferDepartment = await post(
        `/v1/departments/${moved.id}/change-requests`,
        { name: moved.name, description: moved.description ?? null, companyId: nextCompany.id, isActive: moved.isActive },
        makerSession,
      );
      assert.equal(transferDepartment.status, 201, await transferDepartment.clone().text());
      const transferDepartmentId = (await transferDepartment.json()).data.id;
      assert.equal(
        (await post(`/v1/departments/change-requests/${transferDepartmentId}/approval`, {}, checkerSession)).status,
        200,
      );
    }
    await db.query('UPDATE employees SET company_id = ? WHERE id = 77', { replacements: [company.id] });
    assert.equal((await post(`/v1/companies/${company.id}/change-requests`, closeCompany, makerSession)).status, 409);
    await db.query('UPDATE employees SET company_id = ? WHERE id = 77', { replacements: [nextCompany.id] });
    const closeResponse = await post(`/v1/companies/${company.id}/change-requests`, closeCompany, makerSession);
    assert.equal(closeResponse.status, 201, await closeResponse.clone().text());
    const closeId = (await closeResponse.json()).data.id;
    await db.query('UPDATE employees SET company_id = ? WHERE id = 77', { replacements: [company.id] });
    assert.equal((await post(`/v1/companies/change-requests/${closeId}/approval`, {}, checkerSession)).status, 409);
    await db.query('UPDATE employees SET company_id = ? WHERE id = 77', { replacements: [nextCompany.id] });
    assert.equal((await post(`/v1/companies/change-requests/${closeId}/approval`, {}, checkerSession)).status, 200);
    assert.equal((await company.reload()).isActive, false);
    const [payrollHistory] = await db.query('SELECT company_id FROM payrolls WHERE id = 1');
    const [loanHistory] = await db.query('SELECT company_id FROM loan_payments WHERE id = 1');
    assert.equal(payrollHistory[0].company_id, company.id);
    assert.equal(loanHistory[0].company_id, company.id);
    const { companyAssignmentService } = require('../../src/features/company/company-assignment.provider');
    await assert.rejects(
      db.transaction((transaction) => companyAssignmentService.assertAssignable({ companyId: company.id, transaction })),
      { code: 400 },
    );
    assert.equal(
      (await post('/v1/companies/change-requests', { ...nextCompanyDetails, name: 'FORBIDDEN' }, nonAdminSession)).status,
      403,
    );
    const reopen = await post(`/v1/companies/${company.id}/change-requests`, { ...closeCompany, isActive: true }, makerSession);
    assert.equal(reopen.status, 201);
    const reopenId = (await reopen.json()).data.id;
    assert.equal((await post(`/v1/companies/change-requests/${reopenId}/rejection`, {}, checkerSession)).status, 400);
    assert.equal(
      (await post(`/v1/companies/change-requests/${reopenId}/rejection`, { comment: '  ' }, checkerSession)).status,
      400,
    );
    assert.equal(
      (await post(`/v1/companies/change-requests/${reopenId}/rejection`, { comment: 'Please revise' }, checkerSession)).status,
      200,
    );
    assert.equal((await company.reload()).isActive, false);
    const retry = await post(`/v1/companies/${company.id}/change-requests`, { ...closeCompany, isActive: true }, makerSession);
    assert.equal(retry.status, 201);
    const retryId = (await retry.json()).data.id;
    assert.equal((await post(`/v1/companies/change-requests/${retryId}/approval`, {}, checkerSession)).status, 200);
    assert.equal((await company.reload()).isActive, true);
    assert.equal((await post('/v1/companies', nextCompanyDetails, makerSession)).status, 404);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await db.close();
    require.cache[require.resolve('../../src/utils/logger.ts')]?.exports.logger.close();
  }
});
