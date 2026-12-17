import { NextFunction, Request, Response } from 'express';
import { Op } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { leaveAccessService } from './leave-access.provider';
import { LeaveBalance } from './leave-balance.model';
import { LeaveBalanceService } from './leave-balance.service';
import { leaveDecisionService } from './leave-decision.provider';
import { leaveDocumentService } from './leave-document.provider';
import { LeaveType } from './leave-type.model';
import { Leave } from './leave.model';
import { calculateLeaveDays, validateLeaveDates } from './leave.utils';

export class LeaveController {
  static async create(req: Request, res: Response) {
    const {
      startDate,
      endDate,
      type,
      reason,
      leavePeriod,
      selectedSupervisorId,
      coveringEmployeeId,
      handoverNotes,
      emergencyContact,
      alternativeEmail,
    } = req.body;

    const user = req.user;

    if (!user) {
      throw ApiError.unauthenticated('User not authenticated');
    }

    // Get employee record for current user
    const employee = await Employee.findOne({
      where: { email: user.email },
    });

    if (!employee) {
      throw ApiError.badRequest('Employee record not found for this user');
    }

    // Validate leave dates
    const dateError = validateLeaveDates(startDate, endDate);
    if (dateError) {
      throw ApiError.badRequest(dateError);
    }

    // Calculate working days (excluding weekends)
    const workingDays = calculateLeaveDays(startDate, endDate, leavePeriod);
    if (!workingDays) {
      throw ApiError.badRequest('Select working dates; half-day leave must be on one working date');
    }
    const year = new Date(startDate).getUTCFullYear();
    const documents = await leaveDocumentService.store((req as any).files || []);
    let leave: Leave;
    let leaveBalance: LeaveBalance | null;
    try {
      const result = await db.transaction(async (transaction) => {
        const balance = await LeaveBalanceService.requireAvailable({
          employeeId: employee.id,
          leaveType: type,
          year,
          days: workingDays,
          transaction,
        });
        const created = await Leave.create(
          {
            employeeId: employee.id,
            startDate,
            endDate,
            type,
            reason,
            leave_period: leavePeriod,
            selected_supervisor_id: selectedSupervisorId,
            covering_employee_id: coveringEmployeeId,
            handover_notes: handoverNotes,
            emergency_contact: emergencyContact,
            alternative_email: alternativeEmail,
            supporting_documents: documents.supporting.length ? JSON.stringify(documents.supporting) : null,
            handover_documents: documents.handover.length ? JSON.stringify(documents.handover) : null,
            status: 'PENDING_APPROVAL',
          },
          { transaction },
        );
        return { created, balance };
      });
      leave = result.created;
      leaveBalance = result.balance;
    } catch (error) {
      await leaveDocumentService.remove([...documents.supporting, ...documents.handover]);
      throw error;
    }

    await NotificationService.notify('LEAVE_APPLIED', {
      leaveId: leave.id,
      requesterEmployeeId: employee.id,
      submittedAt: leave.createdAt,
      actorUserId: user.id,
    });
    await NotificationService.notify('LEAVE_REVIEW', { recordId: leave.id, employeeId: employee.id });

    const createdLeave = await Leave.findByPk(leave.id, {
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: ['id', 'firstName', 'lastName'],
        },
      ],
    });

    // Get leave balance for this employee and leave type
    res.status(201).json(
      apiResponse({
        data: createdLeave,
        message: 'Leave request created successfully',
        leaveInfo: {
          calculatedDays: workingDays,
          allocatedDays: leaveBalance?.totalDays ?? null,
          remainingDays: leaveBalance ? Number(leaveBalance.remainingDays) - workingDays : null,
        },
      }),
    );
  }

  static async calculateLeaveDays(req: Request, res: Response) {
    const { employeeId, startDate, endDate, type, leavePeriod } = req.body;
    await leaveAccessService.assertCanReadEmployee({ actor: req.user, employeeId });

    // Validate leave dates
    const dateError = validateLeaveDates(startDate, endDate);
    if (dateError) {
      throw ApiError.badRequest(dateError);
    }

    // Calculate working days (excluding weekends)
    const workingDays = calculateLeaveDays(startDate, endDate, leavePeriod);
    if (!workingDays) {
      throw ApiError.badRequest('Select working dates; half-day leave must be on one working date');
    }

    // Get leave balance for this employee and leave type
    const leaveBalance = await LeaveBalance.findOne({
      where: { employeeId, leaveType: type, year: new Date(startDate).getUTCFullYear() },
    });

    res.json(
      apiResponse({
        message: 'Leave days calculated successfully',
        data: {
          calculatedDays: workingDays,
          allocatedDays: leaveBalance?.totalDays ?? null,
          usedDays: leaveBalance?.usedDays ?? null,
          remainingDays: leaveBalance ? Number(leaveBalance.remainingDays) - workingDays : null,
          startDate,
          endDate,
          leaveType: type,
        },
      }),
    );
  }

  static async getAll(req: Request, res: Response) {
    const { page, rows } = req.pagination;
    const offset = (page - 1) * rows;
    const { count, rows: leaves } = await Leave.findAndCountAll({
      attributes: [
        'id',
        'employeeId',
        'startDate',
        'endDate',
        'type',
        'status',
        'reason',
        'leave_period',
        'selected_supervisor_id',
        'covering_employee_id',
        'handover_notes',
        'emergency_contact',
        'alternative_email',
        'rejection_reason',
        'reviewerComment',
        'supporting_documents',
        'handover_documents',
        'createdAt',
        'updatedAt',
      ],
      limit: rows,
      offset,
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: ['id', 'firstName', 'lastName', 'supervisorId'],
          where: leaveAccessService.getEmployeeFilter(req.user),
          required: true,
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    res.json(
      apiResponse({
        data: leaves,
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async getByEmployee(req: Request, res: Response) {
    const { employeeId } = req.params;
    await leaveAccessService.assertCanReadEmployee({ actor: req.user, employeeId });
    const { page, rows } = req.pagination;
    const offset = (page - 1) * rows;

    const { count, rows: leaves } = await Leave.findAndCountAll({
      where: { employeeId },
      attributes: [
        'id',
        'employeeId',
        'startDate',
        'endDate',
        'type',
        'status',
        'reason',
        'leave_period',
        'selected_supervisor_id',
        'covering_employee_id',
        'handover_notes',
        'emergency_contact',
        'alternative_email',
        'rejection_reason',
        'reviewerComment',
        'supporting_documents',
        'handover_documents',
        'createdAt',
        'updatedAt',
      ],
      limit: rows,
      offset,
      order: [['createdAt', 'DESC']],
    });

    res.json(
      apiResponse({
        data: leaves,
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async getById(req: Request, res: Response) {
    const { id } = req.params;
    const leave = await Leave.findByPk(id, {
      attributes: [
        'id',
        'employeeId',
        'startDate',
        'endDate',
        'type',
        'status',
        'reason',
        'leave_period',
        'selected_supervisor_id',
        'covering_employee_id',
        'handover_notes',
        'emergency_contact',
        'alternative_email',
        'rejection_reason',
        'reviewerComment',
        'supporting_documents',
        'handover_documents',
        'createdAt',
        'updatedAt',
      ],
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: ['id', 'firstName', 'lastName', 'supervisorId'],
          where: leaveAccessService.getEmployeeFilter(req.user),
          required: true,
        },
      ],
    });

    if (!leave) {
      throw ApiError.notFound('Leave request not found');
    }
    res.json(apiResponse({ data: leave }));
  }

  static async getLeaveBalance(req: Request, res: Response) {
    const { employeeId } = req.params;
    await leaveAccessService.assertCanReadEmployee({ actor: req.user, employeeId });
    const year = req.query.year
      ? Number(req.query.year)
      : Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric' }).format(new Date()));

    const balances = await LeaveBalance.findAll({
      where: { employeeId, year },
      order: [['leaveType', 'ASC']],
    });

    res.json(apiResponse({ data: balances }));
  }

  static async downloadDocument(req: Request, res: Response, next: NextFunction) {
    const leave = await Leave.findByPk(req.params.id, {
      attributes: ['employeeId', 'supporting_documents', 'handover_documents'],
    });
    if (!leave) {
      throw ApiError.notFound('Leave request not found');
    }
    await leaveAccessService.assertCanReadEmployee({ actor: req.user, employeeId: leave.employeeId });
    const documents = [
      ...leaveDocumentService.parse(leave.supporting_documents),
      ...leaveDocumentService.parse(leave.handover_documents),
    ];
    const document = await leaveDocumentService.find({ id: String(req.params.documentId), documents });
    return res.download(document.filePath, document.name, (error) => {
      if (error) {
        next(error);
      }
    });
  }

  static async getLeaveTypes(req: Request, res: Response) {
    const leaveTypes = await LeaveType.findAll({
      where: { isActive: true },
      order: [['name', 'ASC']],
    });

    res.json(apiResponse({ data: leaveTypes }));
  }

  static async approve(req: Request, res: Response) {
    return LeaveController.decide(req, res, 'approved', ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async reject(req: Request, res: Response) {
    return LeaveController.decide(req, res, 'rejected', ApprovalUtil.parseComment(req.body, 'REJECTED'));
  }

  private static async decide(req: Request, res: Response, action: string, comment: string | null | undefined) {
    const { id } = req.params;

    const updatedLeave = await leaveDecisionService.decide({
      id,
      action,
      comment,
      supervisorEmployeeId: req.user?.employeeRecord?.id,
      actorUserId: req.user?.id,
    });

    res.json(apiResponse({ data: updatedLeave, message: `Leave request ${action}` }));
  }

  static async cancel(req: Request, res: Response) {
    const { id } = req.params;

    if (!req.user?.id) {
      throw ApiError.unauthenticated('User not authenticated');
    }

    const leave = await Leave.findByPk(id);
    if (!leave) {
      throw ApiError.notFound('Leave request not found');
    }

    leaveAccessService.assertCanCancel({ actor: req.user, employeeId: leave.employeeId });

    if (leave.status === 'approved') {
      throw ApiError.badRequest('Cannot cancel an approved leave request');
    }

    const deleted = await Leave.destroy({
      where: {
        id: leave.id,
        employeeId: leave.employeeId,
        status: { [Op.ne]: 'approved' },
      },
    });
    if (deleted !== 1) {
      throw ApiError.conflict('Leave request is no longer eligible for cancellation');
    }

    await NotificationService.notify('LEAVE_CANCELLED', {
      leaveId: leave.id,
      requesterEmployeeId: leave.employeeId,
      submittedAt: leave.createdAt,
      actorUserId: req.user.id,
    });

    await leaveDocumentService.remove([
      ...leaveDocumentService.parse(leave.supporting_documents),
      ...leaveDocumentService.parse(leave.handover_documents),
    ]);

    res.json(apiResponse({ data: {}, message: 'Leave request cancelled successfully' }));
  }
}
