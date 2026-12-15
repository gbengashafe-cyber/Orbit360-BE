'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ExitUtil } = require('../src/features/exit/exit.util.ts');

test('the last working date ends at 7 p.m. UTC+1', () => {
  assert.equal(ExitUtil.accountDeactivationTime(new Date('2026-12-08T00:00:00Z')).toISOString(), '2026-12-08T18:00:00.000Z');
});

test('rejects an invalid last working date', () => {
  assert.throws(() => ExitUtil.accountDeactivationTime(new Date('invalid')), /Invalid last working date/);
});
