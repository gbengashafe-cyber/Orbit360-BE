'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ExitAccountDeactivationService } = require('../src/features/exit/exit-account-deactivation.service.ts');

const setup = (dueAt, status = 'approved') => {
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const user = { id: 4, employeeId: 3, status: 'ACTIVE', accessVersion: 2, async update(values, options) { assert.equal(options.transaction, tx); Object.assign(this, values); } };
  const exit = { id: 'exit-id', employeeId: 3, finalApprovalStatus: status, accountDeactivationDueAt: dueAt, accountDeactivatedAt: null, async update(values, options) { assert.equal(options.transaction, tx); Object.assign(this, values); } };
  const audit = [];
  const service = new ExitAccountDeactivationService({ transaction: (fn) => fn(tx) }, { findByPk: async () => exit }, { findOne: async () => user }, { create: async (values) => audit.push(values) });
  return { service, exit, user, audit };
};

test('deactivates exactly at the effective time and only once', async () => {
  const due = new Date('2026-12-08T18:00:00.000Z');
  const { service, exit, user, audit } = setup(due);
  await service.processExit('exit-id', new Date('2026-12-08T17:59:59.999Z'));
  assert.equal(user.status, 'ACTIVE');
  await service.processExit('exit-id', due);
  assert.equal(user.status, 'INACTIVE'); assert.equal(user.accessVersion, 3); assert.equal(exit.accountDeactivatedAt, due); assert.equal(audit.length, 1);
  await service.processExit('exit-id', new Date('2026-12-09T00:00:00.000Z'));
  assert.equal(user.accessVersion, 3); assert.equal(audit.length, 1);
});

test('does not deactivate rejected or unscheduled exits', async () => {
  for (const [due, status] of [[new Date('2026-12-08T18:00:00Z'), 'rejected'], [null, 'approved']]) {
    const { service, user } = setup(due, status);
    await service.processExit('exit-id', new Date('2026-12-09T00:00:00Z'));
    assert.equal(user.status, 'ACTIVE');
  }
});

test('late exit approval deactivates in the approval transaction', async () => {
  const { ExitDecisionService } = require('../src/features/exit/exit-decision.service.ts');
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const exit = { id: 'exit-id', employeeId: 3, status: 'submitted', finalApprovalStatus: 'cleared', lastWorkingDate: new Date('2020-01-02T00:00:00Z') };
  const updates = [];
  const exits = { findByPk: async () => exit, update: async (values, opts) => { assert.equal(opts.transaction, tx); updates.push(values); return [1]; } };
  let deactivated = false;
  const service = new ExitDecisionService(exits, { findByPk: async () => ({ companyId: 1 }) }, {}, { info() {}, error() {} }, { transaction: (fn) => fn(tx) }, { deactivateUser: async (id, transaction) => { assert.equal(id, 3); assert.equal(transaction, tx); deactivated = true; return true; } }, async () => {});
  await service.decide({ id: 'exit-id', action: 'approved', comment: null, checkerId: 8 });
  assert.equal(deactivated, true);
  assert.equal(updates[0].accountDeactivationDueAt.toISOString(), '2020-01-02T18:00:00.000Z');
  assert.ok(updates[1].accountDeactivatedAt instanceof Date);
});

test('rejecting an exit never schedules a deactivation', async () => {
  const { ExitDecisionService } = require('../src/features/exit/exit-decision.service.ts');
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const exit = { id: 'exit-id', employeeId: 3, status: 'submitted', finalApprovalStatus: 'cleared' };
  let update;
  const service = new ExitDecisionService({ findByPk: async () => exit, update: async (values) => { update = values; return [1]; } }, {}, {}, { info() {}, error() {} }, { transaction: (fn) => fn(tx) }, { deactivateUser: () => { throw new Error('Unexpected deactivation'); } });
  await service.decide({ id: 'exit-id', action: 'rejected', comment: 'Reason', checkerId: 8 });
  assert.equal(update.accountDeactivationDueAt, null);
});
