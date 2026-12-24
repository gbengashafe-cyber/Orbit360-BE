'use strict';

require('ts-node/register/transpile-only');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');

Object.assign(process.env, {
  NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test',
  DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test',
});
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { HRDocumentService } = require('../src/features/hr-document/hr-document.service');
const { HRFolderService } = require('../src/features/hr-document/hr-folder.service');
const { HRDocument } = require('../src/features/hr-document/hr-document.model');
const { HRFolder } = require('../src/features/hr-document/hr-folder.model');
const { HRDocumentDeletionRequest } = require('../src/features/hr-document/hr-document-deletion-request.model');
const { hrDocumentStorage } = require('../src/features/hr-document/hr-document.storage');
const validators = require('../src/features/hr-document/hr-document.validators');
const { NotificationService } = require('../src/features/notifications/notification.service');

afterEach(() => mock.restoreAll());

const tx = { LOCK: { UPDATE: 'UPDATE' } };
const setup = (overrides = {}) => {
  const request = {
    id: 9, status: 'PENDING_APPROVAL', requestedBy: 6, deletionType: 'DOCUMENT', documentOrFolderId: 'doc-1',
    update: mock.fn(async (changes) => Object.assign(request, changes)), ...overrides,
  };
  mock.method(db, 'transaction', async (callback) => callback(tx));
  mock.method(HRDocumentDeletionRequest, 'findByPk', async () => request);
  const notify = mock.method(NotificationService, 'notifyAfterCommit', () => {});
  return { request, notify };
};
const validate = (validator, body) => {
  const req = { body };
  validator(req, {}, () => {});
  return req.body;
};

test('approval deletes the record inside the decision transaction and then its stored file', async () => {
  const { request, notify } = setup();
  const destroy = mock.fn(async () => {});
  mock.method(HRDocument, 'findByPk', async () => ({ file_url: 'hr-documents/a.pdf', destroy }));
  const remove = mock.method(hrDocumentStorage, 'isManaged', () => false);

  await HRDocumentService.approveDeletion(9, 4);

  assert.deepEqual(destroy.mock.calls[0].arguments, [{ transaction: tx }]);
  assert.equal(request.status, 'APPROVED');
  assert.equal(request.reviewedBy, 4);
  assert.deepEqual(remove.mock.calls[0].arguments, ['hr-documents/a.pdf']);
  assert.deepEqual(notify.mock.calls[0].arguments, [tx, 'DOCUMENTS_APPROVED', { recordId: 9, userId: 6 }]);
});

test('a similarly named public file does not authorize a different file', async () => {
  mock.method(HRDocument, 'findAll', async () => [
    { file_url: '/documents/resume.pdf', access_level: 'public' }, { file_url: '/documents/résumé.pdf', access_level: 'private' },
  ]);
  const levels = async (url) => (await HRDocumentService.getFileAccessLevels(url)).map((item) => item.access_level);
  assert.deepEqual(await levels('/documents/resume.pdf'), ['public']);
  assert.deepEqual(await levels('/documents/résumé.pdf'), ['private']);
  assert.deepEqual(await levels('/documents/RESUME.pdf'), []);
});

test('a failed deletion leaves the request undecided and sends nothing', async () => {
  const { request, notify } = setup();
  mock.method(HRDocument, 'findByPk', async () => ({ destroy: async () => { throw new Error('database unavailable'); } }));
  await assert.rejects(HRDocumentService.approveDeletion(9, 4), /database unavailable/);
  assert.equal(request.status, 'PENDING_APPROVAL');
  assert.equal(notify.mock.callCount(), 0);
});

test('requesters cannot decide their own request and decided requests cannot be decided again', async () => {
  setup({ requestedBy: 4 });
  await assert.rejects(HRDocumentService.approveDeletion(9, 4), { code: 403 });
  await assert.rejects(HRDocumentService.rejectDeletion(9, 4, 'No'), { code: 403 });
  mock.restoreAll();
  setup({ status: 'REJECTED' });
  await assert.rejects(HRDocumentService.approveDeletion(9, 4), { code: 409 });
});

test('document updates accept only editable fields', () => {
  assert.deepEqual(
    validate(validators.validateUpdateDocument, { access_level: 'public', file_url: '/documents/other.pdf', created_by: '1' }),
    { access_level: 'public' },
  );
  assert.throws(() => validate(validators.validateUpdateDocument, { file_url: 'https://example.com/a.pdf' }));
  assert.throws(() => validate(validators.validateUpdateDocument, { access_level: 'everyone' }));
});

test('new documents default to private and reject non-web links', () => {
  assert.deepEqual(validate(validators.validateCreateDocument, { name: ' Policy ', folder_id: '' }), {
    name: 'Policy', document_type: 'other', access_level: 'private', folder_id: null,
  });
  for (const file_url of ['javascript:alert(1)', 'hr-documents/private.pdf', '/documents/private.pdf']) {
    assert.throws(() => validate(validators.validateCreateDocument, { name: 'Policy', file_url }));
  }
  assert.throws(() => validate(validators.validateCreateDocument, { name: '   ' }));
});

test('employees see root folders and only the nested folders leading to a public document', () => {
  const folder = (id, parent_folder_id = null) => HRFolder.build({ id, name: id, parent_folder_id });
  const folders = [folder('root'), folder('a', 'root'), folder('b', 'a'), folder('private', 'root')];
  const visible = HRFolderService.filterToPublic(folders, new Set(['b']));
  assert.deepEqual(visible.map(({ id }) => id), ['root', 'a', 'b']);
  const [root] = HRFolderService.buildHierarchy(visible);
  assert.equal(root.children[0].children[0].id, 'b');
});

test('default folders cannot be renamed or deleted, and folders cannot be moved inside themselves', async () => {
  mock.method(HRFolder, 'findByPk', async () => HRFolder.build({ id: 'x', name: 'Onboarding Documents', parent_folder_id: null }));
  await assert.rejects(HRFolderService.requestFolderDeletion('x', 6), { code: 409 });
  await assert.rejects(HRFolderService.updateFolder('x', { name: 'Renamed' }), { code: 409 });

  const parent = HRFolder.build({ id: 'p', name: 'Parent', parent_folder_id: null });
  const child = HRFolder.build({ id: 'c', name: 'Child', parent_folder_id: 'p' });
  mock.method(HRFolder, 'findByPk', async () => parent);
  mock.method(HRFolder, 'findAll', async () => [parent, child]);
  await assert.rejects(HRFolderService.updateFolder('p', { parent_folder_id: 'c' }), { code: 400 });
});
