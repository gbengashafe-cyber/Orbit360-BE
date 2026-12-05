import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { Employee } from '../employee/employee.model';
import { Leave } from './leave.model';

export class LeaveDecisionService {
  constructor(
    private readonly database: typeof db,
    private readonly leaveModel: typeof Leave,
    private readonly employeeModel: typeof Employee,
  ) {}

  async decide({
    id,
    action,
    comment,
    supervisorEmployeeId,
  }: {
    id: string;
    action: string;
    comment: string | null | undefined;
    supervisorEmployeeId: number | undefined;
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

    const employeeRecord = await this.employeeModel.findByPk(leave.employeeId, { attributes: ['id', 'supervisorId'] });

    if (employeeRecord?.supervisorId !== supervisorEmployeeId) {
      throw ApiError.forbidden(
        'You are no authorised to approve leave for this employee. Kindly contact the employee to approve.',
      );
    }
    const isRejected = action.toLowerCase() === 'rejected';
    const reviewerComment = isRejected ? ApprovalUtil.requireRejectionNote(comment) : (comment ?? null);
    const status = isRejected ? 'rejected' : 'approved';
    const updateData: { status: 'approved' | 'rejected'; reviewerComment: string | null; rejection_reason?: string | null } = {
      status,
      reviewerComment,
    };
    if (isRejected) updateData.rejection_reason = reviewerComment;

    await this.database.transaction(async (transaction) => {
      await leave.update(updateData, { transaction });
      if (action.toLowerCase() === 'approved') {
        await this.employeeModel.update({ status: 'ON_LEAVE' }, { where: { id: leave.employeeId }, transaction });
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
