'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { requireUser } = require('../src/features/authentication/authenticated-user.ts');

test('requires an authenticated user and returns the same user when present', () => {
  assert.throws(() => requireUser({}), { code: 401 });
  const user = { id: 7, email: 'user@example.test', permissions: [] };
  assert.equal(requireUser({ user }), user);
});
