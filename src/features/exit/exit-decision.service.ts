import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { emailService as defaultEmailService } from '../../utils/email.service';
import { logger as defaultLogger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { Exit } from './exit.model';
import type { Sequelize } from 'sequelize';
import type { ExitAccountDeactivationService } from './exit-account-deactivation.service';
import { ExitUtil } from './exit.util';
import { lockPayrollCompanies } from '../payroll/payroll-transfer.guard';

interface ExitDecision {
  id: string;
  action: 'approved' | 'rejected';
  comment: string | null | undefined;
  checkerId: number | undefined;
  checkerEmployeeId?: number;
}

export class ExitDecisionService {
  constructor(
    private readonly exitModel: typeof Exit,
    private readonly employeeModel: typeof Employee,
    private readonly emailService: typeof defaultEmailService,
    private readonly logger: typeof defaultLogger,
    private readonly database: Sequelize,
    private readonly deactivation: ExitAccountDeactivationService,
    private readonly lockCompanies = lockPayrollCompanies,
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
    if (exit.finalApprovalStatus !== 'cleared' || ['rejected', 'withdrawn', 'approved', 'completed'].includes(exit.status)) {
      throw ApiError.badRequest('Exit request is not awaiting final approval');
    }

    const now = new Date();
    const employeeBefore =
      action === 'approved' ? await this.employeeModel.findByPk(exit.employeeId, { attributes: ['companyId'] }) : null;
    if (action === 'approved' && !employeeBefore) {
      throw ApiError.notFound('Employee not found');
    }
    const dueAt = await this.database.transaction(async (transaction) => {
      if (employeeBefore) {
        await this.lockCompanies([employeeBefore.companyId], transaction);
        const employee = await this.employeeModel.findByPk(exit.employeeId, {
          attributes: ['companyId'],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!employee || employee.companyId !== employeeBefore.companyId) {
          throw ApiError.conflict('Employee company changed; retry the exit decision.');
        }
      }
      const current = await this.exitModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (
        !current ||
        current.employeeId !== exit.employeeId ||
        current.status !== exit.status ||
        current.finalApprovalStatus !== exit.finalApprovalStatus
      ) {
        throw ApiError.conflict('Exit request changed; retry the decision.');
      }
      const dueAt = action === 'approved' ? ExitUtil.accountDeactivationTime(current.lastWorkingDate) : null;
      const [updated] = await this.exitModel.update(
        {
          status: action === 'approved' ? 'approved' : 'rejected',
          finalApprovalStatus: action === 'approved' ? 'approved' : 'rejected',
          finalApprovalDate: now,
          finalApprovalBy: String(checkerId || 'system'),
          finalComments: reviewComment,
          accountDeactivationDueAt: dueAt,
        },
        { where: { id: exit.id, status: exit.status, finalApprovalStatus: exit.finalApprovalStatus }, transaction },
      );
      if (updated !== 1) {
        throw ApiError.conflict('Exit decision already changed');
      }
      if (dueAt && dueAt <= now && (await this.deactivation.deactivateUser(exit.employeeId, transaction))) {
        await this.exitModel.update({ accountDeactivatedAt: now }, { where: { id: exit.id }, transaction });
      }
      return dueAt;
    });
    if (dueAt && dueAt > now) {
      this.deactivation.schedule(exit.id, dueAt);
    }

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

    const [updated] = await this.exitModel.update(
      {
        finalApprovalStatus: action === 'approved' ? 'cleared' : 'rejected',
        ...(action === 'rejected' ? { status: 'rejected' } : {}),
        reviewerComment: reviewComment,
        reviewerDate: new Date(),
        reviewerId: checkerId,
      },
      { where: { id: exit.id, status: exit.status, finalApprovalStatus: exit.finalApprovalStatus } },
    );
    if (updated !== 1) {
      throw ApiError.conflict('Exit review already changed');
    }

    const updatedExit = await this.exitModel.findByPk(id, { include: [{ model: this.employeeModel, as: 'employee' }] });

    return updatedExit;
  }
}
