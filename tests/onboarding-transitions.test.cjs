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
const { assertOnboardingTransition } = require('../src/features/onboarding/onboarding.controller');

test('onboarding review accepts only the established forward transitions', () => {
  for (const [from, to] of [
    ['pending', 'submitted'],
    ['submitted', 'approved'],
    ['submitted', 'rejected'],
    ['rejected', 'submitted'],
    ['approved', 'approved'],
  ]) assert.doesNotThrow(() => assertOnboardingTransition(from, to));

  for (const [from, to] of [
    ['pending', 'approved'],
    ['approved', 'submitted'],
    ['rejected', 'approved'],
  ]) assert.throws(() => assertOnboardingTransition(from, to), { code: 409 });
});
