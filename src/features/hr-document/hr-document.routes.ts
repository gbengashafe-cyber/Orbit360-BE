import { Router } from 'express';
import { validateAuthToken } from '../authentication/auth.middleware';
import { hasRequiredPermission } from '../../utils/check-permission';
import { HRDocumentController } from './hr-document.controller';
import { receiveDocumentFile, validateDocumentContent } from './hr-document.upload';
import {
  validateCreateDocument,
  validateCreateFolder,
  validateUpdateDocument,
  validateUpdateFolder,
} from './hr-document.validators';

const router = Router();

// Initialize default folders - HR only
router.post(
  '/initialize',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  HRDocumentController.initializeDefaultFolders,
);

// Documents - Create/Update/Delete require MANAGE_DOCUMENTS permission, but GET is open for all authenticated users
router.post(
  '/documents',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  receiveDocumentFile,
  validateDocumentContent,
  validateCreateDocument,
  HRDocumentController.createDocument,
);
router.get('/documents', validateAuthToken, HRDocumentController.getDocuments); // All users can view (filtered by access_level)
router.get('/documents/:id/content', validateAuthToken, HRDocumentController.downloadDocument);
router.get('/documents/:id', validateAuthToken, HRDocumentController.getDocumentById); // All users can view (filtered by access_level)
router.put(
  '/documents/:id',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  validateUpdateDocument,
  HRDocumentController.updateDocument,
);
router.delete(
  '/documents/:id',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  HRDocumentController.deleteDocument,
);

// Folders - Create/Update/Delete require MANAGE_DOCUMENTS permission, but GET is open for all authenticated users
router.post(
  '/folders',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  validateCreateFolder,
  HRDocumentController.createFolder,
);
router.get('/folders', validateAuthToken, HRDocumentController.getFolders); // All users can view (filtered by public docs)
router.get('/folders/:id', validateAuthToken, HRDocumentController.getFolderById); // All users can view
router.put(
  '/folders/:id',
  validateAuthToken,
  hasRequiredPermission('MANAGE_DOCUMENTS'),
  validateUpdateFolder,
  HRDocumentController.updateFolder,
);
router.delete('/folders/:id', validateAuthToken, hasRequiredPermission('MANAGE_DOCUMENTS'), HRDocumentController.deleteFolder);

// Deletion Requests - HR managers only
router.get(
  '/deletion-requests/pending',
  validateAuthToken,
  hasRequiredPermission('APPROVE_DOCUMENT_DELETION'),
  HRDocumentController.getPendingDeletions,
);
router.post(
  '/deletion-requests/:id/approve',
  validateAuthToken,
  hasRequiredPermission('APPROVE_DOCUMENT_DELETION'),
  HRDocumentController.approveDeletion,
);
router.post(
  '/deletion-requests/:id/reject',
  validateAuthToken,
  hasRequiredPermission('APPROVE_DOCUMENT_DELETION'),
  HRDocumentController.rejectDeletion,
);

export { router as hrDocumentRoutes };
