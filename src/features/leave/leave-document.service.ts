import { randomUUID } from 'node:crypto';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from '../../utils/api-error';

interface UploadedDocument {
  fieldname: string;
  originalname: string;
  size: number;
  mimetype: string;
  buffer: Buffer;
}
interface StoredDocument {
  id: string;
  name: string;
  size: number;
  type: string;
  uploaded_at: string;
}
const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class LeaveDocumentService {
  constructor(private readonly directory: string) {}

  readonly store = async (files: UploadedDocument[]) => {
    const supporting: StoredDocument[] = [];
    const handover: StoredDocument[] = [];
    const stored: StoredDocument[] = [];
    if (!files.length) {
      return { supporting, handover };
    }
    if (files.some((file) => !['supporting_documents', 'handover_documents'].includes(file.fieldname))) {
      throw ApiError.badRequest('Unexpected leave document field');
    }
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      for (const file of files) {
        const document = {
          id: randomUUID(),
          name: path.basename(file.originalname.replace(/\\/g, '/')),
          size: file.size,
          type: file.mimetype,
          uploaded_at: new Date().toISOString(),
        };
        await writeFile(path.join(this.directory, document.id), file.buffer, { flag: 'wx', mode: 0o600 });
        stored.push(document);
        (file.fieldname === 'supporting_documents' ? supporting : handover).push(document);
      }
    } catch (error) {
      await this.remove(stored);
      throw error;
    }
    return { supporting, handover };
  };

  readonly parse = (value: string | null): StoredDocument[] => {
    if (!value) {
      return [];
    }
    try {
      const data: unknown = JSON.parse(value);
      return Array.isArray(data)
        ? data.filter(
            (item) => item && typeof item.id === 'string' && documentIdPattern.test(item.id) && typeof item.name === 'string',
          )
        : [];
    } catch {
      return [];
    }
  };

  readonly find = async ({ id, documents }: { id: string; documents: StoredDocument[] }) => {
    const validId = documentIdPattern.test(id);
    const document = validId ? documents.find((item) => item.id === id) : undefined;
    if (!document) {
      throw ApiError.notFound('Leave document not found');
    }
    const filePath = path.join(this.directory, document.id);
    try {
      await access(filePath);
    } catch {
      throw ApiError.notFound('Leave document not found');
    }
    return { filePath, name: path.basename(document.name.replace(/\\/g, '/')) };
  };

  readonly remove = async (documents: StoredDocument[]) => {
    await Promise.all(documents.map((document) => unlink(path.join(this.directory, document.id)).catch(() => undefined)));
  };
}
