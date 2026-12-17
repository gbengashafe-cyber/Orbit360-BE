import { Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
import { Employee } from '../employee/employee.model';
import { TrainingRequestService } from './training-request.service';
import { assertEmployeeInHrScope, hrEmployeeWhere } from '../../dashboard/hr-dashboard/hr-workflow-scope';

export class TrainingRequestController {
  static async submitRequest(req: Request, res: Response) {
    const employeeId = req.user?.employeeRecord?.id;

    if (!employeeId) {
      throw new Error('Employee ID is required');
    }

    const request = await TrainingRequestService.createRequest(req.body, employeeId);

    return res.status(201).json(
      apiResponse({
        data: request,
        message: 'Training request submitted successfully. It is now pending supervisor approval.',
      }),
    );
  }

  static async getRequests(req: Request, res: Response) {
    const { page, rows } = req.pagination;

    const requests = await TrainingRequestService.getRequests({
      page,
      rows,
      employeeWhere: await hrEmployeeWhere(req.user!.id),
    });

    return res.json(
      apiResponse({
        data: requests,
        message: 'Training requests fetched successfully',
      }),
    );
  }

  static async getRequestById(req: Request, res: Response) {
    const { id } = req.params;

    const request = await TrainingRequestService.getRequestById(id);
    const subject = await Employee.findByPk(request.employeeId, { attributes: ['supervisorId'] });
    const employeeId = req.user?.employeeRecord?.id;
    const permissions = req.user?.permissions ?? [];
    const canRead =
      employeeId === request.employeeId ||
      employeeId === subject?.supervisorId ||
      permissions.includes('MANAGE_TRAINING_REQUESTS') ||
      permissions.includes('APPROVE_TRAINING_REQUESTS');
    if (!canRead) {
      throw ApiError.notFound('Training request not found');
    }
    if (permissions.includes('MANAGE_TRAINING_REQUESTS') || permissions.includes('APPROVE_TRAINING_REQUESTS')) {
      await assertEmployeeInHrScope(req.user!.id, request.employeeId);
    }

    return res.json(
      apiResponse({
        data: request,
        message: 'Training request fetched successfully',
      }),
    );
  }

  static async approveSupervisor(req: Request, res: Response) {
    return TrainingRequestController.supervisorDecision(req, res, true, ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async rejectSupervisor(req: Request, res: Response) {
    return TrainingRequestController.supervisorDecision(req, res, false, ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async supervisorDecision(req: Request, res: Response, approved: boolean, supervisorNote: string | null) {
    const { id } = req.params;
    const supervisorId = req.user?.id;
    const supervisorEmployeeId = req.user?.employeeRecord?.id;

    if (!supervisorId || !supervisorEmployeeId) {
      throw ApiError.unauthenticated('Supervisor ID is required');
    }

    const request = await TrainingRequestService.supervisorApproval({
      requestId: id,
      supervisorEmployeeId,
      supervisorId,
      approved,
      supervisorNote: supervisorNote ?? undefined,
    });

    const message = approved
      ? 'Training request approved by supervisor. Moving to HR review.'
      : `Training request rejected by supervisor`;

    return res.json(
      apiResponse({
        data: request,
        message,
      }),
    );
  }

  static async approveHr(req: Request, res: Response) {
    return TrainingRequestController.hrDecision(req, res, 'APPROVE', ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async rejectHr(req: Request, res: Response) {
    return TrainingRequestController.hrDecision(req, res, 'REJECT', ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async hrDecision(
    req: Request,
    res: Response,
    reviewerDecision: 'APPROVE' | 'REJECT',
    hrReviewerNote: string | null,
  ) {
    const { id } = req.params;
    if (hrReviewerNote && hrReviewerNote.length > 300) {
      throw ApiError.badRequest('Only 300 characters are allowed for notes');
    }
    const hrOfficerId = req.user?.id;

    if (!hrOfficerId) {
      throw new Error('HR Officer ID is required');
    }

    const pending = await TrainingRequestService.getRequestById(id);
    await assertEmployeeInHrScope(hrOfficerId, pending.employeeId);

    const request = await TrainingRequestService.hrReview(id, hrOfficerId, reviewerDecision, hrReviewerNote ?? undefined);

    return res.json(
      apiResponse({
        data: request,
        message: 'Training request reviewed by HR.',
      }),
    );
  }

  static async approveFinal(req: Request, res: Response) {
    return TrainingRequestController.finalDecision(req, res, true, ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async rejectFinal(req: Request, res: Response) {
    return TrainingRequestController.finalDecision(req, res, false, ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async finalDecision(req: Request, res: Response, approved: boolean, finalNote: string | null) {
    const { id } = req.params;
    const hrManagerId = req.user?.id;

    if (!hrManagerId) {
      throw new Error('HR Manager ID is required');
    }

    const pending = await TrainingRequestService.getRequestById(id);
    await assertEmployeeInHrScope(hrManagerId, pending.employeeId);

    const request = await TrainingRequestService.finalApproval(
      id,
      hrManagerId,
      req.user?.employeeRecord?.id,
      approved,
      finalNote ?? undefined,
    );

    const message = approved
      ? 'Training request approved. Employee will be notified.'
      : `Training request rejected. Reason: ${finalNote}`;

    return res.json(
      apiResponse({
        data: request,
        message,
      }),
    );
  }

  static async deleteRequest(req: Request, res: Response) {
    const { id } = req.params;
    const employeeId = req.user?.employeeRecord?.id;

    if (!employeeId) {
      throw ApiError.unauthenticated('employee ID not found');
    }

    await TrainingRequestService.deleteRequest({ employeeId, requestId: id });

    return res.json(
      apiResponse({
        data: {},
        message: 'Training request deleted successfully',
      }),
    );
  }
}
