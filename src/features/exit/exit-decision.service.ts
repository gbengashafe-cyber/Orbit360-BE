import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { emailService as defaultEmailService } from '../../utils/email.service';
import { logger as defaultLogger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { Exit } from './exit.model';

type ExitDecision = {
  id: string;
  action: 'approved' | 'rejected';
  comment: string | null | undefined;
  checkerId: number | undefined;
  checkerEmployeeId?: number;
};

export class ExitDecisionService {
  constructor(
    private readonly exitModel: typeof Exit,
    private readonly employeeModel: typeof Employee,
    private readonly emailService: typeof defaultEmailService,
    private readonly logger: typeof defaultLogger,
  ) {}

  async decide({ id, action, comment, checkerId, checkerEmployeeId }: ExitDecision) {
    const reviewComment = action === 'rejected' ? ApprovalUtil.requireRejectionNote(comment) : (comment ?? null);

    const exit = await this.exitModel.findByPk(id);
    if (!exit) {
      throw ApiError.notFound('Exit request not found');
    }
    if (checkerEmployeeId !== undefined && exit.employeeId === checkerEmployeeId) {
      throw ApiError.forbidden('You cannot approve or reject your own exit request');
    }

    await exit.update({
      status: action === 'approved' ? 'approved' : 'rejected',
      finalApprovalStatus: action === 'approved' ? 'approved' : 'rejected',
      finalApprovalDate: new Date(),
      finalApprovalBy: String(checkerId || 'system'),
      finalComments: reviewComment,
    });

    const updatedExit = await this.exitModel.findByPk(id, { include: [{ model: this.employeeModel, as: 'employee' }] });

    // Send notification email to employee (non-blocking)
    setImmediate(async () => {
      try {
        if (updatedExit && action === 'approved' && updatedExit?.employee?.email) {
          await this.emailService.sendExitApprovalEmail(
            updatedExit?.employee?.email,
            updatedExit?.employee?.firstName,
            new Date(updatedExit.lastWorkingDate).toLocaleDateString(),
          );
          this.logger.info(`Exit approval email sent to ${updatedExit?.employee?.email}`);
        } else if (action === 'rejected' && updatedExit) {
          this.logger.info(`Exit rejected for employee ${updatedExit.employeeId}. Consider sending rejection email.`);
        }
      } catch (emailError) {
        this.logger.error(`Failed to send approval email: ${emailError}`);
        // Don't block the response if email fails
      }
    });

    return updatedExit;
  }

  async review({ id, action, comment, checkerId }: ExitDecision) {
    const reviewComment = action === 'rejected' ? ApprovalUtil.requireRejectionNote(comment) : (comment ?? null);

    const exit = await this.exitModel.findByPk(id);
    if (!exit) {
      throw ApiError.notFound('Exit request not found');
    }

    await exit.update({
      finalApprovalStatus: action === 'approved' ? 'cleared' : 'rejected',
      ...(action === 'rejected' ? { status: 'rejected' } : {}),
      reviewerComment: reviewComment,
      reviewerDate: new Date(),
      reviewerId: checkerId,
    });

    const updatedExit = await this.exitModel.findByPk(id, { include: [{ model: this.employeeModel, as: 'employee' }] });

    return updatedExit;
  }
}
