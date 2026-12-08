'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateLeaveDays, validateLeaveDates } = require('../src/features/leave/leave.utils.ts');

test('counts working days across weekends and years', () => {
  assert.equal(calculateLeaveDays('2026-12-31', '2027-01-04', 'full_day'), 3);
});

test('requires a current-year start and permits a later-year end', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(validateLeaveDates('2026-12-31', '2027-01-04', now), null);
  assert.equal(validateLeaveDates('2027-01-04', '2027-01-04', now), 'Leave start date must be in the current year');
  assert.equal(validateLeaveDates('2026-12-08', '2026-12-08', now), null);
});

test('counts a single working half day and rejects weekends or multi-day half days', () => {
  assert.equal(calculateLeaveDays('2026-12-07', '2026-12-07', 'half_day_morning'), 0.5);
  assert.equal(calculateLeaveDays('2026-12-06', '2026-12-06', 'half_day_afternoon'), 0);
  assert.equal(calculateLeaveDays('2026-12-07', '2026-12-08', 'half_day_morning'), 0);
});
