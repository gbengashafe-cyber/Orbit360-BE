'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getElevatedPermissions } = require('../src/features/permissions');

test('Audit receives only the implemented restricted-read permissions', () => {
  assert.deepEqual(getElevatedPermissions('ADMIN', 'AUDIT'), ['LIST_EMPLOYEE_DIRECTORY', 'VIEW_AUDIT_LOGS', 'AUDIT_LIST_LEAVES']);
  assert.deepEqual(getElevatedPermissions('EMPLOYEE', 'AUDIT'), []);
  assert.deepEqual(getElevatedPermissions('ADMIN', 'USER_ADMIN'), []);
});
