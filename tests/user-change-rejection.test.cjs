'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { UserChangeRequestService } = require('../src/features/users/user-change-request.service');

const admin = { id: 2, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' };
const pending = { id: 9, userId: 4, requestedBy: 1, requestStatus: 'PENDING_APPROVAL', originalStateHash: null };

function setup({ checker = admin, request = pending } = {}) {
  const transaction = {};
  let decision;
  let audit;
  const repository = {
    lockUser: async (id, tx) => {
      assert.equal(id, 2);
      assert.equal(tx, transaction);
      return checker;
    },
    lockRequest: async (id, tx) => {
      assert.equal(id, 9);
      assert.equal(tx, transaction);
      return request;
    },
    reject: async (data) => {
      decision = data;
    },
    recordAudit: async (data) => {
      audit = data;
    },
  };
  return {
    service: new UserChangeRequestService(repository, { transaction: (callback) => callback(transaction) }),
    getDecision: () => decision,
    getAudit: () => audit,
    transaction,
  };
}

test('a different active user administrator can reject a pending request', async () => {
  const { service, getDecision, getAudit, transaction } = setup();
  assert.deepEqual(await service.reject({ requestId: 9, checkerId: 2, comment: 'Please revise' }), { id: 9 });
  assert.deepEqual(getDecision(), { request: pending, checkerId: 2, comment: 'Please revise', transaction });
  assert.deepEqual(getAudit(), { actorId: 2, userId: 4, requestId: 9, action: 'UPDATE', description: 'Rejected', transaction });
});

test('rejection requires a non-blank note', async () => {
  const { service, getDecision } = setup();
  for (const comment of [undefined, null, '', '   ']) {
    await assert.rejects(service.reject({ requestId: 9, checkerId: 2, comment }), { code: 400 });
    assert.equal(getDecision(), undefined);
  }
  await service.reject({ requestId: 9, checkerId: 2, comment: '  Please revise  ' });
  assert.equal(getDecision().comment, 'Please revise');
});

test('a maker, inactive administrator or non-administrator cannot reject', async () => {
  for (const input of [
    { request: { ...pending, requestedBy: 2 } },
    { checker: { ...admin, status: 'INACTIVE' } },
    { checker: { ...admin, permissionSet: 'AUDIT' } },
  ]) {
    const { service, getDecision } = setup(input);
    await assert.rejects(service.reject({ requestId: 9, checkerId: 2 }), { code: 403 });
    assert.equal(getDecision(), undefined);
  }
});

test('reviewed and nonexistent requests are not changed', async () => {
  for (const [request, code] of [
    [{ ...pending, requestStatus: 'APPROVED' }, 409],
    [null, 404],
  ]) {
    const { service, getDecision } = setup({ request });
    await assert.rejects(service.reject({ requestId: 9, checkerId: 2 }), { code });
    assert.equal(getDecision(), undefined);
  }
});
