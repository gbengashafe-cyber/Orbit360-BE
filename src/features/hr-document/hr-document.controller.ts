import { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { Op } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { HRDocumentService } from './hr-document.service';
import { DEFAULT_FOLDERS, HRFolderService } from './hr-folder.service';
import { hrDocumentStorage } from './hr-document.storage';
import { HRDocumentDeletionRequestRepository } from './hr-document-deletion-request.repository';
import { HRFolder } from './hr-folder.model';
import { Onboarding } from '../onboarding/onboarding.model';
import { Employee } from '../employee/employee.model';
import { optionalHrEmployeeWhere } from '../../dashboard/hr-dashboard/hr-workflow-scope';

const hasPermission = (req: Request, permission: string) => Boolean(req.user?.permissions?.includes(permission));
const queryText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** Document uploads predating private storage live in public/documents; everything newer uses an opaque private key. */
const resolveStoredFile = (fileUrl: string) => {
  if (hrDocumentStorage.isManaged(fileUrl)) return hrDocumentStorage.resolve(fileUrl);
  if (!fileUrl.startsWith('/documents/')) throw ApiError.badRequest('This document is not stored locally');
  const fileName = decodeURIComponent(fileUrl.slice('/documents/'.length));
  if (!fileName || path.basename(fileName) !== fileName) throw ApiError.notFound('Document not found');
  return path.resolve('public/documents', fileName);
};

const downloadName = (name: string, filePath: string) => {
  const extension = path.extname(filePath);
  return extension && !name.toLowerCase().endsWith(extension.toLowerCase()) ? `${name}${extension}` : name;
};

/**
 * Submitted and approved onboarding files appear beside HR documents only for users who may also open them through the
 * onboarding API: MANAGE_ONBOARDING within their effective HR organizational scope. Onboarding still owns the records.
 */
const findOnboardingDocuments = async (
  req: Request,
  { folderId, documentType, search }: { folderId?: string; documentType?: string; search?: string },
) => {
  if (!hasPermission(req, 'MANAGE_DOCUMENTS') || !hasPermission(req, 'MANAGE_ONBOARDING') || documentType) return [];
  const folder = await HRFolder.findOne({ where: { name: 'Onboarding Documents', parent_folder_id: null } as any });
  if (folderId && folderId !== folder?.id) return [];
  const employeeWhere = await optionalHrEmployeeWhere(req.user!.id);
  if (!employeeWhere) return [];

  const records: any[] = await Onboarding.findAll({
    where: { status: ['submitted', 'approved'], documentUrl: { [Op.ne]: '' } } as any,
    attributes: ['id', 'documentType', 'documentName', 'documentUrl', 'status', 'submittedAt'],
    include: [
      { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName'], required: true, where: employeeWhere },
    ],
    order: [['submittedAt', 'DESC']],
  });
  return records
    .filter((record) => !search || record.documentName.toLowerCase().includes(search.toLowerCase()))
    .map((record) => ({
      id: `onboarding_${record.id}`,
      onboarding_id: record.id,
      name: record.documentName,
      employee_name: `${record.employee.firstName} ${record.employee.lastName}`.trim(),
      document_type: record.documentType.toLowerCase().replace(/\s+/g, '_'),
      file_url: record.documentUrl,
      folder_id: folder?.id ?? null,
      access_level: 'private',
      created_at: record.submittedAt,
      source: 'onboarding',
      onboarding_status: record.status,
    }));
};

export class HRDocumentController {
  /**
   * Direct /documents links from before private storage. Callers are already signed in: "public" means every employee,
   * not the internet.
   */
  static async allowLegacyFile(req: Request, _res: Response, next: NextFunction) {
    const fileName = decodeURIComponent(req.path.slice(1));
    if (!fileName || path.basename(fileName) !== fileName) throw ApiError.notFound('Document not found');
    const documents = await HRDocumentService.getFileAccessLevels(`/documents/${fileName}`);
    const isPublic = documents.every((document) => document.access_level === 'public');
    if (!documents.length || (!isPublic && !hasPermission(req, 'MANAGE_DOCUMENTS'))) {
      throw ApiError.notFound('Document not found');
    }
    next();
  }

  static async downloadDocument(req: Request, res: Response, next: NextFunction) {
    const document = await HRDocumentService.getDocumentById(req.params.id);
    if (document.access_level !== 'public' && !req.user?.permissions?.includes('MANAGE_DOCUMENTS')) {
      throw ApiError.forbidden('You do not have permission to access this document');
    }
    const filePath = resolveStoredFile(document.file_url);
    return res.download(filePath, downloadName(document.name, filePath), (error) => {
      if (!error) return;
      logger.error(`Error downloading document ${document.id}: ${error}`);
      if (res.headersSent) return;
      next((error as NodeJS.ErrnoException).code === 'ENOENT' ? ApiError.notFound('The document file is missing') : error);
    });
  }

  // ============ INITIALIZATION ============

  static async initializeDefaultFolders(req: Request, res: Response, next: NextFunction) {
    try {
      const profileType = req.user?.profileType;
      logger.info(`[initializeDefaultFolders] Called by user with profile type: ${profileType}`);

      // Check if folders already exist
      const existingFolders = await HRFolderService.getFolders();
      if (existingFolders && existingFolders.length > 0) {
        logger.info(`[initializeDefaultFolders] Folders already exist (${existingFolders.length})`);
        return res.json(
          ApiResponse({
            data: existingFolders,
            message: 'Default folders already exist',
          }),
        );
      }

      // Create default folders
      const createdFolders: HRFolder[] = [];
      for (const folderName of DEFAULT_FOLDERS) {
        const folder = await HRFolderService.createFolder(folderName);
        createdFolders.push(folder);
      }

      logger.info(`[initializeDefaultFolders] Created ${createdFolders.length} default folders`);

      res.status(201).json(
        ApiResponse({
          data: createdFolders,
          message: `${createdFolders.length} default folders created successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error initializing default folders: ${error}`);
      next(error);
    }
  }

  // ============ DOCUMENTS ============

  static async createDocument(req: Request, res: Response, next: NextFunction) {
    let storedFile: string | undefined;
    try {
      const { name, document_type, folder_id, access_level, file_url } = req.body;
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (!file && !file_url) throw ApiError.badRequest('Choose a file to upload');
      if (folder_id) await HRFolderService.getFolderById(folder_id);

      storedFile = file ? await hrDocumentStorage.store(file) : undefined;
      const document = await HRDocumentService.createDocument(
        name,
        storedFile ?? file_url,
        document_type,
        folder_id,
        access_level,
        String(req.user?.id),
      );

      res.status(201).json(
        ApiResponse({
          data: document,
          message: 'Document created successfully',
        }),
      );
    } catch (error) {
      if (storedFile) await hrDocumentStorage.remove(storedFile).catch(() => undefined);
      logger.error(`Error creating document: ${error}`);
      next(error);
    }
  }

  static async getDocuments(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = {
        folderId: queryText(req.query.folder_id),
        documentType: queryText(req.query.document_type),
        search: queryText(req.query.search),
      };
      const canManage = hasPermission(req, 'MANAGE_DOCUMENTS');
      const [documents, onboardingDocuments, pendingItemIds] = await Promise.all([
        HRDocumentService.getDocuments({ ...filters, publicOnly: !canManage }),
        findOnboardingDocuments(req, filters),
        canManage ? HRDocumentDeletionRequestRepository.findPendingItemIds() : null,
      ]);
      const hrDocuments = documents.map((document) => ({
        ...document.toJSON(),
        ...(pendingItemIds ? { pending_deletion: pendingItemIds.has(document.id) } : {}),
      }));

      res.json(
        ApiResponse({
          data: [...hrDocuments, ...onboardingDocuments],
          message: 'Documents fetched successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error fetching documents: ${error}`);
      next(error);
    }
  }

  static async getDocumentById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const document = await HRDocumentService.getDocumentById(id);
      const userPermissions = req.user?.permissions || [];
      const hasManageDocsPermission = userPermissions.includes('MANAGE_DOCUMENTS');

      // Check access: HR can see all, employees can only see public
      if (!hasManageDocsPermission && document && document.access_level !== 'public') {
        throw ApiError.forbidden('You do not have permission to access this document');
      }

      res.json(ApiResponse({ data: document, message: 'Document fetched successfully' }));
    } catch (error) {
      logger.error(`Error fetching document: ${error}`);
      next(error);
    }
  }

  static async updateDocument(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const updates = req.body;

      const document = await HRDocumentService.updateDocument(id, updates);

      res.json(
        ApiResponse({
          data: document,
          message: 'Document updated successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error updating document: ${error}`);
      next(error);
    }
  }

  static async deleteDocument(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { requesterComment } = req.body;
      const userId = req.user?.id;

      if (!userId) {
        throw ApiError.unauthenticated('User ID is required');
      }

      // Create pending deletion request
      const deletionRequest = await HRDocumentService.requestDocumentDeletion(id, userId, requesterComment);

      res.json(
        ApiResponse({
          data: deletionRequest,
          message: 'Document deletion request submitted for HR manager approval',
        }),
      );
    } catch (error) {
      logger.error(`Error requesting document deletion: ${error}`);
      next(error);
    }
  }

  // ============ FOLDERS ============

  static async createFolder(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, parent_folder_id } = req.body;

      if (!name) {
        throw ApiError.badRequest('Folder name is required');
      }

      const folder = await HRFolderService.createFolder(name, parent_folder_id);

      res.status(201).json(
        ApiResponse({
          data: folder,
          message: 'Folder created successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error creating folder: ${error}`);
      next(error);
    }
  }

  static async getFolders(req: Request, res: Response, next: NextFunction) {
    try {
      const canManage = hasPermission(req, 'MANAGE_DOCUMENTS');
      const parentId = queryText(req.query.parent_id) ?? null;

      let folders = await HRFolderService.getFolders();
      if (!folders.length && canManage) {
        for (const folderName of DEFAULT_FOLDERS) {
          await HRFolderService.createFolder(folderName);
        }
        folders = await HRFolderService.getFolders();
      }
      if (canManage) {
        const pendingItemIds = await HRDocumentDeletionRequestRepository.findPendingItemIds();
        folders.forEach((folder) => folder.setDataValue('pending_deletion' as any, pendingItemIds.has(folder.id)));
      } else {
        folders = await HRDocumentController.visibleFolders(folders);
      }

      res.json(
        ApiResponse({
          data:
            req.query.hierarchy === 'true'
              ? HRFolderService.buildHierarchy(folders, parentId)
              : folders.filter((folder) => (folder.parent_folder_id ?? null) === parentId),
          message: 'Folders fetched successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error fetching folders: ${error}`);
      next(error);
    }
  }

  private static async visibleFolders(folders: HRFolder[]) {
    const documents = await HRDocumentService.getDocuments({ publicOnly: true });
    const folderIds = documents.map((document) => document.folder_id).filter((id): id is string => Boolean(id));
    return HRFolderService.filterToPublic(folders, new Set(folderIds));
  }

  static async getFolderById(req: Request, res: Response, next: NextFunction) {
    try {
      const folder = await HRFolderService.getFolderById(req.params.id);
      if (!hasPermission(req, 'MANAGE_DOCUMENTS')) {
        const visible = await HRDocumentController.visibleFolders(await HRFolderService.getFolders());
        if (!visible.some(({ id }) => id === folder.id)) throw ApiError.notFound('Folder not found');
      }

      res.json(ApiResponse({ data: folder, message: 'Folder fetched successfully' }));
    } catch (error) {
      logger.error(`Error fetching folder: ${error}`);
      next(error);
    }
  }

  static async updateFolder(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const updates = req.body;

      const folder = await HRFolderService.updateFolder(id, updates);

      res.json(
        ApiResponse({
          data: folder,
          message: 'Folder updated successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error updating folder: ${error}`);
      next(error);
    }
  }

  static async deleteFolder(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { requesterComment } = req.body;
      const userId = req.user?.id;

      if (!userId) {
        throw ApiError.unauthenticated('User ID is required');
      }

      // Create pending deletion request
      const deletionRequest = await HRFolderService.requestFolderDeletion(id, userId, requesterComment);

      res.json(
        ApiResponse({
          data: deletionRequest,
          message: 'Folder deletion request submitted for HR manager approval',
        }),
      );
    } catch (error) {
      logger.error(`Error requesting folder deletion: ${error}`);
      next(error);
    }
  }

  // ============ DELETION REQUESTS ============

  static async getPendingDeletions(req: Request, res: Response, next: NextFunction) {
    try {
      const { page = 1, rows = 25 } = req.query;
      const { deletions, count } = await HRDocumentDeletionRequestRepository.getPendingDeletions(Number(page), Number(rows));

      res.json(
        ApiResponse({
          data: deletions,
          pagination: {
            total: count,
            page: Number(page),
            rows: Number(rows),
            pages: Math.ceil(count / Number(rows)),
          },
          message: 'Pending deletion requests fetched successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error fetching pending deletions: ${error}`);
      next(error);
    }
  }

  static async approveDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { reviewerComment } = req.body;
      const userId = req.user?.id;

      if (!userId) {
        throw ApiError.unauthenticated('User ID is required');
      }

      const approved = await HRDocumentService.approveDeletion(Number(id), userId, reviewerComment);
      logger.info(
        `[approveDeletion] ${approved.deletionType} (ID: ${approved.documentOrFolderId}) deletion approved by user ${userId}`,
      );

      res.json(
        ApiResponse({
          data: approved,
          message: `${approved.deletionType.toLowerCase()} deletion approved and deleted successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error approving deletion: ${error}`);
      next(error);
    }
  }

  static async rejectDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { reviewerComment } = req.body;
      const userId = req.user?.id;

      if (!userId) {
        throw ApiError.unauthenticated('User ID is required');
      }

      // Validate that rejection reason is provided
      if (typeof reviewerComment !== 'string' || !reviewerComment.trim()) {
        throw ApiError.badRequest('Rejection reason is required');
      }

      const rejected = await HRDocumentService.rejectDeletion(Number(id), userId, reviewerComment.trim());
      logger.info(`[rejectDeletion] ${rejected.deletionType} deletion rejected by user ${userId}`);

      res.json(
        ApiResponse({
          data: rejected,
          message: `${rejected.deletionType.toLowerCase()} deletion request rejected`,
        }),
      );
    } catch (error) {
      logger.error(`Error rejecting deletion: ${error}`);
      next(error);
    }
  }
}
