'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { UniqueConstraintError } = require('sequelize');
const { CompanyChangeRepository } = require('../src/features/company/company-change.repository');
const { CompanyChangeService } = require('../src/features/company/company-change.service');

function setup() {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const db = { transaction: (callback) => callback(transaction) };
  const company = {
    id: 5,
    name: 'EXISTING',
    description: null,
    isActive: true,
    async update(values) {
      Object.assign(this, values);
    },
  };
  let request;
  let assignments = 0;
  let duplicate = false;
  let failCreate = false;
  const audits = [];
  const companies = {
    findByPk: async () => company,
    findOne: async () => (duplicate ? company : null),
    create: async (values) => ({ id: 6, ...values }),
  };
  const departments = { count: async () => assignments };
  const employees = { count: async () => 0 };
  const requests = {
    count: async () => (request?.requestStatus === 'PENDING_APPROVAL' ? 1 : 0),
    findByPk: async () => request,
    create: async (values) => {
      if (failCreate) throw new UniqueConstraintError();
      request = {
        id: 10,
        requestStatus: 'PENDING_APPROVAL',
        ...values,
        async update(update) {
          Object.assign(this, update);
        },
      };
      return request;
    },
    findAndCountAll: async (options) => ({ count: 1, rows: [request], options }),
  };
  const users = { findByPk: async (id) => ({ id, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' }) };
  const auditLogs = { create: async (entry) => audits.push(entry) };
  const repository = new CompanyChangeRepository(companies, departments, employees, requests, users, auditLogs);
  return {
    service: new CompanyChangeService(repository, db),
    company,
    audits,
    request: () => request,
    setAssignments: (count) => {
      assignments = count;
    },
    setDuplicate: (value) => {
      duplicate = value;
    },
    setFailCreate: (value) => {
      failCreate = value;
    },
  };
}

test('company creation requires a separate reviewer and records the approval', async () => {
  const { service, request, audits } = setup();
  await service.submit({ makerId: 1, input: { name: ' new company ', description: null, isActive: true } });
  assert.equal(request().pendingName, 'NEW COMPANY');
  await assert.rejects(service.review({ requestId: 10, checkerId: 1, decision: 'APPROVED', comment: null }), { code: 403 });
  await service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null });
  assert.equal(request().companyId, 6);
  assert.equal(request().requestStatus, 'APPROVED');
  assert.equal(request().pendingName, null);
  assert.equal(audits.length, 2);
});

test('deactivation rechecks assignments and rejects stale company state at approval', async () => {
  const { service, company, setAssignments, request } = setup();
  const input = { name: 'EXISTING', description: null, isActive: false };
  setAssignments(1);
  await assert.rejects(service.submit({ companyId: 5, makerId: 1, input }), { code: 409 });
  setAssignments(0);
  await service.submit({ companyId: 5, makerId: 1, input });
  setAssignments(1);
  await assert.rejects(service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
  setAssignments(0);
  company.description = 'Changed elsewhere';
  await assert.rejects(service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
  assert.equal(request().requestStatus, 'PENDING_APPROVAL');
  assert.equal(company.isActive, true);
});

test('duplicate names and unique request conflicts remain conflicts', async () => {
  const { service, setDuplicate, setFailCreate } = setup();
  const input = { name: 'Example', description: null, isActive: true };
  setDuplicate(true);
  await assert.rejects(service.submit({ makerId: 1, input }), { code: 409, message: 'A company with this name already exists' });
  setDuplicate(false);
  setFailCreate(true);
  await assert.rejects(service.submit({ makerId: 1, input }), {
    code: 409,
    message: 'A request for this company is already pending',
  });
});
