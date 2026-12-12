import path from 'node:path';
import config from 'config';
import { LeaveDocumentService } from './leave-document.service';

export const leaveDocumentService = new LeaveDocumentService(path.resolve(config.get<string>('leaveDocuments.storagePath')));
