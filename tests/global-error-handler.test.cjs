'use strict';

require('ts-node/register/transpile-only');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { ConnectionError } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'production', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const { logger } = require('../src/utils/logger');
const { globalErrorHandler } = require('../src/utils/global-error-handler');

test('a database connection failure is identifiable in the logs but not in the response', () => {
  mock.method(logger, 'debug', () => {});
  const logged = mock.method(logger, 'error', () => {});
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  const error = new ConnectionError(Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }));

  globalErrorHandler(error, { method: 'GET', requestPath: '/x', headers: {} }, res, () => {});

  assert.equal(res.code, 500);
  assert.doesNotMatch(JSON.stringify(res.body), /ETIMEDOUT|Sequelize/);
  assert.deepEqual(logged.mock.calls[0].arguments[0].cause, { name: 'SequelizeConnectionError', code: 'ETIMEDOUT' });
});
