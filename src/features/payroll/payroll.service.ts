import config from 'config';
import { CreationAttributes, Model, Op, Transaction } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { EmployeeAssignmentHistory } from '../employee/employee-assignment';
import { EmployeeChangeRequest } from '../employee/employee-change-request.model';
import { EmployeeDraft } from '../employee/employee-draft.model';
import { EmployeeSuspension } from '../employee/employee-suspension.model';
import { Employee } from '../employee/employee.model';
import { EmployeeRepository } from '../employee/employee.repository';
import { Exit } from '../exit/exit.model';
import { LoanPayment } from '../loans/loan-payment.model';
import { LoanRepository } from '../loans/loan.repository';
import { NotificationService } from '../notifications/notification.service';
import { PayrollBatch } from './payroll-batch.model';
import { PayrollOverride } from './payroll-override.model';
import { lockPayrollCompanies } from './payroll-transfer.guard';
import { Payroll } from './payroll.model';
import { PayrollRepository } from './payroll.repository';
import { PayrollPeriodService } from './payroll-period.service';
import { calculatePayroll, PayPeriod } from './payroll.utils';

interface GenerateBatchProp {
  payPeriod: PayPeriod;
  makerId: number;
  overwrite: boolean;
  companyId: number;
}
interface ReviewBatchProp {
  id: number;
  checkerId: number;
  approverNote: string;
}

export class PayrollService {
  static readonly requestOverride = async ({ id, requesterId }: { id: number; requesterId: number }) => {
    return db.transaction(async (transaction) => {
      const payrollBatch = await PayrollBatch.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!payrollBatch) {
        throw ApiError.notFound('Payroll batch record not found');
      }
      if (payrollBatch.status !== 'APPROVED') {
        throw ApiError.conflict('Only approved payroll batches can be submitted for override.');
      }
      const active = await PayrollOverride.findOne({
        where: { batchId: id, status: { [Op.in]: ['PENDING_APPROVAL', 'APPROVED'] } },
        transaction,
      });
      if (active) {
        throw ApiError.conflict('A payroll override is already pending or approved.');
      }
      const request = await PayrollOverride.create(
        { batchId: id, requestedBy: requesterId, status: 'PENDING_APPROVAL' },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, 'PAYROLL_OVERRIDE_AUTHORIZATION', {
        recordId: id,
        userId: requesterId,
        occurrence: request.id,
      });
      return request;
    });
  };

  static readonly decideOverride = async ({
    id,
    checkerId,
    approved,
    comment,
  }: {
    id: number;
    checkerId: number;
    approved: boolean;
    comment?: string | null;
  }) => {
    const note = approved ? (comment ?? null) : ApprovalUtil.requireRejectionNote(comment);
    if (note && note.length > 1000) {
      throw ApiError.badRequest('The approval note must be 1000 characters or fewer.');
    }
    return db.transaction(async (transaction) => {
      const request = await PayrollOverride.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!request) {
        throw ApiError.notFound('Payroll override request not found');
      }
      if (request.requestedBy === checkerId) {
        throw ApiError.forbidden('The requester cannot decide their own override.');
      }
      if (request.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Payroll override already processed.');
      }
      await request.update(
        { status: approved ? 'APPROVED' : 'REJECTED', reviewedBy: checkerId, reviewedAt: new Date(), approverNote: note },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, approved ? 'PAYROLL_OVERRIDE_APPROVED' : 'PAYROLL_OVERRIDE_REJECTED', {
        recordId: request.batchId,
        userId: request.requestedBy,
        occurrence: request.id,
        ...(approved ? {} : { reason: note! }),
      });
      return request;
    });
  };

  static readonly getOverrideHistory = (batchId: number) => {
    return PayrollOverride.findAll({ where: { batchId }, order: [['id', 'DESC']] });
  };

  private static payrollPeriodFactor({
    employee,
    payPeriod,
    companyId,
    assignments,
    suspensions,
    exits,
    pendingRequests,
    pendingDrafts,
  }: {
    employee: Employee;
    payPeriod: PayPeriod;
    companyId: number;
    assignments: Model[];
    suspensions: EmployeeSuspension[];
    exits: Exit[];
    pendingRequests: Map<number, EmployeeChangeRequest>;
    pendingDrafts: Map<number, EmployeeDraft>;
  }): number | null {
    const pendingRequest = pendingRequests.get(employee.id);
    if (pendingRequest?.actionType === 'CREATE') {
      return null;
    }
    const draft = pendingRequest ? pendingDrafts.get(pendingRequest.id) : undefined;
    if (pendingRequest && !draft) {
      throw ApiError.conflict(`Approved employment status is missing for employee ${employee.id}.`);
    }
    const approvedStatus = draft ? draft.previousStatus : employee.status;
    const employeeAssignments = assignments.filter((entry) => Number(entry.get('employeeId')) === employee.id);
    if (PayrollPeriodService.companyForPeriod({ employee, payPeriod, assignments: employeeAssignments }) !== companyId) {
      return null;
    }
    return PayrollPeriodService.payFactor({
      employee,
      payPeriod,
      suspensions: suspensions.filter((suspension) => suspension.employeeId === employee.id),
      exits: exits.filter((exit) => exit.employeeId === employee.id),
      approvedStatus,
    });
  }

  private static readonly processChunk = async ({
    activeEmployees,
    payPeriod,
    batchId,
    pensionRate,
    transaction,
    companyId,
  }: {
    activeEmployees: Employee[];
    payPeriod: PayPeriod;
    batchId: string;
    pensionRate: number;
    transaction: Transaction;
    companyId: number;
  }): Promise<{
    payrollData: Array<CreationAttributes<Payroll>>;
    loanPaymentsData: Array<CreationAttributes<LoanPayment>>;
    totalGross: number;
    totalNet: number;
  }> => {
    const employeeIds = activeEmployees.map((e) => e.id);
    const allLoansForChunk = await LoanRepository.readEmployeesPayrollLoans(employeeIds, transaction);
    const assignments = await EmployeeAssignmentHistory.findAll({
      where: { employeeId: employeeIds },
      order: [
        ['appliedAt', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction,
    });
    const suspensions = await EmployeeSuspension.findAll({
      where: { employeeId: employeeIds, status: ['ACTIVE', 'CLOSED'] },
      transaction,
    });
    const exits = await Exit.findAll({
      where: { employeeId: employeeIds, status: 'approved', finalApprovalStatus: 'approved' },
      transaction,
    });
    const pendingRequests = await EmployeeChangeRequest.findAll({
      where: { employeeId: employeeIds, status: 'PENDING_APPROVAL' },
      attributes: ['id', 'employeeId', 'actionType'],
      transaction,
    });
    const pendingDrafts = await EmployeeDraft.findAll({
      where: { requestId: pendingRequests.map((request) => request.id) },
      attributes: ['requestId', 'previousStatus'],
      transaction,
    });
    const requestsByEmployee = new Map(pendingRequests.map((request) => [request.employeeId, request]));
    const draftsByRequest = new Map(pendingDrafts.map((draft) => [draft.requestId, draft]));

    const payrollData = [] as Array<CreationAttributes<Payroll>>;
    const loanPaymentsData = [] as Array<CreationAttributes<LoanPayment>>;
    let totalGross = 0;
    let totalNet = 0;

    for (const _employee of activeEmployees) {
      const payFactor = this.payrollPeriodFactor({
        employee: _employee,
        payPeriod,
        companyId,
        assignments,
        suspensions,
        exits,
        pendingRequests: requestsByEmployee,
        pendingDrafts: draftsByRequest,
      });
      if (payFactor === null) {
        continue;
      }
      const employeePayrollLoans = allLoansForChunk.filter((l) => l.employeeId === _employee.id);

      const { payroll, applicableLoansForPeriod, netSalary } = calculatePayroll({
        employee: _employee,
        payPeriod,
        pensionRate,
        payrollLoans: employeePayrollLoans,
        payFactor,
      });

      payrollData.push({
        ...payroll,
        batchId,
        employeeId: _employee.id,
        companyId,
      });

      if (applicableLoansForPeriod.length > 0) {
        const mappedLoans = applicableLoansForPeriod.map((loan) => ({
          ...loan,
          companyId,
          batchId,
        }));
        loanPaymentsData.push(...mappedLoans);
      }

      totalGross += Number(payroll.grossSalary);
      totalNet += Number(netSalary);
    }

    if (loanPaymentsData.length > 0) {
      const loanIds = loanPaymentsData.map((payment) => payment.loanId).filter((id) => id !== undefined);
      const unreconciledPayment = await LoanPayment.findOne({
        where: { loanId: { [Op.in]: loanIds }, batchId: null },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (unreconciledPayment) {
        throw ApiError.conflict('An unlinked loan repayment needs reconciliation before payroll can be generated.');
      }
    }

    if (payrollData.length) {
      await PayrollRepository.bulkCreate(payrollData, transaction);
    }

    if (loanPaymentsData.length > 0) {
      await LoanRepository.createLoanPayment(loanPaymentsData, transaction);
    }

    return { payrollData, loanPaymentsData, totalGross, totalNet };
  };

  static readonly generateBatch = async ({ payPeriod, makerId, overwrite, companyId }: GenerateBatchProp) => {
    if (overwrite) {
      throw ApiError.conflict('Payroll regeneration is not available until the replacement approval flow is ready.');
    }
    return await db.transaction(async (transaction) => {
      // Serialize with SBU transfers before any read of employees (payroll-transfer.guard.ts).
      await lockPayrollCompanies([companyId], transaction);
      const candidateCompanies = await EmployeeRepository.payrollCandidateCompanies(companyId, transaction);
      await lockPayrollCompanies([companyId, ...candidateCompanies], transaction);
      const existingPayroll = await PayrollRepository.payPeriodExist({ payPeriod, companyId, transaction });
      if (existingPayroll?.status === 'PAID') {
        throw ApiError.conflict('Paid payroll cannot be regenerated.');
      }
      if (existingPayroll?.status === 'APPROVED') {
        throw ApiError.badRequest('Payroll for this period already exists. Kindly use overwrite to regenerate.');
      }
      if (existingPayroll?.status === 'PENDING_APPROVAL') {
        throw ApiError.badRequest('Another payroll batch is pending approval. Kindly clear and process again');
      }
      const CHUNK_SIZE = 500;
      const batchId = crypto.randomUUID();
      const pensionRate = config.get<number>('payroll.pensionRate');
      let page = 1;
      let hasMore = true;
      let totalGross = 0;
      let totalNet = 0;
      let payrollCounter = 0;

      const batch = await PayrollBatch.create(
        {
          batchId,
          payPeriod,
          totalGross,
          totalNet,
          recordCount: payrollCounter,
          createdBy: makerId,
          companyId,
          status: 'PENDING_APPROVAL',
        },
        { transaction },
      );

      while (hasMore) {
        const activeEmployees = await EmployeeRepository.payrollCandidates({
          rows: CHUNK_SIZE,
          page,
          companyId,
          payPeriod,
          transaction,
        });

        if (page === 1 && activeEmployees.length === 0) {
          throw ApiError.badRequest('No active employee found. Kindly create employees and try again.');
        }

        if (!activeEmployees?.length) {
          break;
        }

        const {
          payrollData,
          totalGross: chunkGross,
          totalNet: chunkNet,
        } = await this.processChunk({ activeEmployees, payPeriod, batchId, pensionRate, transaction, companyId });

        totalGross += chunkGross;
        totalNet += chunkNet;
        payrollCounter += payrollData.length;

        if (activeEmployees.length < CHUNK_SIZE) {
          hasMore = false;
        }
        page++;
      }

      if (payrollCounter === 0) {
        throw ApiError.badRequest('No eligible employee found for this payroll period.');
      }

      await batch.update({ totalGross, totalNet, recordCount: payrollCounter }, { transaction });

      NotificationService.notifyAfterCommit(transaction, 'PAYROLL_AUTHORIZATION', { recordId: batch.id, userId: makerId });
      return batch;
    });
  };

  private static readonly checkApproval = (batch: PayrollBatch, checkerId: number) => {
    if (batch.createdBy === checkerId) {
      throw ApiError.badRequest('Maker-Checker Violation: Initiator cannot approve.');
    }
    if (batch.status !== 'PENDING_APPROVAL') {
      throw ApiError.badRequest('Batch is not pending approval.');
    }
    if (batch.supersedesBatchId) {
      throw ApiError.conflict('Replacement payroll decisions are not available yet.');
    }
  };

  static readonly approveBatch = async ({ id, checkerId, approverNote }: ReviewBatchProp) => {
    const batch = await PayrollBatch.findByPk(id);

    if (!batch) {
      throw ApiError.notFound('Payroll batch not found.');
    }

    this.checkApproval(batch, checkerId);

    return await db.transaction(async (transaction) => {
      const [updated] = await PayrollBatch.update(
        {
          status: 'APPROVED',
          reviewedBy: checkerId,
          approvalDate: new Date(),
          approverNote,
        },
        { where: { id, status: 'PENDING_APPROVAL' }, transaction },
      );
      if (!updated) {
        throw ApiError.conflict('Payroll batch already processed.');
      }
      NotificationService.notifyAfterCommit(transaction, 'PAYROLL_APPROVED', { recordId: id, userId: batch.createdBy });
      return [batch.recordCount];
    });
  };

  static readonly rejectBatch = async ({ id, checkerId, approverNote }: ReviewBatchProp) => {
    const batch = await PayrollBatch.findByPk(id);

    if (!batch) {
      throw ApiError.notFound('Payroll batch not found.');
    }

    this.checkApproval(batch, checkerId);

    return await db.transaction(async (transaction) => {
      const [updated] = await PayrollBatch.update(
        {
          status: 'REJECTED',
          reviewedBy: checkerId,
          approvalDate: new Date(),
          approverNote,
        },
        { where: { id, status: 'PENDING_APPROVAL' }, transaction },
      );
      if (!updated) {
        throw ApiError.conflict('Payroll batch already processed.');
      }
      NotificationService.notifyAfterCommit(transaction, 'PAYROLL_REJECTED', { recordId: id, userId: batch.createdBy });
      return batch.recordCount;
    });
  };
}
