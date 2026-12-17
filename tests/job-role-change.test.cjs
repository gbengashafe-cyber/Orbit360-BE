'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JobRoleChangeService } = require('../src/features/job-role/job-role-change.service');
const { JobRoleChangeRepository } = require('../src/features/job-role/job-role-change.repository');
const { JobRoleAssignmentService } = require('../src/features/job-role/job-role-assignment.service');

function setup() {
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const db = { transaction: (fn) => fn(tx) };
  const users = {
    findByPk: async (id) => (id <= 2 ? { id, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' } : null),
  };
  const role = {
    id: 10,
    title: 'HR',
    description: null,
    departmentId: 1,
    isActive: true,
    async update(value) {
      Object.assign(this, value);
    },
  };
  let permissions = ['MANAGE_USERS', 'LIST_EMPLOYEES'];
  let request;
  const roles = {
    findByPk: async (id) => (id === role.id ? role : null),
    findOne: async () => null,
    create: async (value) => {
      Object.assign(role, value);
      return role;
    },
  };
  const grants = {
    findAll: async () => permissions.map((permission) => ({ permission })),
    destroy: async () => {
      permissions = [];
    },
    bulkCreate: async (rows) => {
      permissions = rows.map((row) => row.permission);
    },
  };
  const catalog = {
    count: async ({ where }) =>
      where.code[Object.getOwnPropertySymbols(where.code)[0]].filter((code) =>
        ['MANAGE_USERS', 'LIST_EMPLOYEES', 'VIEW_AUDIT_LOGS'].includes(code),
      ).length,
  };
  const departments = { findByPk: async () => ({ id: 1, isActive: true }) };
  const requests = {
    count: async () => (request?.requestStatus === 'PENDING_APPROVAL' ? 1 : 0),
    findOne: async () => null,
    findByPk: async () => request,
    create: async (value) => {
      request = {
        ...value,
        id: 20,
        requestStatus: 'PENDING_APPROVAL',
        async update(update) {
          Object.assign(this, update);
        },
      };
      return request;
    },
  };
  const audits = [];
  const auditLogs = {
    create: async (entry) => {
      audits.push(entry);
    },
  };
  const repository = new JobRoleChangeRepository(roles, grants, catalog, departments, requests, users, auditLogs);
  const service = new JobRoleChangeService(repository, db);
  const snapshot = () => ({
    title: role.title,
    description: role.description,
    departmentId: 1,
    isActive: role.isActive,
    permissions: [...permissions],
  });
  return { service, role, roles, snapshot, getRequest: () => request, getPermissions: () => permissions, audits, tx };
}

test('existing reserved grants remain until another administrator approves their removal', async () => {
  const { service, snapshot, getPermissions, getRequest, audits } = setup();
  const changed = { ...snapshot(), description: 'Updated' };
  await service.update({ roleId: 10, makerId: 1, input: changed });
  assert.deepEqual(getPermissions(), ['MANAGE_USERS', 'LIST_EMPLOYEES']);
  await assert.rejects(service.update({ roleId: 10, makerId: 2, input: changed }), { code: 409 });
  await assert.rejects(service.review({ requestId: 20, checkerId: 1, decision: 'APPROVED', comment: null }), { code: 403 });
  await service.review({ requestId: 20, checkerId: 2, decision: 'APPROVED', comment: null });
  assert.deepEqual(getPermissions(), ['LIST_EMPLOYEES', 'MANAGE_USERS']);
  assert.equal(getRequest().requestStatus, 'APPROVED');
  await service.update({ roleId: 10, makerId: 1, input: { ...changed, permissions: ['LIST_EMPLOYEES'] } });
  await service.review({ requestId: 20, checkerId: 2, decision: 'APPROVED', comment: null });
  assert.deepEqual(getPermissions(), ['LIST_EMPLOYEES']);
  await assert.rejects(service.update({ roleId: 10, makerId: 1, input: changed }), { code: 400 });
  assert.equal(audits.length, 4);
});

test('new reserved grants are rejected and declined changes leave the role untouched', async () => {
  const { service, snapshot, role } = setup();
  const changed = { ...snapshot(), description: 'Updated' };
  await assert.rejects(
    service.update({ roleId: 10, makerId: 1, input: { ...changed, permissions: [...changed.permissions, 'VIEW_AUDIT_LOGS'] } }),
    { code: 400 },
  );
  await service.update({ roleId: 10, makerId: 1, input: changed });
  await assert.rejects(service.review({ requestId: 20, checkerId: 2, decision: 'REJECTED', comment: '   ' }), { code: 400 });
  await service.review({ requestId: 20, checkerId: 2, decision: 'REJECTED', comment: 'Please revise' });
  assert.equal(role.description, null);
});

test('new job roles are always submitted as active and do not accept an isActive value', async () => {
  const { service, getRequest } = setup();
  const newRole = {
    title: 'Analyst',
    description: null,
    departmentId: 1,
    permissions: ['LIST_EMPLOYEES'],
  };

  await service.create({ makerId: 1, input: newRole });
  assert.equal(getRequest().isActive, true);
  await assert.rejects(service.create({ makerId: 2, input: { ...newRole, title: 'Coordinator', isActive: true } }));
});

test('approved deactivation blocks assignments and reactivation restores them', async () => {
  const { service, snapshot, role, roles, tx } = setup();
  const assignment = new JobRoleAssignmentService(roles);
  await service.update({ roleId: 10, makerId: 1, input: { ...snapshot(), isActive: false } });
  await assignment.assertAssignable({ roleId: 10, transaction: tx });
  await service.review({ requestId: 20, checkerId: 2, decision: 'APPROVED', comment: null });
  assert.equal(role.isActive, false);
  await assert.rejects(assignment.assertAssignable({ roleId: 10, transaction: tx }), { code: 400 });
  await service.update({ roleId: 10, makerId: 1, input: { ...snapshot(), isActive: true } });
  await service.review({ requestId: 20, checkerId: 2, decision: 'APPROVED', comment: null });
  await assignment.assertAssignable({ roleId: 10, transaction: tx });
});

test('stale requests cannot overwrite changes made before approval', async () => {
  const { service, snapshot, role } = setup();
  await service.update({ roleId: 10, makerId: 1, input: { ...snapshot(), isActive: false } });
  role.title = 'Changed elsewhere';
  await assert.rejects(service.review({ requestId: 20, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
});
