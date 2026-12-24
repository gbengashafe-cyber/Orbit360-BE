'use strict';

require('ts-node/register/transpile-only');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const multer = require('multer');
const { receiveDocumentFile, validateDocumentContent } = require('../src/features/hr-document/hr-document.upload');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);
const PDF = Buffer.from('%PDF-1.7\n');
const openXml = (folder) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4, 0]), Buffer.from(`[Content_Types].xml ${folder}document.xml`)]);
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0]);

let server;
before(async () => {
  const app = express();
  app.post('/', receiveDocumentFile, validateDocumentContent, (_req, res) => res.sendStatus(201));
  app.use((error, _req, res, _next) =>
    res.status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : (error.code ?? 500)).send(error.message));
  await new Promise((done) => { server = app.listen(0, '127.0.0.1', done); });
});
after(() => server.close());

const send = async (name, content, type = 'application/octet-stream') => {
  const body = new FormData();
  body.append('file', new Blob([content], { type }), name);
  const response = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body });
  return { status: response.status, message: await response.text() };
};

test('supported business files are accepted when their content matches', async () => {
  const files = {
    'a.pdf': PDF, 'A.PDF': PDF, 'a.png': PNG, 'a.jpg': JPEG, 'a.jpeg': JPEG, 'a.doc': OLE, 'a.xls': OLE, 'a.ppt': OLE,
    'a.docx': openXml('word/'), 'a.xlsx': openXml('xl/'), 'a.pptx': openXml('ppt/'), 'protected.docx': OLE,
    'a.txt': Buffer.from('Résumé'), 'a.csv': Buffer.from('a,b\n1,2'), 'utf16.txt': Buffer.from('\ufeffhello', 'utf16le'),
  };
  for (const [name, content] of Object.entries(files)) assert.equal((await send(name, content)).status, 201, name);
});

test('unsupported extensions are refused whatever MIME type is claimed', async () => {
  for (const name of ['run.exe', 'page.html', 'image.svg', 'script.js', 'macro.docm', 'archive.zip', 'report.pdf.exe', 'none', '.constructor']) {
    const result = await send(name, PDF, 'application/pdf');
    assert.equal(result.status, 400, name);
    assert.match(result.message, /not supported/);
  }
});

test('content that does not match the extension is refused', async () => {
  for (const [name, content] of [
    ['a.pdf', EXE], ['a.txt', EXE], ['a.csv', PNG], ['a.png', JPEG], ['a.jpg', PDF], ['a.doc', PDF], ['a.docx', EXE],
    ['a.docx', openXml('xl/')], ['a.xlsx', Buffer.from([0x50, 0x4b, 3, 4, 0])],
  ]) {
    const result = await send(name, content, 'application/pdf');
    assert.equal(result.status, 400, name);
    assert.match(result.message, /does not match/);
  }
});

test('empty and oversized files are refused', async () => {
  assert.match((await send('a.pdf', Buffer.alloc(0))).message, /empty/);
  assert.equal((await send('a.pdf', Buffer.concat([PDF, Buffer.alloc(50 * 1024 * 1024)]))).status, 413);
});
