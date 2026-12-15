'use strict';

const path = require('node:path');
const dotenv = require('dotenv');
const { Sequelize } = require('sequelize');

function testDatabaseConfig() {
  const testFile = dotenv.config({ path: path.resolve(__dirname, '../../.env.test'), processEnv: {}, quiet: true });
  if (testFile.error) throw new Error('A .env.test file is required for database integration tests');
  const values = testFile.parsed;
  const { DB_NAME, DB_USER, DB_PASSWORD, DB_HOST_NAME, DB_PORT, DB_TYPE } = values;
  if (!DB_NAME || !DB_NAME.endsWith('_test')) throw new Error('The test database name must end with _test');
  if (!DB_USER || DB_PASSWORD === undefined || !DB_HOST_NAME || !DB_PORT || DB_TYPE !== 'mysql') {
    throw new Error('The test database connection settings are incomplete');
  }
  const applicationFile = dotenv.config({ path: path.resolve(__dirname, '../../.env'), processEnv: {}, quiet: true });
  if (applicationFile.parsed?.DB_NAME === DB_NAME) throw new Error('The test database must differ from the application database');
  return { database: DB_NAME, username: DB_USER, password: DB_PASSWORD, host: DB_HOST_NAME, port: Number(DB_PORT), dialect: 'mysql' };
}

function createTestDatabase() {
  return new Sequelize({ ...testDatabaseConfig(), logging: false });
}

module.exports = { createTestDatabase };
