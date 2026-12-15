import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { ApiResponse } from '../../utils/api-response';
import { emailService } from '../../utils/email.service';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { User } from '../users/user.model';
import { Exit } from './exit.model';
import { exitIdParamSchema } from './exit.validators';
import { exitDecisionService } from './exit-decision.provider';

export class ExitController {
  private static readonly notifyTerminalTransition = async (
    exit: Exit,
    previousStatus: Exit['status'],
    previousFinalApprovalStatus: Exit['finalApprovalStatus'],
    actorUserId?: number,
  ) => {
    const statusChanged = previousStatus !== exit.status;
    const approvalChanged = previousFinalApprovalStatus !== exit.finalApprovalStatus;
    let eventType: 'EXIT_APPROVED' | 'EXIT_REJECTED' | 'EXIT_COMPLETED' | null = null;

    if (statusChanged && exit.status === 'completed') eventType = 'EXIT_COMPLETED';
    else if ((statusChanged && exit.status === 'approved') || (approvalChanged && exit.finalApprovalStatus === 'approved')) {
      eventType = 'EXIT_APPROVED';
    } else if ((statusChanged && exit.status === 'rejected') || (approvalChanged && exit.finalApprovalStatus === 'rejected')) {
      eventType = 'EXIT_REJECTED';
    }

    if (eventType) {
      await NotificationService.notify(eventType, {
        exitId: exit.id,
        requesterEmployeeId: exit.employeeId,
        lastWorkingDate: exit.lastWorkingDate,
        actorUserId,
      });
    }
  };

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const exitData = {
        ...req.body,
        status: 'submitted' as const,
        finalApprovalStatus: 'pending' as const,
        finalApprovalDate: null,
        finalApprovalBy: null,
        finalComments: null,
        accountDeactivationDueAt: null,
        accountDeactivatedAt: null,
        reviewerId: null,
        reviewerDate: null,
        reviewerComment: null,
      };

      const exit = await Exit.create(exitData);

      if (exit.status === 'submitted') {
        await NotificationService.notify('EXIT_APPLIED', {
          exitId: exit.id,
          requesterEmployeeId: exit.employeeId,
          lastWorkingDate: exit.lastWorkingDate,
          actorUserId: req.user?.id,
        });
        await NotificationService.notify('EXIT_REVIEW', { recordId: exit.id, employeeId: exit.employeeId, userId: req.user?.id });
      }

      // Send notification emails (non-blocking)
      setImmediate(async () => {
        try {
          // Get all HR admin users
          const hrAdmins = await User.findAll({
            where: { profileType: 'ADMIN', permissionSet: 'USER_ADMIN' },
            attributes: ['email', 'firstName', 'lastName'],
          });

          const hrEmails = hrAdmins.map((admin) => admin.email);

          if (hrEmails.length > 0) {
            await emailService.sendExitSubmissionEmail(
              hrEmails,
              exitData.employeeName,
              new Date(exitData.lastWorkingDate).toLocaleDateString(),
            );
            logger.info(`Exit submission email sent to ${hrEmails.length} HR admin(s)`);
          } else {
            logger.warn('No HR admins found to send exit notification');
          }
        } catch (emailError) {
          logger.error(`Failed to send exit notification emails: ${emailError}`);
          // Don't block the response if email fails
        }
      });

      res.status(201).json(
        ApiResponse({
          data: exit,
          message: 'Exit request created successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error creating exit: ${error}`);
      next(error);
    }
  }

  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page, rows } = req.pagination;
      const offset = (page - 1) * rows;

      const { count, rows: exits } = await Exit.findAndCountAll({
        limit: rows,
        offset,
        order: [['createdAt', 'DESC']],
      });

      res.json(
        ApiResponse({
          data: exits,
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching exits: ${error}`);
      next(error);
    }
  }

  static async getByEmployee(req: Request, res: Response, next: NextFunction) {
    try {
      const { employeeId } = req.params;
      const { page = 1, rows = 10 } = req.query;
      const pageNum = parseInt(String(page), 10) || 1;
      const rowNum = parseInt(String(rows), 10) || 10;
      const offset = (pageNum - 1) * rowNum;

      const { count, rows: exits } = await Exit.findAndCountAll({
        where: { employeeId },
        limit: rowNum,
        offset,
        order: [['createdAt', 'DESC']],
      });

      res.json(
        ApiResponse({
          data: exits,
          pagination: {
            total: count,
            page: pageNum,
            rows: rowNum,
            pages: Math.ceil(count / rowNum),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching employee exits: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const exit = await Exit.findByPk(id);

      if (!exit) {
        throw ApiError.notFound('Exit request not found');
      }

      res.json(ApiResponse({ data: exit }));
    } catch (error) {
      logger.error(`Error fetching exit: ${error}`);
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const exit = await Exit.findByPk(id);

      if (!exit) {
        throw ApiError.notFound('Exit request not found');
      }

      const protectedFields = [
        'reviewerComment',
        'reviewerComments',
        'reviewerId',
        'reviewerDate',
        'finalComments',
        'finalApprovalStatus',
        'finalApprovalDate',
        'finalApprovalBy',
        'accountDeactivationDueAt',
        'accountDeactivatedAt',
      ];
      const changesDecision = ['approved', 'rejected'].includes(String(req.body.status || '').toLowerCase());
      const changesReviewFields = protectedFields.some((field) => Object.prototype.hasOwnProperty.call(req.body, field));
      if (changesDecision || changesReviewFields)
        throw ApiError.badRequest('Use the review or approval endpoints to record a decision');
      if (exit.finalApprovalStatus === 'approved' && ('lastWorkingDate' in req.body || 'employeeId' in req.body)) {
        throw ApiError.badRequest('An approved exit date or employee cannot be changed directly');
      }
      const previousStatus = exit.status;
      const previousFinalApprovalStatus = exit.finalApprovalStatus;
      await exit.update(req.body);
      await ExitController.notifyTerminalTransition(exit, previousStatus, previousFinalApprovalStatus, req.user?.id);
      const updatedExit = await Exit.findByPk(id);

      res.json(
        ApiResponse({
          data: updatedExit,
          message: 'Exit request updated successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error updating exit: ${error}`);
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const exit = await Exit.findByPk(id);

      if (!exit) {
        throw ApiError.notFound('Exit request not found');
      }

      await exit.destroy();

      res.json(
        ApiResponse({
          data: { id },
          message: 'Exit request deleted successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error deleting exit: ${error}`);
      next(error);
    }
  }

  static async approve(req: Request, res: Response) {
    return ExitController.finalDecision(req, res, 'approved', ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async reject(req: Request, res: Response) {
    return ExitController.finalDecision(req, res, 'rejected', ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async finalDecision(
    req: Request,
    res: Response,
    action: 'approved' | 'rejected',
    comment: string | null | undefined,
  ) {
    const { id } = req.params;
    const previous = await Exit.findByPk(id);
    const previousStatus = previous?.status;
    const previousFinalApprovalStatus = previous?.finalApprovalStatus;
    const updatedExit = await exitDecisionService.decide({
      id,
      action,
      comment,
      checkerId: req.user?.id,
      checkerEmployeeId: req.user?.employeeRecord?.id,
    });
    if (previousStatus && previousFinalApprovalStatus && updatedExit) {
      await ExitController.notifyTerminalTransition(updatedExit, previousStatus, previousFinalApprovalStatus, req.user?.id);
    }

    res.json(
      ApiResponse({
        data: updatedExit,
        message: `Exit request ${action}`,
      }),
    );
  }

  static async approveReview(req: Request, res: Response) {
    return ExitController.reviewDecision(req, res, 'approved', ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async rejectReview(req: Request, res: Response) {
    return ExitController.reviewDecision(req, res, 'rejected', ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async reviewDecision(
    req: Request,
    res: Response,
    action: 'approved' | 'rejected',
    comment: string | null | undefined,
  ) {
    const { id } = exitIdParamSchema.parse(req.params);
    const previous = await Exit.findByPk(id);
    const previousStatus = previous?.status;
    const previousFinalApprovalStatus = previous?.finalApprovalStatus;
    const updatedExit = await exitDecisionService.review({ id, action, comment, checkerId: req.user?.id });
    if (updatedExit && action === 'approved') {
      await NotificationService.notify('EXIT_AUTHORIZATION', {
        recordId: updatedExit.id,
        employeeId: updatedExit.employeeId,
        userId: req.user?.id,
      });
    }
    if (previousStatus && previousFinalApprovalStatus && updatedExit) {
      await ExitController.notifyTerminalTransition(updatedExit, previousStatus, previousFinalApprovalStatus, req.user?.id);
    }

    res.json(
      ApiResponse({
        data: updatedExit,
        message: `Exit request ${action}`,
      }),
    );
  }
}
