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
const { validateAuthToken } = require('../src/features/authentication/auth.middleware');
const { TokenUtil } = require('../src/features/authentication/token.util');
const { AuthUtil, TOKEN_FINGERPRINT_COOKIE_NAME } = require('../src/features/authentication/auth.utils');
const { userRepository } = require('../src/features/users/user.repository.provider');
const { AuthController } = require('../src/features/authentication/auth.controller');
const { REFRESH_TOKEN_COOKIE_NAME } = require('../src/features/authentication/auth.utils');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { JobRoleRepository } = require('../src/features/job-role/job-role.repository');
const { exitAccountDeactivationService } = require('../src/features/exit/exit-account-deactivation.provider');

test('only a token with the current account access version is accepted', async () => {
  const fingerprint = 'test-fingerprint';
  const req = { headers: { authorization: 'Bearer token' }, cookies: { [TOKEN_FINGERPRINT_COOKIE_NAME]: fingerprint } };
  const account = { id: 3, status: 'ACTIVE', accessVersion: 2, employeeId: null, profileType: 'EMPLOYEE', permissionSet: null };
  userRepository.readById = async () => account;
  const token = { sub: '3', ctx: AuthUtil.hashUserContext(fingerprint), ver: 1 };
  TokenUtil.decodeToken = () => token;
  let called = false;

  await assert.rejects(validateAuthToken(req, {}, () => { called = true; }), { code: 401 });
  assert.equal(called, false);
  token.ver = 2;
  await validateAuthToken(req, {}, () => { called = true; });
  assert.equal(called, true);
  token.ver = undefined;
  await assert.rejects(validateAuthToken(req, {}, () => {}), { code: 401 });
});

test('a refresh token from an earlier access version is rejected', async () => {
  const fingerprint = 'test-fingerprint';
  const req = { cookies: { [TOKEN_FINGERPRINT_COOKIE_NAME]: fingerprint, [REFRESH_TOKEN_COOKIE_NAME]: 'refresh' } };
  userRepository.readById = async () => ({ id: 3, status: 'ACTIVE', accessVersion: 2 });
  TokenUtil.decodeToken = () => ({ sub: '3', ctx: AuthUtil.hashUserContext(fingerprint), rid: 'token-id', ver: 1 });
  await assert.rejects(AuthController.refreshToken(req, {}), { code: 401 });
});


test('user administrator access is determined from the authenticated account', async () => {
  const fingerprint = 'test-fingerprint';
  TokenUtil.decodeToken = () => ({ sub: '3', ctx: AuthUtil.hashUserContext(fingerprint), ver: 2 });
  for (const [profileType, permissionSet, expected] of [
    ['ADMIN', 'USER_ADMIN', true],
    ['ADMIN', 'AUDIT', false],
    ['EMPLOYEE', null, false],
  ]) {
    userRepository.readById = async () => ({ id: 3, status: 'ACTIVE', accessVersion: 2, employeeId: null, profileType, permissionSet });
    const req = { headers: { authorization: 'Bearer token' }, cookies: { [TOKEN_FINGERPRINT_COOKIE_NAME]: fingerprint } };
    let called = false;
    await validateAuthToken(req, {}, () => { called = true; });
    assert.equal(called, true);
    assert.equal(req.user.isUserAdmin, expected, `${profileType}/${permissionSet}`);
  }
});

test('authentication exposes the explicit user fields and retains the employee record', async () => {
  const fingerprint = 'test-fingerprint';
  TokenUtil.decodeToken = () => ({ sub: '3', ctx: AuthUtil.hashUserContext(fingerprint), ver: 2 });
  userRepository.readById = async () => ({
    id: 3, email: 'user@example.test', status: 'ACTIVE', accessVersion: 2, employeeId: 8,
    profileType: 'EMPLOYEE', permissionSet: null, unrelatedAccountField: 'private',
  });
  const employee = { id: 8, jobRoleId: 4, firstName: 'Ada', department: { name: 'Finance' } };
  EmployeeRepository.readMiniById = async () => employee;
  EmployeeRepository.readWithNoCompany = async () => ({ rows: [] });
  JobRoleRepository.getJobRolePermissions = async () => ['VIEW_LEAVES'];
  exitAccountDeactivationService.processForUser = async () => {};
  const req = { headers: { authorization: 'Bearer token' }, cookies: { [TOKEN_FINGERPRINT_COOKIE_NAME]: fingerprint } };
  let called = false;
  await validateAuthToken(req, {}, () => { called = true; });
  assert.equal(called, true);
  assert.deepEqual(req.user, {
    id: 3, email: 'user@example.test', profileType: 'EMPLOYEE', permissionSet: null,
    permissions: ['VIEW_LEAVES'], isSupervisor: false, isUserAdmin: false, employeeRecord: employee,
  });
  assert.equal(req.user.employeeRecord, employee);
});
