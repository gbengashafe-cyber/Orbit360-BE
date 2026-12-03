'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { UserChangeRequestService } = require('../src/features/users/user-change-request.service');
const { UserChangeRequestController } = require('../src/features/users/user-change-request.controller');

function setup() {
  const users = new Map([
    [1, { id: 1, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' }],
    [2, { id: 2, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' }],
    [3, { id: 3, firstName: 'Ada', lastName: 'Bello', email: 'ada@example.com', profileImage: null, employeeId: 8, status: 'ACTIVE', profileType: 'EMPLOYEE', permissionSet: null }],
  ]);
  const requests = new Map();
  const audit = [];
  const repository = {
    lockUser: async (id) => users.get(id) || null,
    hasPendingRequest: async (id) => [...requests.values()].some((request) => request.userId === id && request.requestStatus === 'PENDING_APPROVAL'),
    create: async (value) => { const request = { ...value, id: requests.size + 1, requestStatus: 'PENDING_APPROVAL' }; requests.set(request.id, request); return request; },
    getRequestUserId: async (id) => requests.get(id)?.userId ?? null,
    lockActiveUserAdmins: async () => [...users.values()].filter((user) => user.status === 'ACTIVE' && user.profileType === 'ADMIN' && user.permissionSet === 'USER_ADMIN'),
    lockRequest: async (id) => requests.get(id) || null,
    approve: async ({ request, user, checkerId, comment }) => {
      for (const key of ['profileType', 'permissionSet', 'status']) user[key] = request[key];
      Object.assign(request, { requestStatus: 'APPROVED', reviewedBy: checkerId, reviewerComment: comment });
    },
    reject: async ({ request, checkerId, comment }) => Object.assign(request, { requestStatus: 'REJECTED', reviewedBy: checkerId, reviewerComment: comment }),
    recordAudit: async (entry) => audit.push(entry),
    list: async () => ({ rows: [...requests.values()], count: requests.size }),
    findById: async (id) => requests.get(id) || null,
  };
  const transactionManager = { transaction: (callback) => callback({}) };
  return { controller: new UserChangeRequestController(new UserChangeRequestService(repository, transactionManager)), users, requests, audit };
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('a user administrator submits, another reviews and approves, and changes are audited', async () => {
  const { controller, users, requests, audit } = setup();
  const created = response();
  await controller.submit({ params: { id: '3' }, user: { id: 1 }, body: { profileType: 'ADMIN', permissionSet: 'AUDIT' } }, created);
  assert.equal(created.statusCode, 201);
  assert.equal(users.get(3).profileType, 'EMPLOYEE');
  assert.equal(requests.get(1).requestedBy, 1);

  await assert.rejects(controller.approve({ params: { id: '1' }, user: { id: 1 }, body: {} }, response()), { code: 403 });
  await assert.rejects(controller.submit({ params: { id: '3' }, user: { id: 2 }, body: { status: 'INACTIVE' } }, response()), { code: 409 });

  await controller.approve({ params: { id: '1' }, user: { id: 2 }, body: { comment: 'Approved' } }, response());
  assert.equal(users.get(3).permissionSet, 'AUDIT');
  assert.equal(requests.get(1).requestStatus, 'APPROVED');
  assert.deepEqual(audit.map(({ actorId, description }) => [actorId, description]), [[1, 'Submitted'], [2, 'Approved']]);
});

test('rejection preserves the live user and permits a later request', async () => {
  const { controller, users, requests, audit } = setup();
  await controller.submit({ params: { id: '3' }, user: { id: 1 }, body: { status: 'INACTIVE' } }, response());
  await controller.reject({ params: { id: '1' }, user: { id: 2 }, body: { comment: 'Please revise' } }, response());
  assert.equal(users.get(3).status, 'ACTIVE');
  assert.equal(requests.get(1).requestStatus, 'REJECTED');
  await controller.submit({ params: { id: '3' }, user: { id: 1 }, body: { status: 'INACTIVE' } }, response());
  assert.equal(requests.get(2).requestStatus, 'PENDING_APPROVAL');
  assert.deepEqual(audit.map(({ description }) => description), ['Submitted', 'Rejected', 'Submitted']);
});
