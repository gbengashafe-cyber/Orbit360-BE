import { Transaction } from 'sequelize';
import { HRFolder } from './hr-folder.model';
import { HRDocument } from './hr-document.model';
import { HRDocumentDeletionRequestRepository } from './hr-document-deletion-request.repository';
import { ApiError } from '../../utils/api-error';
import { logger } from '../../utils/logger';

export const DEFAULT_FOLDERS = [
  'Employee Contracts',
  'Company Policies',
  'Performance Reviews',
  'Onboarding Documents',
  'Memos & Announcements',
  'Templates',
];

type FolderNode = Record<string, unknown> & { id: string; children: FolderNode[] };

const isDefaultFolder = (folder: HRFolder) => !folder.parent_folder_id && DEFAULT_FOLDERS.includes(folder.name);

export class HRFolderService {
  /**
   * Create a folder
   */
  static async createFolder(name: string, parent_folder_id?: string | null) {
    try {
      // Check if parent folder exists (if provided)
      if (parent_folder_id) {
        const parentFolder = await HRFolder.findByPk(parent_folder_id);
        if (!parentFolder) {
          throw ApiError.notFound('Parent folder not found');
        }
      }

      await this.assertNameAvailable(name, parent_folder_id ?? null);

      const folder = await HRFolder.create({
        name,
        parent_folder_id: parent_folder_id || undefined,
      });
      return folder;
    } catch (error) {
      logger.error(`Error creating folder: ${error}`);
      throw error;
    }
  }

  /**
   * Get all folders
   */
  static async getFolders() {
    try {
      const folders = await HRFolder.findAll({
        order: [['created_at', 'ASC']],
      });
      return folders;
    } catch (error) {
      logger.error(`Error fetching folders: ${error}`);
      throw error;
    }
  }

  /**
   * Get root folders (no parent)
   */
  static async getRootFolders() {
    try {
      const folders = await HRFolder.findAll({
        where: { parent_folder_id: null } as any,
        order: [['created_at', 'ASC']],
      });
      return folders;
    } catch (error) {
      logger.error(`Error fetching root folders: ${error}`);
      throw error;
    }
  }

  /**
   * Get folder by ID
   */
  static async getFolderById(id: string) {
    try {
      const folder = await HRFolder.findByPk(id);
      if (!folder) {
        throw ApiError.notFound('Folder not found');
      }
      return folder;
    } catch (error) {
      logger.error(`Error fetching folder: ${error}`);
      throw error;
    }
  }

  /**
   * Get subfolders of a folder
   */
  static async getSubfolders(parent_folder_id: string) {
    try {
      const subfolders = await HRFolder.findAll({
        where: { parent_folder_id },
        order: [['created_at', 'ASC']],
      });
      return subfolders;
    } catch (error) {
      logger.error(`Error fetching subfolders: ${error}`);
      throw error;
    }
  }

  /**
   * Folders a user without document-management permission may see: root folders, plus any folder on the path to a
   * public document.
   */
  static filterToPublic(folders: HRFolder[], publicFolderIds: Set<string>) {
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const visible = new Set<string>();
    for (const folderId of publicFolderIds) {
      let folder = byId.get(folderId);
      while (folder && !visible.has(folder.id)) {
        visible.add(folder.id);
        folder = byId.get(folder.parent_folder_id);
      }
    }
    return folders.filter((folder) => !folder.parent_folder_id || visible.has(folder.id));
  }

  /**
   * Nest a flat folder list below the given parent (or the root)
   */
  static buildHierarchy(folders: HRFolder[], parentId: string | null = null): FolderNode[] {
    return folders
      .filter((folder) => (folder.parent_folder_id ?? null) === parentId)
      .map((folder) => ({ ...folder.toJSON(), id: folder.id, children: this.buildHierarchy(folders, folder.id) }));
  }

  private static async assertNameAvailable(name: string, parentId: string | null, exceptId?: string) {
    const existing = await HRFolder.findOne({ where: { name, parent_folder_id: parentId } as any });
    if (existing && existing.id !== exceptId) throw ApiError.conflict('A folder with this name already exists here');
  }

  private static async assertValidParent(id: string, parentId: string) {
    const parents = new Map((await this.getFolders()).map((folder) => [folder.id, folder.parent_folder_id]));
    if (!parents.has(parentId)) throw ApiError.notFound('Parent folder not found');
    for (let current: string | null | undefined = parentId; current; current = parents.get(current)) {
      if (current === id) throw ApiError.badRequest('A folder cannot be moved inside itself');
    }
  }

  /**
   * Update folder
   */
  static async updateFolder(id: string, updates: { name?: string; parent_folder_id?: string | null }) {
    try {
      const folder = await HRFolder.findByPk(id);
      if (!folder) {
        throw ApiError.notFound('Folder not found');
      }

      if (isDefaultFolder(folder)) throw ApiError.conflict('Default folders cannot be renamed or moved');
      const parentId = updates.parent_folder_id === undefined ? folder.parent_folder_id : updates.parent_folder_id;
      if (parentId) await this.assertValidParent(id, parentId);
      await this.assertNameAvailable(updates.name ?? folder.name, parentId, id);

      await folder.update(updates as { name?: string; parent_folder_id?: string });
      return folder;
    } catch (error) {
      logger.error(`Error updating folder: ${error}`);
      throw error;
    }
  }

  /**
   * Request folder deletion (creates pending authorization)
   */
  static async requestFolderDeletion(id: string, requestedBy: number, requesterComment?: string) {
    try {
      const folder = await HRFolder.findByPk(id);
      if (!folder) {
        throw ApiError.notFound('Folder not found');
      }

      if (isDefaultFolder(folder)) throw ApiError.conflict('Default folders cannot be deleted');

      // Check if there's already a pending deletion request
      const existingRequest = await HRDocumentDeletionRequestRepository.findPendingByItemId(id);
      if (existingRequest) {
        throw ApiError.conflict('A deletion request for this folder is already pending approval');
      }

      const deletionRequest = await HRDocumentDeletionRequestRepository.create({
        documentOrFolderId: id,
        deletionType: 'FOLDER',
        itemName: folder.name,
        requestedBy,
        requesterComment,
      });

      logger.info(`[requestFolderDeletion] Folder deletion requested: ${id} by user ${requestedBy}`);
      return deletionRequest;
    } catch (error) {
      logger.error(`Error requesting folder deletion: ${error}`);
      throw error;
    }
  }

  /**
   * Delete a folder, its subfolders and their documents (only after approval). Returns the stored file references.
   */
  static async destroyFolder(id: string, transaction: Transaction): Promise<string[]> {
    const folder = await HRFolder.findByPk(id, { transaction });
    if (!folder) return [];

    const documents = await HRDocument.findAll({ where: { folder_id: id }, attributes: ['id', 'file_url'], transaction });
    const fileUrls = documents.map((document) => document.file_url);
    await HRDocument.destroy({ where: { folder_id: id }, transaction });

    const subfolders = await HRFolder.findAll({ where: { parent_folder_id: id }, transaction });
    for (const subfolder of subfolders) {
      fileUrls.push(...(await this.destroyFolder(subfolder.id, transaction)));
    }

    await folder.destroy({ transaction });
    return fileUrls;
  }

  /**
   * Get folder statistics
   */
  static async getFolderStats(folder_id: string) {
    try {
      const documentCount = await HRDocument.count({
        where: { folder_id },
      });

      const subfolderCount = await HRFolder.count({
        where: { parent_folder_id: folder_id },
      });

      return {
        folder_id,
        document_count: documentCount,
        subfolder_count: subfolderCount,
      };
    } catch (error) {
      logger.error(`Error fetching folder stats: ${error}`);
      throw error;
    }
  }
}
