'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { UserChangeRequestService } = require('../src/features/users/user-change-request.service');
const { UserUtil } = require('../src/features/users/user.util');
const hashUserState = UserUtil.hashUserState;

const user = {
  firstName: 'Ada', lastName: 'Bello', email: 'ada@example.com', profileImage: null,
  employeeId: 8, profileType: 'EMPLOYEE', permissionSet: null, status: 'ACTIVE',
};

function setup({ pending = false, existingUser = user } = {}) {
  const transaction = {};
  let created;
  let audit;
  const repository = {
    lockUser: async (id, tx) => { assert.equal(tx, transaction); return id === 1 ? existingUser : { id: 2, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' }; },
    hasPendingRequest: async (id, tx) => { assert.equal(id, 1); assert.equal(tx, transaction); return pending; },
    create: async (value, tx) => { assert.equal(tx, transaction); created = value; return { id: 9 }; },
    recordAudit: async (value) => { audit = value; },
  };
  const service = new UserChangeRequestService(repository, { transaction: (callback) => callback(transaction) });
  return { service, getCreated: () => created, getAudit: () => audit, transaction };
}

test('submitting a change stores a complete snapshot without altering the user', async () => {
  const { service, getCreated, getAudit, transaction } = setup();
  const result = await service.submit({ userId: 1, makerId: 2, changes: { profileType: 'ADMIN', permissionSet: 'AUDIT' } });
  assert.deepEqual(result, { id: 9 });
  assert.deepEqual(getCreated(), { ...user, profileType: 'ADMIN', permissionSet: 'AUDIT', originalStateHash: hashUserState(user), userId: 1, requestedBy: 2 });
  assert.equal(user.profileType, 'EMPLOYEE');
  assert.deepEqual(getAudit(), { actorId: 2, userId: 1, requestId: 9, action: 'CREATE', description: 'Submitted', transaction });
});

test('state fingerprint changes when an account field changes, but ignores other fields', () => {
  assert.notEqual(hashUserState(user), hashUserState({ ...user, status: 'INACTIVE' }));
  assert.equal(hashUserState(user), hashUserState({ ...user, lastLoginDate: new Date() }));
});

test('a pending request blocks another request without creating a record', async () => {
  const { service, getCreated } = setup({ pending: true });
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: { status: 'INACTIVE' } }), { code: 409 });
  assert.equal(getCreated(), undefined);
});

test('passwords and empty changes are rejected', async () => {
  const { service, getCreated } = setup();
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: { password: 'secret' } }));
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: {} }));
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: { email: 'different@example.com' } }));
  assert.equal(getCreated(), undefined);
});

test('a profile and permission set must be consistent', async () => {
  const { service, getCreated } = setup();
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: { permissionSet: 'AUDIT' } }), { code: 400 });
  await assert.rejects(service.submit({ userId: 1, makerId: 2, changes: { profileType: 'ADMIN' } }), { code: 400 });
  assert.equal(getCreated(), undefined);
});
