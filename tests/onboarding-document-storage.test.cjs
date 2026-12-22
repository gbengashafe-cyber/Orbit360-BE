'use strict';

require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { OnboardingDocumentService } = require('../src/features/onboarding/onboarding-document.service');

test('onboarding files are stored privately and removable by their opaque storage key', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orbit-onboarding-'));
  try {
    const service = new OnboardingDocumentService(root);
    const key = await service.store({ originalname: 'offer letter.pdf', buffer: Buffer.from('fixture-content') });

    assert.match(key, /^onboarding\/[0-9a-f-]+\.pdf$/);
    assert.equal(await readFile(service.resolve(key), 'utf8'), 'fixture-content');
    assert.throws(() => service.resolve('onboarding/../secret.txt'), { code: 404 });

    await service.remove(key);
    await assert.rejects(readFile(service.resolve(key)), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
