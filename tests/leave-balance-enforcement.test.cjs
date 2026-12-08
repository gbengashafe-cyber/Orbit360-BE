'use strict';
require('ts-node/register/transpile-only');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'test', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { LeaveBalance } = require('../src/features/leave/leave-balance.model.ts');
const { LeaveBalanceService } = require('../src/features/leave/leave-balance.service.ts');
afterEach(() => mock.restoreAll());

test('requires a balance for paid leave and permits unpaid leave without one', async () => {
  mock.method(LeaveBalance, 'findOne', async () => null);
  await assert.rejects(LeaveBalanceService.requireAvailable({ employeeId: 1, leaveType: 'sick', year: 2027, days: 1 }), { code: 400 });
  assert.equal(await LeaveBalanceService.requireAvailable({ employeeId: 1, leaveType: 'unpaid', year: 2027, days: 1 }), null);
});

test('checks the start-year balance and locks it for approval', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const balance = { remainingDays: 0.5 };
  const find = mock.method(LeaveBalance, 'findOne', async () => balance);
  assert.equal(await LeaveBalanceService.requireAvailable({ employeeId: 1, leaveType: 'annual', year: 2027, days: 0.5, transaction }), balance);
  assert.deepEqual(find.mock.calls[0].arguments[0].where, { employeeId: 1, leaveType: 'annual', year: 2027 });
  assert.equal(find.mock.calls[0].arguments[0].lock, 'UPDATE');
  await assert.rejects(LeaveBalanceService.requireAvailable({ employeeId: 1, leaveType: 'annual', year: 2027, days: 1 }), { code: 400 });
});

test('approval deducts half a day in the same transaction', async () => {
  const { LeaveDecisionService } = require('../src/features/leave/leave-decision.service.ts');
  const { NotificationService } = require('../src/features/notifications/notification.service.ts');
  mock.method(NotificationService, 'notifyAfterCommit', () => {});
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const leave = { id: 2, employeeId: 1, type: 'annual', status: 'PENDING_APPROVAL', startDate: new Date('2027-01-04'), endDate: new Date('2027-01-04'), leave_period: 'half_day_morning' };
  const leaveModel = { findByPk: async () => leave, update: async (_data, options) => { assert.equal(options.transaction, tx); return [1]; } };
  const employeeModel = { findByPk: async () => ({ supervisorId: 9 }), update: async (_data, options) => assert.equal(options.transaction, tx) };
  let deduction;
  const balances = { requireAvailable: async (options) => { assert.equal(options.year, 2027); assert.equal(options.days, 0.5); assert.equal(options.transaction, tx); return { usedDays: 1, remainingDays: 4, update: async (values, options) => { deduction = values; assert.equal(options.transaction, tx); } }; } };
  const service = new LeaveDecisionService({ transaction: (fn) => fn(tx) }, leaveModel, employeeModel, balances);
  await service.decide({ id: '2', action: 'approved', comment: null, supervisorEmployeeId: 9 });
  assert.deepEqual(deduction, { usedDays: 1.5, remainingDays: 3.5 });
});

test('rejection does not check or deduct a balance', async () => {
  const { LeaveDecisionService } = require('../src/features/leave/leave-decision.service.ts');
  const { NotificationService } = require('../src/features/notifications/notification.service.ts');
  mock.method(NotificationService, 'notifyAfterCommit', () => {});
  const leave = { id: 3, employeeId: 1, status: 'PENDING_APPROVAL' };
  const service = new LeaveDecisionService({ transaction: (fn) => fn({}) }, { findByPk: async () => leave, update: async () => [1] }, { findByPk: async () => ({ supervisorId: 9 }) }, { requireAvailable: () => { throw new Error('Unexpected balance check'); } });
  await service.decide({ id: '3', action: 'rejected', comment: 'Not approved', supervisorEmployeeId: 9 });
});
