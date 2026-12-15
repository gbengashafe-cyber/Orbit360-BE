'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('../support/test-database.cjs');

test('connects to the dedicated test database', async () => {
  const db = createTestDatabase();
  try {
    const [rows] = await db.query('SELECT DATABASE() AS databaseName');
    assert.match(rows[0].databaseName, /_test$/);
  } finally {
    await db.close();
  }
});
