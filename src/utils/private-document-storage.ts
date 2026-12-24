import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './api-error';

type UploadedFile = {
  originalname: string;
  buffer: Buffer;
};

/**
 * Files kept outside any publicly served directory and addressed by an opaque key ("<prefix><uuid>.<ext>").
 * Callers must authorize the owning record before resolving a key.
 */
export class PrivateDocumentStorage {
  constructor(
    private readonly root: string,
    private readonly prefix: string,
  ) {}

  readonly isManaged = (value: string | null | undefined) => Boolean(value?.startsWith(this.prefix));

  readonly store = async (file: UploadedFile) => {
    const extension = path.extname(path.basename(file.originalname)).toLowerCase().slice(0, 16);
    const storedName = `${randomUUID()}${extension}`;
    await mkdir(this.root, { recursive: true });
    await writeFile(path.join(this.root, storedName), file.buffer, { flag: 'wx' });
    return `${this.prefix}${storedName}`;
  };

  readonly resolve = (value: string) => {
    if (!this.isManaged(value)) throw ApiError.badRequest('This document is not stored locally');
    const storedName = value.slice(this.prefix.length);
    if (!storedName || path.basename(storedName) !== storedName) throw ApiError.notFound('Document not found');
    return path.join(this.root, storedName);
  };

  readonly remove = async (value: string | null | undefined) => {
    if (!value || !this.isManaged(value)) return;
    await rm(this.resolve(value), { force: true });
  };
}
