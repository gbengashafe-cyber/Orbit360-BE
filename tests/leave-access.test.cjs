'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { LeaveAccessService } = require('../src/features/leave/leave-access.service');

const employee = { employeeRecord: { id: 1 }, permissions: [] };
const hr = { permissions: ['MANAGE_EMPLOYEES'] };
const audit = { employeeRecord: { id: 4 }, permissions: ['AUDIT_LIST_LEAVES'] };
const service = new LeaveAccessService({
  findOne: async ({ where }) => (where.id === 2 && where.supervisorId === 1 ? { id: 2 } : null),
});

test('leave lists are scoped to the employee and direct reports unless employee management is granted', () => {
  assert.deepEqual(service.getEmployeeFilter(employee)[Op.or], [{ id: 1 }, { supervisorId: 1 }]);
  assert.deepEqual(service.getEmployeeFilter(audit)[Op.or], [{ id: 4 }, { supervisorId: 4 }]);
  assert.equal(service.getEmployeeFilter(hr), undefined);
  assert.throws(() => service.getEmployeeFilter({ permissions: [] }), { code: 403 });
});

test('own, direct-report and employee-management leave details and balances are allowed', async () => {
  await service.assertCanReadEmployee({ actor: employee, employeeId: '1' });
  await service.assertCanReadEmployee({ actor: employee, employeeId: '2' });
  await service.assertCanReadEmployee({ actor: hr, employeeId: '3' });
  await assert.rejects(service.assertCanReadEmployee({ actor: employee, employeeId: '3' }), { code: 403 });
  await assert.rejects(service.assertCanReadEmployee({ actor: audit, employeeId: '3' }), { code: 403 });
  await assert.rejects(service.assertCanReadEmployee({ actor: employee, employeeId: '0' }));
});

test('only the employee or employee-management permission can cancel a request', () => {
  assert.doesNotThrow(() => service.assertCanCancel({ actor: employee, employeeId: 1 }));
  assert.doesNotThrow(() => service.assertCanCancel({ actor: hr, employeeId: 3 }));
  assert.throws(() => service.assertCanCancel({ actor: employee, employeeId: 2 }), { code: 403 });
  assert.throws(() => service.assertCanCancel({ actor: audit, employeeId: 3 }), { code: 403 });
});
