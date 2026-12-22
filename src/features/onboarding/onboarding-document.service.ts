import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from '../../utils/api-error';

type UploadedFile = {
  originalname: string;
  buffer: Buffer;
};

const STORAGE_PREFIX = 'onboarding/';

export class OnboardingDocumentService {
  constructor(private readonly root = path.resolve(process.cwd(), 'storage', 'onboarding')) {}

  readonly isManaged = (value: string | null | undefined) => Boolean(value?.startsWith(STORAGE_PREFIX));

  readonly store = async (file: UploadedFile) => {
    const extension = path.extname(path.basename(file.originalname)).toLowerCase().slice(0, 16);
    const storedName = `${randomUUID()}${extension}`;
    await mkdir(this.root, { recursive: true });
    await writeFile(path.join(this.root, storedName), file.buffer, { flag: 'wx' });
    return `${STORAGE_PREFIX}${storedName}`;
  };

  readonly resolve = (value: string) => {
    if (!this.isManaged(value)) throw ApiError.badRequest('This onboarding document is not stored locally');
    const storedName = value.slice(STORAGE_PREFIX.length);
    if (!storedName || path.basename(storedName) !== storedName) throw ApiError.notFound('Document not found');
    return path.join(this.root, storedName);
  };

  readonly remove = async (value: string | null | undefined) => {
    if (!value || !this.isManaged(value)) return;
    await rm(this.resolve(value), { force: true });
  };
}

export const onboardingDocumentService = new OnboardingDocumentService();
