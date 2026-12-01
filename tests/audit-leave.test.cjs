'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuditLeaveRepository } = require('../src/features/leave/audit-leave.repository');
const { AuditLeaveService } = require('../src/features/leave/audit-leave.service');

test('audit leave queries explicitly exclude employee and leave sensitive fields', () => {
  let query;
  const employees = {};
  const repository = new AuditLeaveRepository({ findAndCountAll: (options) => (query = options) }, employees);
  repository.list({ page: 2, rows: 10 });
  assert.deepEqual(query.attributes, ['id', 'employeeId', 'startDate', 'endDate', 'status', 'reason', 'createdAt', 'updatedAt']);
  assert.deepEqual(query.include[0].attributes, ['firstName', 'lastName']);
  assert.equal(query.include[0].model, employees);
  assert.equal(query.offset, 10);
  assert.equal(query.limit, 10);
  for (const field of ['emergency_contact', 'alternative_email', 'supporting_documents', 'handover_documents', 'handover_notes']) {
    assert.equal(query.attributes.includes(field), false);
  }
});

test('audit leave list validates pagination', () => {
  const service = new AuditLeaveService({ list: (input) => input });
  assert.deepEqual(service.list({ page: 1, rows: 10 }), { page: 1, rows: 10 });
  assert.throws(() => service.list({ page: 0, rows: 10 }));
  assert.throws(() => service.list({ page: 1, rows: 251 }));
});
