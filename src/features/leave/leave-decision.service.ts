import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { Leave } from './leave.model';
import { LeaveBalanceService } from './leave-balance.service';
import { calculateLeaveDays } from './leave.utils';

export class LeaveDecisionService {
  constructor(
    private readonly database: typeof db,
    private readonly leaveModel: typeof Leave,
    private readonly employeeModel: typeof Employee,
    private readonly balances: typeof LeaveBalanceService,
  ) {}

  async decide({
    id,
    action,
    comment,
    supervisorEmployeeId,
    actorUserId,
  }: {
    id: string;
    action: string;
    comment: string | null | undefined;
    supervisorEmployeeId: number | undefined;
    actorUserId?: number;
  }) {
    if (!['approved', 'rejected'].includes(action.toLowerCase())) {
      throw ApiError.badRequest('Invalid action. Must be "approved" or "rejected"');
    }

    const leave = await this.leaveModel.findByPk(id);
    if (!leave) {
      throw ApiError.notFound('Leave request not found');
    }

    if (leave.status !== 'PENDING_APPROVAL') {
      throw ApiError.badRequest('Leave request has already been processed');
    }

    const employeeRecord = await this.employeeModel.findByPk(leave.employeeId, {
      attributes: ['id', 'supervisorId', 'firstName', 'lastName'],
    });

    const isDirectSupervisor =
      supervisorEmployeeId &&
      employeeRecord &&
      employeeRecord.id !== supervisorEmployeeId &&
      employeeRecord.supervisorId === supervisorEmployeeId;
    if (!isDirectSupervisor) {
      throw ApiError.forbidden(
        "You are not authorised to approve leave for this employee. Kindly contact the employee's supervisor to approve.",
      );
    }
    const isRejected = action.toLowerCase() === 'rejected';
    const reviewerComment = isRejected ? ApprovalUtil.requireRejectionNote(comment) : (comment ?? null);
    const status = isRejected ? 'rejected' : 'approved';
    const updateData: { status: 'approved' | 'rejected'; reviewerComment: string | null; rejection_reason?: string | null } = {
      status,
      reviewerComment,
    };
    if (isRejected) {
      updateData.rejection_reason = reviewerComment;
    }

    await this.database.transaction(async (transaction) => {
      const [updated] = await this.leaveModel.update(updateData, {
        where: { id: leave.id, status: 'PENDING_APPROVAL' },
        transaction,
      });
      if (updated !== 1) {
        throw ApiError.conflict('Leave request has already been processed');
      }
      if (action.toLowerCase() === 'approved') {
        const days = calculateLeaveDays(leave.startDate, leave.endDate, leave.leave_period);
        if (!days) {
          throw ApiError.badRequest('Leave dates or period are invalid');
        }
        const year = new Date(leave.startDate).getUTCFullYear();
        const balance = await this.balances.requireAvailable({
          employeeId: leave.employeeId,
          leaveType: leave.type,
          year,
          days,
          transaction,
        });
        if (balance) {
          await balance.update(
            { usedDays: Number(balance.usedDays) + days, remainingDays: Number(balance.remainingDays) - days },
            { transaction },
          );
        }
        await this.employeeModel.update({ status: 'ON_LEAVE' }, { where: { id: leave.employeeId }, transaction });
      }
      NotificationService.notifyAfterCommit(transaction, isRejected ? 'LEAVE_REJECTED' : 'LEAVE_APPROVED', {
        leaveId: leave.id,
        requesterEmployeeId: leave.employeeId,
        submittedAt: leave.createdAt,
        actorUserId,
      });
      if (!isRejected && leave.covering_employee_id) {
        NotificationService.notifyAfterCommit(transaction, 'RELIEVER_ASSIGNED', {
          leaveId: leave.id,
          relieverEmployeeId: leave.covering_employee_id,
          onLeaveEmployeeName: `${employeeRecord?.firstName ?? ''} ${employeeRecord?.lastName ?? ''}`.trim(),
          startDate: leave.startDate,
          endDate: leave.endDate,
          actorUserId,
        });
      }
    });

    const updatedLeave = await this.leaveModel.findByPk(id, {
      include: [
        {
          model: this.employeeModel,
          as: 'employee',
          attributes: ['id', 'firstName', 'lastName'],
        },
      ],
    });

    return updatedLeave;
  }
}
