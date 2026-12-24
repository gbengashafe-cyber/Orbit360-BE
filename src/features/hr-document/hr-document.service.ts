import { Op, Transaction, WhereOptions } from 'sequelize';
import { db } from '../../db';
import { NotificationService } from '../notifications/notification.service';
import { HRDocument, HRDocumentAttributes } from './hr-document.model';
import { hrDocumentStorage } from './hr-document.storage';
import { HRFolderService } from './hr-folder.service';
import { HRDocumentDeletionRequestRepository } from './hr-document-deletion-request.repository';
import { ApiError } from '../../utils/api-error';
import { logger } from '../../utils/logger';

export class HRDocumentService {
  /** MySQL ignores case and accents when comparing, so keep only exact matches: a similar name is a different file. */
  static readonly getFileAccessLevels = async (fileUrl: string) => {
    const documents = await HRDocument.findAll({ where: { file_url: fileUrl }, attributes: ['file_url', 'access_level'] });
    return documents.filter((document) => document.file_url === fileUrl);
  };

  /**
   * Create a document
   */
  static async createDocument(
    name: string,
    file_url: string,
    document_type?: string,
    folder_id?: string | null,
    access_level?: string,
    created_by?: string,
  ) {
    try {
      const document = await HRDocument.create({
        name,
        file_url,
        document_type: (document_type as 'contract' | 'policy' | 'memo' | 'performance_review' | 'other') || 'other',
        folder_id: folder_id && folder_id.trim() ? folder_id : null,
        access_level: (access_level as 'private' | 'public') || 'private',
        created_by,
      });
      return document;
    } catch (error) {
      logger.error(`Error creating document: ${error}`);
      throw error;
    }
  }

  /**
   * Get documents, optionally narrowed by folder, type, name and visibility
   */
  static async getDocuments({
    folderId,
    documentType,
    search,
    publicOnly = false,
  }: { folderId?: string; documentType?: string; search?: string; publicOnly?: boolean } = {}) {
    try {
      const where: WhereOptions = {
        ...(folderId ? { folder_id: folderId } : {}),
        ...(documentType ? { document_type: documentType } : {}),
        ...(search ? { name: { [Op.like]: `%${search}%` } } : {}),
        ...(publicOnly ? { access_level: 'public' } : {}),
      };
      return await HRDocument.findAll({ where, order: [['created_at', 'DESC']] });
    } catch (error) {
      logger.error(`Error fetching documents: ${error}`);
      throw error;
    }
  }

  /**
   * Get documents by folder with pagination
   */
  static async getDocumentsByFolder(folder_id: string, page: number = 1, limit: number = 10) {
    try {
      const offset = (page - 1) * limit;

      const { count, rows: documents } = await HRDocument.findAndCountAll({
        where: { folder_id },
        limit,
        offset,
        order: [['created_at', 'DESC']],
      });

      return {
        documents,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      };
    } catch (error) {
      logger.error(`Error fetching documents by folder: ${error}`);
      throw error;
    }
  }

  /**
   * Get document by ID
   */
  static async getDocumentById(id: string) {
    try {
      const document = await HRDocument.findByPk(id);
      if (!document) {
        throw ApiError.notFound('Document not found');
      }
      return document;
    } catch (error) {
      logger.error(`Error fetching document: ${error}`);
      throw error;
    }
  }

  /**
   * Update document
   */
  static async updateDocument(
    id: string,
    updates: Partial<Pick<HRDocumentAttributes, 'name' | 'document_type' | 'access_level' | 'folder_id'>>,
  ) {
    try {
      const document = await HRDocument.findByPk(id);
      if (!document) {
        throw ApiError.notFound('Document not found');
      }

      if (updates.folder_id) await HRFolderService.getFolderById(updates.folder_id);
      await document.update(updates);
      return document;
    } catch (error) {
      logger.error(`Error updating document: ${error}`);
      throw error;
    }
  }

  /**
   * Request document deletion (creates pending authorization)
   */
  static async requestDocumentDeletion(id: string, requestedBy: number, requesterComment?: string) {
    try {
      const document = await HRDocument.findByPk(id);
      if (!document) {
        throw ApiError.notFound('Document not found');
      }

      // Check if there's already a pending deletion request
      const existingRequest = await HRDocumentDeletionRequestRepository.findPendingByItemId(id);
      if (existingRequest) {
        throw ApiError.conflict('A deletion request for this document is already pending approval');
      }

      const deletionRequest = await HRDocumentDeletionRequestRepository.create({
        documentOrFolderId: id,
        deletionType: 'DOCUMENT',
        itemName: document.name,
        requestedBy,
        requesterComment,
      });

      logger.info(`[requestDocumentDeletion] Document deletion requested: ${id} by user ${requestedBy}`);
      return deletionRequest;
    } catch (error) {
      logger.error(`Error requesting document deletion: ${error}`);
      throw error;
    }
  }

  /**
   * Record the decision and remove the item in one transaction, so a request is never approved without its deletion.
   * Stored files are removed only after the commit.
   */
  static async approveDeletion(id: number, reviewerId: number, reviewerComment?: string) {
    const { request, fileUrls } = await db.transaction(async (transaction) => {
      const pending = await HRDocumentDeletionRequestRepository.lockForReview(id, reviewerId, transaction);
      const removed =
        pending.deletionType === 'FOLDER'
          ? await HRFolderService.destroyFolder(pending.documentOrFolderId, transaction)
          : await this.destroyDocument(pending.documentOrFolderId, transaction);
      await pending.update({ status: 'APPROVED', reviewedBy: reviewerId, reviewerComment }, { transaction });
      NotificationService.notifyAfterCommit(transaction, 'DOCUMENTS_APPROVED', {
        recordId: pending.id,
        userId: pending.requestedBy,
      });
      return { request: pending, fileUrls: removed };
    });

    for (const fileUrl of fileUrls) {
      await hrDocumentStorage
        .remove(fileUrl)
        .catch((error) => logger.error(`Could not remove stored content for deletion request ${id}: ${error}`));
    }
    return request;
  }

  static async rejectDeletion(id: number, reviewerId: number, reviewerComment: string) {
    return db.transaction(async (transaction) => {
      const pending = await HRDocumentDeletionRequestRepository.lockForReview(id, reviewerId, transaction);
      await pending.update({ status: 'REJECTED', reviewedBy: reviewerId, reviewerComment }, { transaction });
      NotificationService.notifyAfterCommit(transaction, 'DOCUMENTS_REJECTED', {
        recordId: pending.id,
        userId: pending.requestedBy,
      });
      return pending;
    });
  }

  /** Returns the stored file references. An item already removed with its parent folder needs no further work. */
  private static async destroyDocument(id: string, transaction: Transaction) {
    const document = await HRDocument.findByPk(id, { transaction });
    if (!document) return [];
    await document.destroy({ transaction });
    return [document.file_url];
  }
}
