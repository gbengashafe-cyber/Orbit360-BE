'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { HRDocumentController } = require('../src/features/hr-document/hr-document.controller');
const { HRDocumentService } = require('../src/features/hr-document/hr-document.service');

test('legacy file links require a public record, or document-management permission', async () => {
  let allowed = false;
  HRDocumentService.getFileAccessLevels = async () => [{ access_level: 'public' }];
  const user = { permissions: [] };
  await HRDocumentController.allowLegacyFile({ path: '/handbook.pdf', user }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
  HRDocumentService.getFileAccessLevels = async () => [{ access_level: 'public' }, { access_level: 'private' }];
  await assert.rejects(HRDocumentController.allowLegacyFile({ path: '/handbook.pdf', user }, {}, () => {}), { code: 404 });
  allowed = false;
  const manager = { permissions: ['MANAGE_DOCUMENTS'] };
  await HRDocumentController.allowLegacyFile({ path: '/handbook.pdf', user: manager }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
  HRDocumentService.getFileAccessLevels = async () => [];
  await assert.rejects(HRDocumentController.allowLegacyFile({ path: '/unknown.pdf', user: manager }, {}, () => {}), { code: 404 });
  await assert.rejects(HRDocumentController.allowLegacyFile({ path: '/..%2Fsecret.pdf', user: manager }, {}, () => {}), { code: 404 });
});

test('private file download requires document-management permission', async () => {
  HRDocumentService.getDocumentById = async () => ({ name: 'Contract', access_level: 'private', file_url: '/documents/contract.pdf' });
  const req = { params: { id: '1' }, user: { permissions: ['VIEW_AUDIT_LOGS'] } };
  await assert.rejects(HRDocumentController.downloadDocument(req, {}, () => {}), { code: 403 });
  req.user.permissions = ['MANAGE_DOCUMENTS'];
  let fileName;
  await HRDocumentController.downloadDocument(req, { download: (_file, name) => { fileName = name; } }, () => {});
  assert.equal(fileName, 'Contract.pdf');
});
