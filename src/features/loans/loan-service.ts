import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { WhereOptions } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { NotificationService } from '../notifications/notification.service';
import { Loan } from './loan.model';
import { LoanRepository } from './loan.repository';

type ApprovalProps = {
  loanId: number;
  approverId: number;
  userEmployeeId: number;
  approverNote: string;
};

type ReviewProps = {
  loanId: number;
  employeeId: number;
  payload: { reviewerDecision: string; reviewerNote: string };
  reviewerId: number;
};

export class LoanService {
  static readonly editLoan = async (id: number, data: any) => {
    const loan = await LoanRepository.readById(id);

    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }

    if (['PENDING_APPROVAL', 'PENDING_DISBURSEMENT', 'PAID_OFF', 'REJECTED'].includes(loan.status)) {
      throw ApiError.badRequest(`Cannot modify loan in ${loan.status} state.`);
    }

    await db.transaction(async (transaction) => await LoanRepository.update(Number(id), data, { transaction }));

    const updatedLoan = await LoanRepository.readById(id);

    return updatedLoan;
  };

  static readonly reviewLoanRequest = async ({ employeeId, loanId, reviewerId, payload }: ReviewProps) => {
    const loanRecord = await LoanRepository.readById(loanId);

    if (!loanRecord) {
      throw ApiError.notFound('Loan not found');
    }

    if (loanRecord.status.toUpperCase() !== 'PENDING_REVIEW') {
      throw ApiError.badRequest('This loan is not pending review');
    }

    const isLoanOwner = loanRecord.employeeId === employeeId;
    if (isLoanOwner) {
      throw ApiError.forbidden('You cannot review/approve your own loan request');
    }

    const newNextStep = payload.reviewerDecision.toUpperCase() === 'APPROVE' ? 'ACTIVE' : 'REJECTED';

    await db.transaction(async (transaction) => {
      const [updated] = await Loan.update(
        { status: 'PENDING_APPROVAL', nextStep: newNextStep, reviewedBy: reviewerId, ...payload },
        { where: { id: loanRecord.id, status: 'PENDING_REVIEW' }, transaction },
      );
      if (updated !== 1) throw ApiError.conflict('This loan is no longer pending review.');

      const audit = await AuditLog.create(
        {
          entity: 'Loan',
          entityId: String(loanRecord.id),
          userId: reviewerId,
          action: 'UPDATE',
          description: `REVIEWED LOAN REQUEST. Reviewer decision: ${payload.reviewerDecision}`,
        },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, 'LOAN_AUTHORIZATION', {
        recordId: loanRecord.id,
        employeeId: loanRecord.employeeId,
        userId: reviewerId,
        occurrence: audit.id,
      });
    });
  };

  private static readonly checkApproval = ({ loan, userEmployeeId, approverId }) => {
    if (loan.employeeId === userEmployeeId) {
      throw ApiError.badRequest('You cannot approve/reject your own loan');
    }

    if (loan.reviewedBy === approverId) {
      throw ApiError.badRequest('Maker-Checker violation: You cannot approve/reject a loan you reviewed.');
    }

    if (loan.status !== 'PENDING_APPROVAL') {
      throw ApiError.badRequest(`This loan is not pending approval`);
    }
  };

  static readonly approveLoanReview = async ({ loanId, approverId, userEmployeeId, approverNote }: ApprovalProps) => {
    const loan = await LoanRepository.readById(loanId);

    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }

    this.checkApproval({ loan, userEmployeeId, approverId });

    const status = loan.reviewerDecision.toUpperCase() === 'APPROVE' ? 'PENDING_DISBURSEMENT' : 'REJECTED';
    const nextStep = status === 'PENDING_DISBURSEMENT' ? 'ACTIVE' : loan.nextStep;

    await db.transaction(async (transaction) => {
      const [updated] = await Loan.update(
        {
          status,
          approvedBy: approverId,
          approvedDate: new Date(),
          nextStep,
          approverNote,
        },
        { where: { id: loan.id, status: 'PENDING_APPROVAL' }, transaction },
      );
      if (updated !== 1) throw ApiError.conflict('This loan is no longer pending approval.');

      await AuditLog.create(
        {
          entity: 'Loan',
          entityId: String(loan.id),
          userId: approverId,
          action: 'UPDATE',
          description: `APPROVED LOAN REVIEW. Reviewer decision: ${loan.reviewerDecision}`,
        },
        { transaction },
      );

      const eventType = status === 'PENDING_DISBURSEMENT' ? 'LOAN_APPROVED' : 'LOAN_REJECTED';
      NotificationService.notifyAfterCommit(transaction, eventType, {
        loanId: loan.id,
        requesterEmployeeId: loan.employeeId,
        submittedAt: loan.createdAt,
        actorUserId: approverId,
      });
    });
  };

  static readonly rejectLoanReview = async ({ loanId, approverId, approverNote, userEmployeeId }: ApprovalProps) => {
    const loan = await LoanRepository.readById(loanId);

    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }

    this.checkApproval({ loan, userEmployeeId, approverId });

    await db.transaction(async (transaction) => {
      const [updated] = await Loan.update(
        {
          status: 'PENDING_REVIEW',
          nextStep: 'PENDING_APPROVAL',
          approvedBy: approverId,
          approvedDate: new Date(),
          approverNote,
        },
        { where: { id: loan.id, status: 'PENDING_APPROVAL' }, transaction },
      );
      if (updated !== 1) throw ApiError.conflict('This loan is no longer pending approval.');

      const audit = await AuditLog.create(
        {
          entity: 'Loan',
          entityId: String(loan.id),
          userId: approverId,
          action: 'UPDATE',
          description: `REJECTED LOAN REVIEW. Reviewer decision: ${loan.reviewerDecision}`,
        },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, 'LOAN_REVIEW', {
        recordId: loan.id,
        employeeId: loan.employeeId,
        occurrence: audit.id,
      });
    });
  };

  static readonly getLoans = async ({ page, rows, status, employeeId, employeeWhere = {} }) => {
    const filters: any = {};

    if (status) filters.status = status;
    if (employeeId) filters.employeeId = employeeId;

    return await LoanRepository.read({ page, rows, filters, employeeWhere: employeeWhere as WhereOptions });
  };

  static readonly updateStatus = async (id: number, status: string, approverId: number) => {
    const updateData: any = { status };

    if (status === 'ACTIVE') {
      updateData.approvedBy = approverId;
      updateData.approvedDate = new Date();
      updateData.nextStep = 'PAID_OFF';
    }

    return await db.transaction(async (transaction) => {
      return LoanRepository.update(id, updateData, { transaction });
    });
  };
}
