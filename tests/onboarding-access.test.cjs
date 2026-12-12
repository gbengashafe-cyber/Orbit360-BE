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
const { OnboardingController } = require('../src/features/onboarding/onboarding.controller');
const { Onboarding } = require('../src/features/onboarding/onboarding.model');
const { Employee } = require('../src/features/employee/employee.model');
const { HrOrganizationalScopeService } = require('../src/dashboard/hr-dashboard/hr-organizational-scope.service');

HrOrganizationalScopeService.require = async () => ({ groupWide: false, companyIds: [7] });
Employee.findByPk = async (id) => ({ id, companyId: 7 });

test('onboarding document records are limited to their employee or onboarding managers', async () => {
  Onboarding.findByPk = async () => ({ id: 1, employeeId: 3, documentUrl: 'private-document' });
  const req = { params: { id: '1' }, user: { id: 11, employeeRecord: { id: 4 }, permissions: ['VIEW_AUDIT_LOGS'] } };
  let error;
  let result;
  const res = { json: (body) => { result = body; } };
  await OnboardingController.getById(req, res, (value) => { error = value; });
  assert.equal(error.code, 403);
  assert.equal(result, undefined);

  req.user.employeeRecord.id = 3;
  error = undefined;
  await OnboardingController.getById(req, res, (value) => { error = value; });
  assert.equal(error, undefined);
  assert.equal(result.data.employeeId, 3);

  req.user.employeeRecord.id = 4;
  req.user.permissions = ['MANAGE_ONBOARDING'];
  result = undefined;
  await OnboardingController.getById(req, res, (value) => { error = value; });
  assert.equal(result.data.employeeId, 3);
});

test('listing another employee onboarding record requires onboarding management', async () => {
  const req = {
    params: { employeeId: '3' },
    pagination: { page: 1, rows: 10 },
    user: { id: 11, employeeRecord: { id: 4 }, permissions: [] },
  };
  let error;
  await OnboardingController.getByEmployee(req, {}, (value) => { error = value; });
  assert.equal(error.code, 404);
});
