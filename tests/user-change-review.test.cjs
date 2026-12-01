'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { UserUtil } = require('../src/features/users/user.util');
const { UserChangeRequestService } = require('../src/features/users/user-change-request.service');
const hashUserState = UserUtil.hashUserState;
const assertReviewAllowed = new UserChangeRequestService({}, {}).assertReviewAllowed;

const state = {
  firstName: 'Ada', lastName: 'Bello', email: 'ada@example.com', profileImage: null,
  employeeId: 8, profileType: 'EMPLOYEE', permissionSet: null, status: 'ACTIVE',
};
const request = { requestedBy: 1, requestStatus: 'PENDING_APPROVAL', originalStateHash: hashUserState(state) };

test('a different checker may approve a pending request with unchanged state', () => {
  assert.doesNotThrow(() => assertReviewAllowed({ request, checkerId: 2, decision: 'APPROVED', currentState: state }));
});

test('a maker cannot approve or reject their own request', () => {
  for (const decision of ['APPROVED', 'REJECTED']) {
    assert.throws(() => assertReviewAllowed({ request, checkerId: 1, decision, currentState: state }), { code: 403 });
  }
});

test('decided, stale and unverifiable requests cannot be approved', () => {
  assert.throws(() => assertReviewAllowed({ request: { ...request, requestStatus: 'APPROVED' }, checkerId: 2, decision: 'APPROVED', currentState: state }), { code: 409 });
  assert.throws(() => assertReviewAllowed({ request, checkerId: 2, decision: 'APPROVED', currentState: { ...state, status: 'INACTIVE' } }), { code: 409 });
  assert.throws(() => assertReviewAllowed({ request: { ...request, originalStateHash: null }, checkerId: 2, decision: 'APPROVED', currentState: state }), { code: 409 });
});

test('a different checker can reject a stale or unverifiable request', () => {
  assert.doesNotThrow(() => assertReviewAllowed({ request: { ...request, originalStateHash: null }, checkerId: 2, decision: 'REJECTED' }));
});

test('an invalid review decision is rejected', () => {
  assert.throws(() => assertReviewAllowed({ request, checkerId: 2, decision: 'OTHER' }), { code: 400 });
});
