import test from 'node:test';
import assert from 'node:assert/strict';
import { isEvidenceExtensionAllowed, sniffEvidenceType } from '../disciplinary.evidence';

test('evidence validation accepts approved extensions but rejects executable files', () => {
  assert.equal(isEvidenceExtensionAllowed('minutes.pdf'), true);
  assert.equal(isEvidenceExtensionAllowed('response.docx'), true);
  assert.equal(isEvidenceExtensionAllowed('malware.exe'), false);
  assert.equal(isEvidenceExtensionAllowed('script.js'), false);
});

test('evidence validation checks file signatures instead of trusting browser MIME', () => {
  assert.equal(sniffEvidenceType(Buffer.from('%PDF-1.7'), '.pdf', 'application/pdf'), 'application/pdf');
  assert.equal(sniffEvidenceType(Buffer.from('not a pdf'), '.pdf', 'application/pdf'), null);
  assert.equal(sniffEvidenceType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '.jpg', 'image/jpeg'), 'image/jpeg');
});
