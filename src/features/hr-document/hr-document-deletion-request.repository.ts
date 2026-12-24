import { Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { NotificationService } from '../notifications/notification.service';
import { HRDocumentDeletionRequest } from './hr-document-deletion-request.model';

export class HRDocumentDeletionRequestRepository {
  static async create(data: {
    documentOrFolderId: string;
    deletionType: 'DOCUMENT' | 'FOLDER';
    itemName: string;
    requestedBy: number;
    requesterComment?: string;
  }) {
    const request = await HRDocumentDeletionRequest.create(data);
    await NotificationService.notify('DOCUMENTS_AUTHORIZATION', { recordId: request.id, userId: request.requestedBy });
    return request;
  }

  static async findById(id: number) {
    return HRDocumentDeletionRequest.findByPk(id);
  }

  static async findPendingByItemId(documentOrFolderId: string) {
    return HRDocumentDeletionRequest.findOne({
      where: {
        documentOrFolderId,
        status: 'PENDING_APPROVAL',
      },
    });
  }

  static async getPendingDeletions(page = 1, rows = 25) {
    const offset = (page - 1) * rows;
    const { rows: deletions, count } = await HRDocumentDeletionRequest.findAndCountAll({
      where: { status: 'PENDING_APPROVAL' },
      include: [
        {
          association: 'requester',
          attributes: ['id', 'firstName', 'lastName', 'email'],
        },
      ],
      order: [['createdAt', 'DESC']],
      limit: rows,
      offset,
    });

    return { deletions, count, page, rows };
  }

  static async findPendingItemIds() {
    const requests = await HRDocumentDeletionRequest.findAll({
      where: { status: 'PENDING_APPROVAL' },
      attributes: ['documentOrFolderId'],
    });
    return new Set(requests.map((request) => request.documentOrFolderId));
  }

  /** Lock a pending request for a decision by someone other than its requester. */
  static async lockForReview(id: number, reviewerId: number, transaction: Transaction) {
    const request = await HRDocumentDeletionRequest.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!request) throw ApiError.notFound('Deletion request not found');
    if (request.status !== 'PENDING_APPROVAL') throw ApiError.conflict('This deletion request has already been reviewed');
    if (request.requestedBy === reviewerId) throw ApiError.forbidden('You cannot review your own deletion request');
    return request;
  }

  static async delete(id: number) {
    return HRDocumentDeletionRequest.destroy({
      where: { id },
    });
  }
}

export default HRDocumentDeletionRequestRepository;
