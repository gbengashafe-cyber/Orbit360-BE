'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { userRoutes } = require('../src/features/users/user.router');
const { validateAuthToken } = require('../src/features/authentication/auth.middleware');
const { isAdmin } = require('../src/utils/check-permission');

test('user routes require authentication and user administration', () => {
  const middleware = userRoutes.stack.filter((layer) => !layer.route).map((layer) => layer.handle);
  assert.ok(middleware.includes(validateAuthToken));
  assert.ok(middleware.includes(isAdmin));
});

test('account changes go through requests and standalone account creation is unavailable', () => {
  const routes = userRoutes.stack.filter((layer) => layer.route).map((layer) => layer.route);
  const has = (path, method) => routes.some((route) => route.path === path && route.methods[method]);
  assert.equal(has('/', 'post'), false);
  assert.ok(has('/:id/change-requests', 'post'));
  assert.ok(has('/change-requests', 'get'));
  assert.ok(has('/change-requests/:id/approval', 'post'));
  assert.ok(has('/change-requests/:id/rejection', 'post'));
  const directUpdate = routes.find((route) => route.path === '/:id' && route.methods.put);
  const submit = routes.find((route) => route.path === '/:id/change-requests' && route.methods.post);
  assert.equal(directUpdate.stack[0].handle, submit.stack[0].handle);
});
