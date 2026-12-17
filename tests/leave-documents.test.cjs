'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { LeaveDocumentService } = require('../src/features/leave/leave-document.service');

test('leave documents are stored privately, identified safely, and removed after cancellation', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'orbit-leave-doc-test-'));
  const service = new LeaveDocumentService(directory);
  try {
    const result = await service.store([
      { fieldname: 'supporting_documents', originalname: '../medical.txt', size: 7, mimetype: 'text/plain', buffer: Buffer.from('private') },
    ]);
    const document = result.supporting[0];
    assert.equal(document.name, 'medical.txt');
    const stored = await service.find({ id: document.id, documents: result.supporting });
    assert.equal(await fs.readFile(stored.filePath, 'utf8'), 'private');
    if (process.platform !== 'win32') assert.equal((await fs.stat(stored.filePath)).mode & 0o777, 0o600);
    assert.deepEqual(service.parse('[{"name":"old metadata.txt"}]'), []);
    assert.deepEqual(service.parse('[{"id":"../private","name":"x"}]'), []);
    await assert.rejects(service.find({ id: '../private', documents: result.supporting }), { code: 404 });
    await assert.rejects(service.store([{ fieldname: 'other', originalname: 'a', size: 0, mimetype: 'text/plain', buffer: Buffer.alloc(0) }]), { code: 400 });
    await service.remove(result.supporting);
    await assert.rejects(service.find({ id: document.id, documents: result.supporting }), { code: 404 });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
