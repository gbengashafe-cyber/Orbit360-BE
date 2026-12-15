'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ExitDateChangeService } = require('../src/features/exit/exit-date-change.service.ts');
const tx = { LOCK: { UPDATE: 'UPDATE' } };
const database = { transaction: (fn) => fn(tx) };
const exit = { id: 'exit-id', employeeId: 3, finalApprovalStatus: 'approved', lastWorkingDate: new Date('2026-12-08T00:00:00Z') };

test('a pending request blocks another date change', async () => {
  const service = new ExitDateChangeService(database, { findByPk: async () => exit }, { findOne: async () => ({ id: 1 }) });
  await assert.rejects(service.request({ exitId: exit.id, lastWorkingDate: '2026-12-09', requestedBy: 1 }), { code: 409 });
});

test('a maker cannot reject their own request', async () => {
  const request = { id: 1, exitId: exit.id, requestedBy: 8, requestStatus: 'PENDING_APPROVAL' };
  const service = new ExitDateChangeService(database, { findByPk: async () => exit }, { findByPk: async () => request });
  await assert.rejects(service.reject({ id: 1, checkerId: 8, comment: 'Reason' }), { code: 403 });
});
