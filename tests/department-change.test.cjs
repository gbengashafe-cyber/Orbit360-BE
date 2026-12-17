'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DepartmentChangeRepository } = require('../src/features/department/department-change.repository');
const { DepartmentChangeService } = require('../src/features/department/department-change.service');

function setup() {
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const db = { transaction: (callback) => callback(tx) };
  const department = {
    id: 5,
    name: 'HR',
    description: null,
    companyId: 1,
    isActive: true,
    async update(values) {
      Object.assign(this, values);
    },
  };
  const company = { id: 1, isActive: true };
  let request;
  let employeeCount = 0;
  let roleCount = 0;
  let duplicate = false;
  let pendingCreation = false;
  const audits = [];
  const departments = {
    findByPk: async () => department,
    findOne: async () => (duplicate ? department : null),
    create: async (values) => ({ id: 6, ...values }),
  };
  const companies = { findByPk: async () => company };
  const employees = { count: async () => employeeCount };
  const roles = { count: async () => roleCount };
  const requests = {
    count: async () => (request?.requestStatus === 'PENDING_APPROVAL' ? 1 : 0),
    findOne: async () => (pendingCreation ? { id: 99 } : null),
    findByPk: async () => request,
    create: async (values) => {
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
  };
  const users = { findByPk: async (id) => ({ id, status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' }) };
  const auditLogs = { create: async (entry) => audits.push(entry) };
  const repository = new DepartmentChangeRepository(departments, companies, employees, roles, requests, users, auditLogs);
  return {
    service: new DepartmentChangeService(repository, db),
    department,
    company,
    audits,
    request: () => request,
    setEmployees: (count) => {
      employeeCount = count;
    },
    setRoles: (count) => {
      roleCount = count;
    },
    setDuplicate: (value) => {
      duplicate = value;
    },
    setPendingCreation: (value) => {
      pendingCreation = value;
    },
  };
}

test('creation requires another reviewer and records the approved department', async () => {
  const { service, request, audits } = setup();
  await service.submit({ makerId: 1, input: { name: ' Sales ', description: null, companyId: 1, isActive: true } });
  assert.equal(request().name, 'Sales');
  await assert.rejects(service.review({ requestId: 10, checkerId: 1, decision: 'APPROVED', comment: null }), { code: 403 });
  await service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null });
  assert.equal(request().departmentId, 6);
  assert.equal(request().requestStatus, 'APPROVED');
  assert.equal(audits.length, 2);
});

test('deactivation rechecks assignments, company state and stale department state', async () => {
  const { service, department, company, request, setEmployees, setRoles } = setup();
  const input = { name: 'HR', description: null, companyId: 1, isActive: false };
  setEmployees(1);
  await assert.rejects(service.submit({ departmentId: 5, makerId: 1, input }), { code: 409 });
  setEmployees(0);
  await service.submit({ departmentId: 5, makerId: 1, input });
  setRoles(1);
  await assert.rejects(service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
  setRoles(0);
  company.isActive = false;
  await assert.rejects(service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
  company.isActive = true;
  department.description = 'Changed elsewhere';
  await assert.rejects(service.review({ requestId: 10, checkerId: 2, decision: 'APPROVED', comment: null }), { code: 409 });
  assert.equal(request().requestStatus, 'PENDING_APPROVAL');
  assert.equal(department.isActive, true);
});

test('duplicate departments and pending creation requests remain conflicts', async () => {
  const { service, setDuplicate, setPendingCreation } = setup();
  const input = { name: 'Sales', description: null, companyId: 1, isActive: true };
  setDuplicate(true);
  await assert.rejects(service.submit({ makerId: 1, input }), {
    code: 409,
    message: 'A department with this name already exists in the company',
  });
  setDuplicate(false);
  setPendingCreation(true);
  await assert.rejects(service.submit({ makerId: 1, input }), {
    code: 409,
    message: 'A request for this department is already pending',
  });
});
