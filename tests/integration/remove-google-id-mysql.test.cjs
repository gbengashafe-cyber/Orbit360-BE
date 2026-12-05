'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const migration = require('../../migrations/20261205130000-remove-google-id-from-users');

const socket = process.env.ORBIT_USERFLOW_MYSQL_SOCKET;
const database = process.env.ORBIT_USERFLOW_MYSQL_DATABASE || 'orbit_userflow_test';

test('Google ID migration removes the column and restores its schema on rollback', { skip: !socket }, async () => {
  assert.match(database, /^orbit_userflow_test(?:_[a-z0-9]+)?$/);
  const db = new Sequelize(database, 'root', '', { dialect: 'mysql', dialectOptions: { socketPath: socket }, logging: false });
  try {
    const queryInterface = db.getQueryInterface();
    assert.deepEqual(await queryInterface.showAllTables(), [], 'Test schema must be empty');
    await db.query('CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(100) NOT NULL, google_id VARCHAR(255) NULL UNIQUE)');
    await db.query("INSERT INTO users VALUES (1, 'employee@example.test', 'old-google-id')");
    await migration.up(queryInterface);
    assert.equal((await queryInterface.describeTable('users')).google_id, undefined);
    assert.deepEqual(await db.query('SELECT id, email FROM users', { type: Sequelize.QueryTypes.SELECT }), [
      { id: 1, email: 'employee@example.test' },
    ]);
    await migration.down(queryInterface, Sequelize);
    assert.ok((await queryInterface.describeTable('users')).google_id);
    const [user] = await db.query('SELECT google_id FROM users WHERE id = 1', { type: Sequelize.QueryTypes.SELECT });
    assert.equal(user.google_id, null);
  } finally {
    await db.close();
  }
});
