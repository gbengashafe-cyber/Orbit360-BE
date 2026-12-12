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
const { LoginAttemptService } = require('../src/features/authentication/login-attempt.service');
const { authenticateLDAPS } = require('../src/features/authentication/auth.utils');
const { Client, InvalidCredentialsError } = require('ldapts');

function setup(directory = async () => false) {
  const user = { id: 1, email: 'employee@example.test', password: 'hash', status: 'ACTIVE', accessVersion: 0, failedLoginAttempts: 0 };
  user.update = async (values) => Object.assign(user, values);
  const audit = [];
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const service = new LoginAttemptService(
    { transaction: async (callback) => callback(transaction) },
    { findOne: async () => ({ ...user }), findByPk: async () => user },
    { create: async (entry) => audit.push(entry) },
    async (password) => password === 'correct', directory, 2,
  );
  return { user, audit, service };
}

test('configurable limit locks the account and revokes existing sessions', async () => {
  const { user, audit, service } = setup();
  assert.equal(await service.authenticate({ email: user.email, password: 'wrong', method: 'LOCAL' }), null);
  assert.equal(user.failedLoginAttempts, 1);
  assert.equal(user.status, 'ACTIVE');
  await service.authenticate({ email: user.email, password: 'wrong', method: 'LOCAL' });
  assert.equal(user.failedLoginAttempts, 2);
  assert.equal(user.status, 'LOCKED');
  assert.equal(user.accessVersion, 1);
  assert.equal(audit.length, 1);
  assert.equal(await service.authenticate({ email: user.email, password: 'correct', method: 'LOCAL' }), null);
  assert.equal(user.failedLoginAttempts, 2);
});

test('directory outages do not count as incorrect passwords', async () => {
  const { user, service } = setup(async () => { throw new Error('Directory unavailable'); });
  await assert.rejects(service.authenticate({ email: user.email, password: 'wrong', method: 'LDAP' }), /Directory unavailable/);
  assert.equal(user.failedLoginAttempts, 0);
  assert.equal(user.status, 'ACTIVE');
});

test('invalid LDAP credentials count toward the same limit', async () => {
  const { user, audit, service } = setup();
  await service.authenticate({ email: user.email, password: 'wrong', method: 'LDAP' });
  assert.equal(user.failedLoginAttempts, 1);
  await service.authenticate({ email: user.email, password: 'wrong', method: 'LDAP' });
  assert.equal(user.status, 'LOCKED');
  assert.equal(audit.length, 1);
});

test('LDAP distinguishes invalid credentials from directory failures', async () => {
  const bind = Client.prototype.bind;
  const unbind = Client.prototype.unbind;
  Client.prototype.unbind = async () => {};
  try {
    Client.prototype.bind = async () => { throw new InvalidCredentialsError('invalid'); };
    assert.equal(await authenticateLDAPS('employee@example.test', 'wrong'), false);
    Client.prototype.bind = async () => { throw new Error('connection failed'); };
    await assert.rejects(authenticateLDAPS('employee@example.test', 'wrong'), { code: 500 });
  } finally {
    Client.prototype.bind = bind;
    Client.prototype.unbind = unbind;
  }
});
