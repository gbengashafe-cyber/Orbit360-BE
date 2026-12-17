import { Attributes } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { DEFAULT_EMPLOYEE_INCLUDE_FIELDS, EmployeeRepository } from '../employee/employee.repository';
import { NotificationService } from '../notifications/notification.service';
import { TrainingRequest } from './training-request.model';
import { trainingRequestSchema } from './training-request.validation';

export class TrainingRequestService {
  static async createRequest(data: any, employeeId: number) {
    const validatedPayload = trainingRequestSchema.parse(data);

    const request = await TrainingRequest.create({
      ...validatedPayload,
      employeeId,
    });

    await NotificationService.notify('TRAINING_APPLIED', this.notificationPayload(request));
    await NotificationService.notify('TRAINING_SUPERVISOR_REVIEW', { recordId: request.id, employeeId });

    return request;
  }

  static async getRequests({ rows, page }) {
    const requests = await TrainingRequest.findAll({
      order: [['createdAt', 'DESC']],
      limit: rows,
      offset: (page - 1) * rows,
      include: [{ model: Employee, as: 'employee', attributes: DEFAULT_EMPLOYEE_INCLUDE_FIELDS }],
    });

    return requests;
  }

  static async getRequestsByEmployee({ employeeId, rows, page }) {
    const requests = await TrainingRequest.findAll({
      where: { employeeId },
      order: [['createdAt', 'DESC']],
      limit: rows,
      offset: (page - 1) * rows,
    });

    return requests;
  }

  static async getRequestById(requestId: string) {
    const request = await TrainingRequest.findByPk(requestId);
    if (!request) {
      throw ApiError.notFound('Training request not found');
    }
    return request;
  }

  static async supervisorApproval({
    requestId,
    supervisorId,
    supervisorEmployeeId,
    approved,
    supervisorNote,
  }: {
    requestId: string;
    supervisorId: number;
    supervisorEmployeeId: number;
    approved: boolean;
    supervisorNote?: string;
  }) {
    const request = await this.getRequestById(requestId);

    if (request.status !== 'PENDING_SUPERVISOR_APPROVAL') {
      throw ApiError.badRequest(`Request cannot be approved in ${request.status} status`);
    }

    const trainingInitiatorEmployeeRecord = await EmployeeRepository.readById(request.employeeId);

    if (trainingInitiatorEmployeeRecord?.supervisorId !== supervisorEmployeeId) {
      throw ApiError.forbidden('This request is pending supervisor approval OR HR review');
    }

    if (approved) {
      await this.persistTransition(request, 'PENDING_SUPERVISOR_APPROVAL', {
        status: 'PENDING_HR_REVIEW',
        ...(supervisorNote ? { supervisorNote } : {}),
        supervisorApprovedAt: new Date(),
        supervisorApprovedBy: supervisorId,
      });

      await NotificationService.notify('TRAINING_HR_REVIEW', {
        recordId: request.id,
        employeeId: request.employeeId,
        userId: supervisorId,
      });
    } else {
      if (!supervisorNote || supervisorNote.trim() === '') {
        throw ApiError.badRequest('Rejection reason is required');
      }

      await this.persistTransition(request, 'PENDING_SUPERVISOR_APPROVAL', {
        status: 'SUPERVISOR_REJECTED',
        supervisorNote,
        supervisorApprovedBy: supervisorId,
      });

      await NotificationService.notify('TRAINING_REJECTED', this.notificationPayload(request, supervisorId));
      void this.sendRejectionNotifications(request, 'supervisor_rejected', supervisorNote);
    }

    return request;
  }

  static async hrReview(requestId: string, hrOfficerId: number, approved: 'APPROVE' | 'REJECT', rejectionReason?: string) {
    const request = await this.getRequestById(requestId);

    if (request.status !== 'PENDING_HR_REVIEW') {
      throw ApiError.badRequest(`Request cannot be reviewed in ${request.status} status`);
    }

    if (approved === 'APPROVE') {
      await this.persistTransition(request, 'PENDING_HR_REVIEW', {
        status: 'PENDING_HR_APPROVAL',
        ...(rejectionReason ? { hrReviewerNote: rejectionReason } : {}),
        hrReviewedAt: new Date(),
        hrReviewedBy: hrOfficerId,
      });

      await NotificationService.notify('TRAINING_FINAL_APPROVAL', {
        recordId: request.id,
        employeeId: request.employeeId,
        userId: hrOfficerId,
      });
    } else {
      if (!rejectionReason || !rejectionReason.trim()) {
        throw ApiError.badRequest('Rejection reason is required');
      }

      await this.persistTransition(request, 'PENDING_HR_REVIEW', {
        status: 'HR_REJECTED',
        hrReviewerNote: rejectionReason,
        hrReviewedBy: hrOfficerId,
      });

      await NotificationService.notify('TRAINING_REJECTED', this.notificationPayload(request, hrOfficerId));
      void this.sendRejectionNotifications(request, 'hr_rejected', rejectionReason);
    }

    return request;
  }

  static async finalApproval(
    requestId: string,
    hrManagerId: number,
    hrManagerEmployeeId: number | undefined,
    approved: boolean,
    rejectionReason?: string,
  ) {
    const request = await this.getRequestById(requestId);

    if (hrManagerEmployeeId !== undefined && request.employeeId === hrManagerEmployeeId) {
      throw ApiError.forbidden('You cannot approve or reject your own training request');
    }

    if (request.status !== 'PENDING_HR_APPROVAL') {
      throw ApiError.badRequest(`Request cannot be finalized from ${request.status} status`);
    }

    if (approved) {
      await this.persistTransition(request, 'PENDING_HR_APPROVAL', {
        status: 'APPROVED',
        ...(rejectionReason ? { finalNote: rejectionReason } : {}),
        finalApprovedAt: new Date(),
        finalApprovedBy: hrManagerId,
      });

      await NotificationService.notify('TRAINING_APPROVED', this.notificationPayload(request, hrManagerId));
      await this.sendFinalApprovalNotification(request);
    } else {
      if (!rejectionReason || rejectionReason.trim() === '') {
        throw ApiError.badRequest('Rejection reason is required');
      }

      await this.persistTransition(request, 'PENDING_HR_APPROVAL', {
        status: 'REJECTED',
        finalNote: rejectionReason,
        finalApprovedBy: hrManagerId,
      });

      await NotificationService.notify('TRAINING_REJECTED', this.notificationPayload(request, hrManagerId));
      void this.sendFinalRejectionNotification(request, rejectionReason);
    }

    return request;
  }

  static async deleteRequest({ employeeId, requestId }: { employeeId: number; requestId: string }) {
    const request = await this.getRequestById(requestId);

    if (request.employeeId !== employeeId) {
      throw ApiError.forbidden('You can only delete your own requests');
    }

    if (request.status !== 'PENDING_SUPERVISOR_APPROVAL') {
      throw ApiError.badRequest('Can only delete requests awaiting supervisor approval');
    }

    return request.destroy();
  }

  private static readonly persistTransition = async (
    request: TrainingRequest,
    expectedStatus: Attributes<TrainingRequest>['status'],
    values: Partial<Attributes<TrainingRequest>>,
  ) => {
    const [updated] = await TrainingRequest.update(values, { where: { id: request.id, status: expectedStatus } });
    if (updated !== 1) {
      throw ApiError.conflict('Training request has already been processed.');
    }
    request.set(values);
  };

  private static readonly notificationPayload = (request: TrainingRequest, actorUserId?: number) => ({
    trainingRequestId: request.id,
    requesterEmployeeId: request.employeeId,
    submittedAt: request.createdAt,
    ...(actorUserId ? { actorUserId } : {}),
  });

  private static async sendRejectionNotifications(request: TrainingRequest, stage: string, reason: string) {
    try {
      // TODO: Implement email service calls
      logger.info(`[sendRejectionNotifications] Rejection notifications queued for request ${request.id} at stage ${stage}`);
    } catch (error) {
      logger.error(`Error sending rejection notifications: ${error}`);
    }
  }

  private static async sendFinalApprovalNotification(request: TrainingRequest) {
    try {
      // TODO: Send email to requester and team members
      logger.info(`[sendFinalApprovalNotification] Final approval notification queued for request ${request.id}`);
    } catch (error) {
      logger.error(`Error sending final approval notification: ${error}`);
    }
  }

  private static async sendFinalRejectionNotification(request: TrainingRequest, reason: string) {
    try {
      // TODO: Send email to requester
      logger.info(`[sendFinalRejectionNotification] Final rejection notification queued for request ${request.id}`);
    } catch (error) {
      logger.error(`Error sending final rejection notification: ${error}`);
    }
  }
}
