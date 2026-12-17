import { AuditLog } from '../../audit-log/audit-log.model';
import Decimal from 'decimal.js';
import { db } from '../../db';
import { WhereOptions } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { NotificationService } from '../notifications/notification.service';
import { ApprovalUtil } from '../../utils/approval.util';
import { LoanEventRequest } from './loan-event-request.model';
import { Employee } from '../employee/employee.model';
import { lockPayrollCompanies } from '../payroll/payroll-transfer.guard';
import { Loan } from './loan.model';
import { LoanRepository } from './loan.repository';

interface ApprovalProps {
  loanId: number;
  approverId: number;
  userEmployeeId: number;
  approverNote: string;
}

interface ReviewProps {
  loanId: number;
  employeeId: number;
  payload: { reviewerDecision: string; reviewerNote: string };
  reviewerId: number;
}

export class LoanService {
  static readonly requestEvent = async ({
    loanId,
    requesterId,
    eventType,
    effectiveDate,
  }: {
    loanId: number;
    requesterId: number;
    eventType: 'DISBURSEMENT' | 'PAYOFF';
    effectiveDate: string;
  }) => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (effectiveDate > today) {
      throw ApiError.badRequest('The effective date cannot be in the future.');
    }
    return db.transaction(async (transaction) => {
      const loan = await Loan.findByPk(loanId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!loan) {
        throw ApiError.notFound('Loan not found');
      }
      const requiredStatus = eventType === 'DISBURSEMENT' ? 'PENDING_DISBURSEMENT' : 'ACTIVE';
      if (loan.status !== requiredStatus) {
        throw ApiError.conflict(`Loan must be ${requiredStatus} for this request.`);
      }
      if (eventType === 'PAYOFF' && (!loan.disbursementDate || effectiveDate < loan.disbursementDate)) {
        throw ApiError.badRequest('Payoff must not precede the recorded disbursement date.');
      }
      if (await LoanEventRequest.findOne({ where: { loanId, status: 'PENDING_APPROVAL' }, transaction })) {
        throw ApiError.conflict('A loan event request is already pending.');
      }
      const request = await LoanEventRequest.create(
        { loanId, requestedBy: requesterId, eventType, effectiveDate },
        { transaction },
      );
      const audit = await AuditLog.create(
        {
          entity: 'Loan',
          entityId: String(loanId),
          userId: requesterId,
          action: 'UPDATE',
          description: `Requested ${eventType.toLowerCase()} effective ${effectiveDate}`,
        },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, 'LOAN_AUTHORIZATION', {
        recordId: loanId,
        employeeId: loan.employeeId,
        userId: requesterId,
        occurrence: audit.id,
      });
      return request;
    });
  };

  static readonly decideEvent = async ({
    loanId,
    requestId,
    checkerId,
    checkerEmployeeId,
    approved,
    comment,
  }: {
    loanId: number;
    requestId: number;
    checkerId: number;
    checkerEmployeeId: number;
    approved: boolean;
    comment: string | null;
  }) => {
    const note = approved ? comment : ApprovalUtil.requireRejectionNote(comment);
    return db.transaction(async (transaction) => {
      const before = await Loan.findByPk(loanId, { attributes: ['employeeId'], transaction });
      if (!before) {
        throw ApiError.notFound('Loan not found');
      }
      const employeeBefore = await Employee.findByPk(before.employeeId, { attributes: ['companyId'], transaction });
      if (!employeeBefore) {
        throw ApiError.notFound('Employee not found');
      }
      await lockPayrollCompanies([employeeBefore.companyId], transaction);
      const employee = await Employee.findByPk(before.employeeId, {
        attributes: ['companyId'],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!employee || employee.companyId !== employeeBefore.companyId) {
        throw ApiError.conflict('Employee company changed; retry the decision.');
      }
      const loan = await Loan.findByPk(loanId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!loan) {
        throw ApiError.notFound('Loan not found');
      }
      if (loan.employeeId !== before.employeeId) {
        throw ApiError.conflict('Loan employee changed; retry the decision.');
      }
      const request = await LoanEventRequest.findOne({
        where: { id: requestId, loanId, status: 'PENDING_APPROVAL' },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!request) {
        throw ApiError.conflict('No loan event is pending approval.');
      }
      if (request.requestedBy === checkerId || loan.employeeId === checkerEmployeeId) {
        throw ApiError.forbidden('You cannot decide your own request or loan.');
      }
      const requiredStatus = request.eventType === 'DISBURSEMENT' ? 'PENDING_DISBURSEMENT' : 'ACTIVE';
      if (loan.status !== requiredStatus) {
        throw ApiError.conflict('The loan status has changed since the request.');
      }
      if (approved) {
        await loan.update(
          request.eventType === 'DISBURSEMENT'
            ? { status: 'ACTIVE', disbursementDate: request.effectiveDate, nextStep: 'PAID_OFF' }
            : { status: 'PAID_OFF', payoffDate: request.effectiveDate },
          { transaction },
        );
      }
      await request.update(
        { status: approved ? 'APPROVED' : 'REJECTED', reviewedBy: checkerId, reviewerComment: note },
        { transaction },
      );
      await AuditLog.create(
        {
          entity: 'Loan',
          entityId: String(loanId),
          userId: checkerId,
          action: 'UPDATE',
          description: `${approved ? 'Approved' : 'Rejected'} ${request.eventType.toLowerCase()} request ${request.id}`,
        },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, approved ? 'LOAN_EVENT_APPROVED' : 'LOAN_EVENT_REJECTED', {
        recordId: loanId,
        userId: request.requestedBy,
        occurrence: request.id,
      });
      return request;
    });
  };

  static readonly scheduledInstalment = (loan: Loan, payPeriod: string): number | null => {
    if (!['ACTIVE', 'PAID_OFF'].includes(loan.status)) {
      return null;
    }
    if (!loan.disbursementDate) {
      throw ApiError.conflict('The loan disbursement date must be recorded before payroll can be generated.');
    }
    const monthNumber = (value: string | Date) => {
      const text = value instanceof Date ? value.toISOString() : value;
      return Number(text.slice(0, 4)) * 12 + Number(text.slice(5, 7)) - 1;
    };
    const period = monthNumber(payPeriod);
    const first = Math.max(monthNumber(loan.startDate), monthNumber(loan.disbursementDate) + 1);
    if (period < first || period >= first + loan.tenureMonths) {
      return null;
    }
    if (loan.status === 'PAID_OFF' && !loan.payoffDate) {
      throw ApiError.conflict('The loan payoff date must be recorded before payroll can be generated.');
    }
    if (loan.payoffDate && period >= monthNumber(loan.payoffDate)) {
      return null;
    }
    const principal = new Decimal(loan.principalAmount);
    return principal
      .plus(principal.mul(loan.interestRate).div(100).mul(loan.tenureMonths).div(12))
      .div(loan.tenureMonths)
      .toDecimalPlaces(2)
      .toNumber();
  };

  static readonly editLoan = async (id: number, data: any) => {
    await db.transaction(async (transaction) => {
      const loan = await Loan.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!loan) {
        throw ApiError.notFound('Loan record not found');
      }
      if (['PENDING_APPROVAL', 'PENDING_DISBURSEMENT', 'ACTIVE', 'PAID_OFF', 'REJECTED'].includes(loan.status)) {
        throw ApiError.badRequest(`Cannot modify loan in ${loan.status} state.`);
      }
      if (await LoanEventRequest.findOne({ where: { loanId: id, status: 'PENDING_APPROVAL' }, transaction })) {
        throw ApiError.conflict('A pending loan event must be decided before editing the loan.');
      }
      if (data.status !== loan.status) {
        throw ApiError.badRequest('Loan status changes require the relevant approved workflow.');
      }
      const terms = { ...data };
      delete terms.status;
      await loan.update(terms, { transaction });
    });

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
      if (updated !== 1) {
        throw ApiError.conflict('This loan is no longer pending review.');
      }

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
      if (updated !== 1) {
        throw ApiError.conflict('This loan is no longer pending approval.');
      }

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
      if (updated !== 1) {
        throw ApiError.conflict('This loan is no longer pending approval.');
      }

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

    if (status) {
      filters.status = status;
    }
    if (employeeId) {
      filters.employeeId = employeeId;
    }

    return await LoanRepository.read({ page, rows, filters, employeeWhere: employeeWhere as WhereOptions });
  };
}
