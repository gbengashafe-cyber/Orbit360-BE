import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidCaseTransition } from '../disciplinary.service';
import { canUseDisciplinaryPermission } from '../disciplinary.auth';
import { getNotificationEvent } from '../../notifications/notification.events';
import { calculateSla } from '../disciplinary.sla';

test('disciplinary workflow accepts only defined forward transitions', () => {
  assert.equal(isValidCaseTransition('SUBMITTED', 'UNDER_REVIEW'), true);
  assert.equal(isValidCaseTransition('PENDING_APPROVAL', 'RETURNED_FOR_EDIT'), true);
  assert.equal(isValidCaseTransition('RETURNED_FOR_EDIT', 'RESUBMITTED'), true);
  assert.equal(isValidCaseTransition('DRAFT', 'APPROVED'), false);
  assert.equal(isValidCaseTransition('APPROVED', 'UNDER_INVESTIGATION'), false);
});

test('disciplinary workflow does not treat declined or returned reports as approval paths', () => {
  assert.equal(isValidCaseTransition('DECLINED', 'APPROVED'), false);
  assert.equal(isValidCaseTransition('RETURNED_FOR_EDIT', 'APPROVED'), false);
});

test('disciplinary permission matrix separates initiators, managers and approvers', () => {
  assert.equal(
    canUseDisciplinaryPermission({ user: { permissions: ['INITIATE_DISCIPLINARY'] } } as any, ['INITIATE_DISCIPLINARY']),
    true,
  );
  assert.equal(
    canUseDisciplinaryPermission({ user: { permissions: ['INITIATE_DISCIPLINARY'] } } as any, ['APPROVE_DISCIPLINARY']),
    false,
  );
  assert.equal(
    canUseDisciplinaryPermission({ user: { permissions: ['MANAGE_DISCIPLINARY'] } } as any, ['MANAGE_DISCIPLINARY']),
    true,
  );
  assert.equal(
    canUseDisciplinaryPermission({ user: { permissions: ['APPROVE_DISCIPLINARY'] } } as any, ['APPROVE_DISCIPLINARY']),
    true,
  );
  assert.equal(
    canUseDisciplinaryPermission({ user: { role: 'admin', permissions: ['ADMINISTER_DISCIPLINARY'] } } as any, [
      'APPROVE_DISCIPLINARY',
    ]),
    false,
  );
  assert.equal(
    canUseDisciplinaryPermission({ user: { permissions: ['ADMINISTER_DISCIPLINARY'] } } as any, ['VIEW_DISCIPLINARY']),
    false,
  );
});

test('SLA calculation supports working days and overdue states', () => {
  const friday = new Date('2026-12-04T12:00:00Z');
  const working = calculateSla(friday, 1, 'WORKING', new Date('2026-12-07T12:00:00Z'));
  assert.equal(working.deadline.toISOString().slice(0, 10), '2026-12-07');
  assert.equal(working.status, 'COMPLETED');
  const overdue = calculateSla(new Date('2026-12-01T12:00:00Z'), 1, 'CALENDAR', null, new Date('2026-12-05T12:00:00Z'));
  assert.equal(overdue.status, 'OVERDUE');
  assert.equal(overdue.overdueDuration, 3);
});

test('report reviewer notifications use company scope and deduplicate per submitted version', () => {
  const event = getNotificationEvent('DISCIPLINARY_REPORT_RESUBMITTED')!;
  const payload = {
    recordId: 12,
    companyId: 4,
    departmentId: 7,
    occurrence: 31,
    caseReference: 'FICTIONAL-12',
    actorUserId: 8,
    occurredAt: new Date(),
  };
  assert.deepEqual(event.recipients({ ...payload, departmentId: null }), [
    {
      kind: 'workflow',
      companyId: 4,
      departmentId: undefined,
      assignedUserId: undefined,
      permission: 'APPROVE_DISCIPLINARY',
      excludeUserId: 8,
    },
  ]);
  assert.deepEqual(event.recipients(payload), [
    {
      kind: 'workflow',
      companyId: 4,
      departmentId: undefined,
      assignedUserId: undefined,
      permission: 'APPROVE_DISCIPLINARY',
      excludeUserId: 8,
    },
  ]);
  assert.equal(event.dedupeKey(payload), event.dedupeKey({ ...payload }));
  assert.notEqual(event.dedupeKey(payload), event.dedupeKey({ ...payload, occurrence: 32 }));
});
