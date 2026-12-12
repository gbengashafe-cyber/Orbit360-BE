'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { UserChangeRequestService } = require('../src/features/users/user-change-request.service');
const { UserChangeRequestRepository } = require('../src/features/users/user-change-request.repository');
const { UserUtil } = require('../src/features/users/user.util');

const target = {
  id: 1, firstName: 'Ada', lastName: 'Bello', email: 'ada@example.com', profileImage: null,
  employeeId: 8, profileType: 'EMPLOYEE', permissionSet: null, status: 'ACTIVE',
};
const checker = { id: 2, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' };

function setup({ user = target, reviewer = checker, requestChanges = {}, admins = [checker] } = {}) {
  const transaction = {};
  const request = {
    ...user, ...requestChanges, id: 9, userId: 1, requestedBy: requestChanges.requestedBy ?? 3,
    requestStatus: requestChanges.requestStatus ?? 'PENDING_APPROVAL',
    originalStateHash: requestChanges.originalStateHash === undefined ? UserUtil.hashUserState(user) : requestChanges.originalStateHash,
  };
  let applied;
  let audit;
  const repository = {
    getRequestUserId: async (id, tx) => { assert.equal(id, 9); assert.equal(tx, transaction); return 1; },
    lockActiveUserAdmins: async (tx) => { assert.equal(tx, transaction); return admins; },
    lockUser: async (id, tx) => { assert.equal(tx, transaction); return id === 1 ? user : reviewer; },
    lockRequest: async (id, tx) => { assert.equal(id, 9); assert.equal(tx, transaction); return request; },
    approve: async (input) => { applied = input; },
    recordAudit: async (input) => { audit = input; },
  };
  return {
    service: new UserChangeRequestService(repository, { transaction: (callback) => callback(transaction) }),
    getApplied: () => applied,
    getAudit: () => audit,
    request,
    transaction,
  };
}

test('approval applies the request within the same transaction after validation', async () => {
  const { service, getApplied, getAudit, request, transaction } = setup({ requestChanges: { permissionSet: 'AUDIT', profileType: 'ADMIN' } });
  assert.deepEqual(await service.approve({ requestId: 9, checkerId: 2 }), { id: 9 });
  assert.deepEqual(getApplied(), { request, user: target, checkerId: 2, comment: null, transaction });
  assert.deepEqual(getAudit(), { actorId: 2, userId: 1, requestId: 9, action: 'UPDATE', description: 'Approved', transaction });
});

test('approval rejects self-review, inactive checkers and stale snapshots', async () => {
  for (const [input, code] of [
    [{ requestChanges: { requestedBy: 2 } }, 403],
    [{ reviewer: { ...checker, status: 'INACTIVE' } }, 403],
    [{ requestChanges: { originalStateHash: 'stale' } }, 409],
    [{ requestChanges: { requestStatus: 'REJECTED' } }, 409],
  ]) {
    const { service, getApplied } = setup(input);
    await assert.rejects(service.approve({ requestId: 9, checkerId: 2 }), { code });
    assert.equal(getApplied(), undefined);
  }
});

test('approval cannot remove the last active user administrator', async () => {
  const adminTarget = { ...target, profileType: 'ADMIN', permissionSet: 'USER_ADMIN' };
  let applied = false;
  const repository = {
    getRequestUserId: async () => 1,
    lockActiveUserAdmins: async () => [adminTarget],
    lockUser: async () => adminTarget,
    lockRequest: async () => ({
      userId: 1, requestedBy: 3, requestStatus: 'PENDING_APPROVAL',
      originalStateHash: UserUtil.hashUserState(adminTarget),
      profileType: 'EMPLOYEE', permissionSet: null, status: 'ACTIVE',
    }),
    approve: async () => { applied = true; },
  };
  const service = new UserChangeRequestService(repository, { transaction: (callback) => callback({}) });
  await assert.rejects(service.approve({ requestId: 9, checkerId: 1 }), { code: 409 });
  assert.equal(applied, false);
});

test('repository applies only account fields and approval metadata in the supplied transaction', async () => {
  const calls = [];
  const transaction = {};
  const user = { ...target, accessVersion: 4, update: async (values, options) => calls.push({ values, options }) };
  const request = { ...target, requestStatus: 'PENDING_APPROVAL', update: async (values, options) => calls.push({ values, options }) };
  const repository = new UserChangeRequestRepository({}, {});
  await repository.approve({ user, request, checkerId: 2, comment: null, transaction });
  assert.deepEqual(Object.keys(calls[0].values).sort(), ['permissionSet', 'profileType', 'status'].sort());
  assert.equal(calls[1].values.requestStatus, 'APPROVED');
  assert.equal(calls[1].values.reviewedBy, 2);
  assert.ok(calls[1].values.reviewedAt instanceof Date);
  assert.equal(calls[0].options.transaction, transaction);
  assert.equal(calls[1].options.transaction, transaction);
});

test('approved access changes invalidate existing token versions', async () => {
  const calls = [];
  const user = { ...target, accessVersion: 4, update: async (values) => calls.push(values) };
  const request = { ...target, profileType: 'ADMIN', permissionSet: 'AUDIT', update: async () => {} };
  const repository = new UserChangeRequestRepository({}, {});
  await repository.approve({ user, request, checkerId: 2, comment: null, transaction: {} });
  assert.equal(calls[0].accessVersion, 5);
});

test('approved unlock resets failed attempts in the approval transaction', async () => {
  const calls = [];
  const transaction = {};
  const user = { ...target, status: 'LOCKED', failedLoginAttempts: 5, accessVersion: 4, update: async (values, options) => calls.push({ values, options }) };
  const request = { ...target, status: 'ACTIVE', update: async () => {} };
  const repository = new UserChangeRequestRepository({}, {});
  await repository.approve({ user, request, checkerId: 2, comment: null, transaction });
  assert.equal(calls[0].values.failedLoginAttempts, 0);
  assert.equal(calls[0].values.accessVersion, 5);
  assert.equal(calls[0].options.transaction, transaction);
});
