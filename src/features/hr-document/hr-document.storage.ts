import path from 'node:path';
import config from 'config';
import { PrivateDocumentStorage } from '../../utils/private-document-storage';

export const hrDocumentStorage = new PrivateDocumentStorage(
  path.resolve(config.get<string>('hrDocuments.storagePath')),
  'hr-documents/',
);
