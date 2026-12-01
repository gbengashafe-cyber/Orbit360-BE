'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuditLogRepository } = require('../src/audit-log/audit-log.repository');

test('audit log reads expose metadata only and paginate results', () => {
  let query;
  const repository = new AuditLogRepository({ findAndCountAll: (options) => (query = options) });

  repository.getMetadata({ page: 2, rows: 10 });

  assert.deepEqual(query.attributes, ['id', 'userId', 'action', 'entity', 'entityId', 'createdAt']);
  assert.equal(query.attributes.includes('description'), false);
  assert.equal(query.limit, 10);
  assert.equal(query.offset, 10);
});
