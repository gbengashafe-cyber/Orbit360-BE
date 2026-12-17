import config from 'config';
import { addMonths, differenceInMonths, endOfMonth, getMonth, getYear } from 'date-fns';
import { Attributes, CreationAttributes } from 'sequelize';
import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { env } from '../../config/env';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { MailUtil } from '../../utils/mail.util';
import { passwordSetupService } from '../authentication/password-setup.provider';
import { companyAssignmentService } from '../company/company-assignment.provider';
import { departmentAssignmentService } from '../department/department-assignment.provider';
import { jobRoleAssignmentService } from '../job-role/job-role-assignment.provider';
import { LeaveBalanceService } from '../leave/leave-balance.service';
import { LoanType } from '../loans/loan-types/loan-types.model';
import { Loan } from '../loans/loan.model';
import { LoanRepository } from '../loans/loan.repository';
import { NotificationService } from '../notifications/notification.service';
import { calculatePayroll } from '../payroll/payroll.utils';
import { userRepository } from '../users/user.repository.provider';
import { createUserSchema } from '../users/user.validator';
import { assertNoSubmittedMovement } from '../staff-movement/staff-movement.scope';
import { assertPayrollSafeTransfer, lockPayrollCompanies, nextUnpaidPeriod } from '../payroll/payroll-transfer.guard';
import { recordAssignmentChange } from './employee-assignment';
import { EmployeeChangeRequest } from './employee-change-request.model';
import { EmployeeDraft } from './employee-draft.model';
import { Employee } from './employee.model';
import { EmployeeRepository, ReadAllPropsWithNoCompany } from './employee.repository';
import { EmployeeSuspensionRequest } from './employee-suspension.model';
import { EmployeeSuspensionService } from './employee-suspension.service';
import { scheduleEmployeeSbuReassignmentNotification } from './employee-sbu.notifications';

export class EmployeeService {
  static readonly getDirectory = async ({ page, rows, filters }: ReadAllPropsWithNoCompany) => {
    const { count, rows: data } = await EmployeeRepository.findActiveDirectory({ page, rows, filters });

    return {
      data,
      pagination: {
        total: count,
        page,
        rows,
        pages: Math.ceil(count / rows),
      },
    };
  };

  static readonly initiateEmployeeCreation = async (payload: any, makerId: number) => {
    return await db.transaction(async (t) => {
      await companyAssignmentService.assertAssignable({ companyId: payload.companyId, transaction: t });
      await departmentAssignmentService.assertAssignable({ departmentId: payload.departmentId, transaction: t });
      await jobRoleAssignmentService.assertAssignable({ roleId: payload.jobRoleId, transaction: t });
      // Create employee in master table
      const employee = await EmployeeRepository.create({ ...payload, createdBy: makerId }, t);

      // Initialize leave balances for the new employee
      await LeaveBalanceService.initializeLeaveBalances(employee.id, new Date().getFullYear(), t);

      // Create change/creation request record
      const request = await EmployeeChangeRequest.create(
        {
          employeeId: employee.id,
          requestedBy: makerId,
          actionType: 'CREATE',
        },
        { transaction: t },
      );

      // Create draft record
      await EmployeeDraft.create(
        {
          ...employee.get({ plain: true }),
          previousStatus: 'CANCELLED',
          id: undefined,
          requestId: request.id,
          status: 'ACTIVE',
        },
        { transaction: t },
      );

      NotificationService.notifyAfterCommit(t, 'EMPLOYEE_MANAGEMENT_AUTHORIZATION', {
        recordId: request.id,
        employeeId: request.employeeId,
        userId: makerId,
      });
      return request.id;
    });
  };

  static readonly initiateEmployeeMaintenance = async ({
    employeeId,
    payload,
    makerId,
  }: {
    employeeId: number;
    payload: any;
    makerId: number;
  }) => {
    if (payload.suspension) {
      return EmployeeSuspensionService.submit(employeeId, makerId, payload.suspension);
    }
    return await db.transaction(async (t) => {
      // D19: an amendment snapshots the whole record, so it must not race a submitted Staff Movement request.
      await assertNoSubmittedMovement(employeeId, t);
      await EmployeeSuspensionService.assertNoScheduledSuspension(employeeId, t);
      const pendingMaintenance = await EmployeeChangeRequest.findOne({
        where: { employeeId, status: 'PENDING_APPROVAL' },
        transaction: t,
      });

      if (pendingMaintenance) {
        throw ApiError.conflict(
          `You can't edit this employee's record while an approval request is in progress. Please wait until the review is completed`,
        );
      }

      const employeeExistingData = await EmployeeRepository.readById(employeeId);

      if (!employeeExistingData) {
        throw ApiError.notFound('Employee not found');
      }
      const requestsManualSuspension =
        payload.status?.toUpperCase() === 'SUSPENDED' && employeeExistingData.status !== 'SUSPENDED';
      if (requestsManualSuspension) {
        throw ApiError.badRequest('Submit suspension terms to suspend an employee');
      }
      const isChangingCompany = payload.companyId && Number(payload.companyId) !== employeeExistingData.companyId;
      if (isChangingCompany) {
        await EmployeeSuspensionService.assertNoOpenSuspension(employeeId, t);
      }
      const isReinstating = employeeExistingData.status === 'SUSPENDED' && payload.status?.toUpperCase() === 'ACTIVE';
      if (isReinstating) {
        await EmployeeSuspensionService.assertReinstatementAllowed(employeeId, t);
      }
      if (isChangingCompany) {
        await companyAssignmentService.assertAssignable({ companyId: Number(payload.companyId), transaction: t });
      }
      const isChangingDepartment = payload.departmentId && Number(payload.departmentId) !== employeeExistingData.departmentId;
      if (isChangingDepartment) {
        await departmentAssignmentService.assertAssignable({ departmentId: Number(payload.departmentId), transaction: t });
      }
      const isChangingRole = payload.jobRoleId && Number(payload.jobRoleId) !== employeeExistingData.jobRoleId;
      if (isChangingRole) {
        await jobRoleAssignmentService.assertAssignable({ roleId: Number(payload.jobRoleId), transaction: t });
      }

      const previousStatus = employeeExistingData.status;
      if (previousStatus !== 'SUSPENDED') {
        await employeeExistingData.update({ status: 'PENDING_APPROVAL' }, { silent: true, transaction: t });
      }

      const shouldUpdateExitDate = previousStatus?.toUpperCase() !== 'EXITED' && payload?.status?.toUpperCase() === 'EXITED';

      if (shouldUpdateExitDate) {
        payload = { ...payload, exitDate: new Date() };
      }

      const request = await EmployeeChangeRequest.create(
        {
          employeeId,
          requestedBy: makerId,
          actionType: 'UPDATE',
        },
        { transaction: t },
      );

      await EmployeeDraft.create(
        {
          ...employeeExistingData.get({ plain: true }),
          status: previousStatus,
          ...payload,
          id: undefined,
          requestId: request.id,
          previousStatus,
        },
        { transaction: t },
      );

      NotificationService.notifyAfterCommit(t, 'EMPLOYEE_MANAGEMENT_AUTHORIZATION', {
        recordId: request.id,
        employeeId: request.employeeId,
        userId: makerId,
      });
      return request;
    });
  };

  static readonly approveMaintenance = async (requestId: number, checkerId: number, reason: string) => {
    if (!requestId) {
      throw ApiError.notFound('Request ID not provided');
    }

    const request = await EmployeeChangeRequest.findByPk(requestId);

    if (!request || request.status !== 'PENDING_APPROVAL') {
      throw ApiError.notFound('Modification request not found or already processed.');
    }

    if (request.requestedBy === checkerId) {
      throw ApiError.badRequest('Maker-Checker violation: You cannot approve/reject your own request.');
    }

    const suspensionRequest =
      request.actionType === 'UPDATE' && (await EmployeeSuspensionRequest.findOne({ where: { requestId } }));
    if (suspensionRequest) {
      return EmployeeSuspensionService.decide(requestId, checkerId, true, reason);
    }

    let employeeEmail: string = '',
      shouldCreateUser = false;
    let passwordSetup: { email: string; token: string } | null = null;

    await db.transaction(async (t) => {
      // D19: covers amendments raised before a movement was submitted (pre-existing data or a race).
      const draft = await EmployeeDraft.findOne({ where: { requestId }, transaction: t });
      // All approved employee changes serialize with payroll, including historical payroll for their current SBU.
      let lockedCompanies: number[] = [];
      let originalCompanyId: number | null = null;
      if (request.employeeId) {
        const current = await Employee.findByPk(request.employeeId, { attributes: ['companyId'], transaction: t });
        const target = draft?.companyId;
        const lockApprovalCompanies = async () => {
          if (current) {
            originalCompanyId = current.companyId;
            lockedCompanies = [current.companyId, ...(target != null ? [Number(target)] : [])];
            await lockPayrollCompanies(lockedCompanies, t);
          }
        };
        if (request.actionType === 'UPDATE') {
          await assertNoSubmittedMovement(request.employeeId, t, lockApprovalCompanies);
        } else {
          await lockApprovalCompanies();
        }
      }

      if (!draft) {
        throw ApiError.internalServerError('Unable to process the request. Kindly contact the system administrator');
      }

      const employeeBefore = await Employee.findByPk(request.employeeId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!employeeBefore) {
        throw ApiError.notFound('Employee not found');
      }
      if (originalCompanyId !== employeeBefore.companyId) {
        throw ApiError.conflict('The employee company changed while this approval was processed. Please retry.');
      }
      const assigningCompany = request.actionType === 'CREATE' || employeeBefore.companyId !== draft.companyId;
      if (assigningCompany) {
        await companyAssignmentService.assertAssignable({ companyId: draft.companyId, transaction: t });
      }
      const assigningDepartment = request.actionType === 'CREATE' || employeeBefore.departmentId !== draft.departmentId;
      if (assigningDepartment) {
        await departmentAssignmentService.assertAssignable({ departmentId: draft.departmentId, transaction: t });
      }
      const assigningRole = request.actionType === 'CREATE' || employeeBefore.jobRoleId !== draft.jobRoleId;
      if (assigningRole) {
        await jobRoleAssignmentService.assertAssignable({ roleId: draft.jobRoleId, transaction: t });
      }

      const [updated] = await EmployeeChangeRequest.update(
        {
          status: 'APPROVED',
          reviewedBy: checkerId,
          reviewerComment: reason || 'Approved by checker',
        },
        { where: { id: requestId, status: 'PENDING_APPROVAL' }, transaction: t },
      );
      if (updated !== 1) {
        throw ApiError.conflict('Employee request already processed.');
      }
      NotificationService.notifyAfterCommit(t, 'EMPLOYEE_MANAGEMENT_APPROVED', {
        recordId: requestId,
        userId: request.requestedBy,
      });

      employeeEmail = draft.email;

      // eslint-disable-next-line @typescript-eslint/no-unused-vars, sonarjs/no-unused-vars
      const {
        id: draftId,
        requestId: draftRequestId,
        previousStatus: previousStatus,
        ...fieldsToUpdate
      } = draft.get({ plain: true });
      void draftId;
      void draftRequestId;
      void previousStatus;
      const suspensionStatusWasNotChanged = draft.previousStatus === 'SUSPENDED' && fieldsToUpdate.status === 'SUSPENDED';
      if (suspensionStatusWasNotChanged) {
        fieldsToUpdate.status = employeeBefore.status;
      }

      if (request.actionType === 'CREATE') {
        (fieldsToUpdate as any).approvedBy = checkerId;
      }

      // D26: an authorized SBU change moves payroll eligibility automatically, but only at a payroll-safe period;
      // organizational changes are recorded in the shared assignment history.
      const before =
        request.actionType === 'UPDATE'
          ? await Employee.findByPk(request.employeeId, { transaction: t, lock: t.LOCK.UPDATE })
          : null;
      let sbuPayrollPeriod: string | null = null;
      if (before && fieldsToUpdate.companyId != null && Number(fieldsToUpdate.companyId) !== before.companyId) {
        await EmployeeSuspensionService.assertNoOpenSuspension(before.id, t);
        if (!lockedCompanies.includes(before.companyId) || !lockedCompanies.includes(Number(fieldsToUpdate.companyId))) {
          throw ApiError.conflict('The employee record changed while this approval was processed. Please retry.');
        }
        sbuPayrollPeriod = await nextUnpaidPeriod(before.id, t);
        await assertPayrollSafeTransfer(
          {
            employeeId: before.id,
            fromCompanyId: before.companyId,
            toCompanyId: Number(fieldsToUpdate.companyId),
            period: sbuPayrollPeriod,
          },
          t,
        );
      }

      const isReinstating = draft.previousStatus === 'SUSPENDED' && fieldsToUpdate.status === 'ACTIVE';
      if (isReinstating && request.employeeId) {
        await EmployeeSuspensionService.closeForReinstatement(request.employeeId, t);
      }
      await Employee.update(fieldsToUpdate, { where: { id: request.employeeId }, silent: true, transaction: t });
      if (before) {
        await recordAssignmentChange(
          {
            employeeId: before.id,
            previous: {
              companyId: before.companyId,
              departmentId: before.departmentId ?? null,
              supervisorId: before.supervisorId ?? null,
            },
            next: {
              companyId: Number(fieldsToUpdate.companyId ?? before.companyId),
              departmentId: (fieldsToUpdate.departmentId as number | undefined) ?? before.departmentId ?? null,
              supervisorId: (fieldsToUpdate.supervisorId as number | null | undefined) ?? null,
            },
            effectiveDate: new Date().toISOString().slice(0, 10),
            payrollStartPeriod: sbuPayrollPeriod,
            source: 'EMPLOYEE_MAINTENANCE',
            sourceId: requestId,
            appliedByUserId: checkerId,
          },
          t,
        );
      }
      if (before && sbuPayrollPeriod) {
        const effectiveDate = new Date().toISOString().slice(0, 10);
        await scheduleEmployeeSbuReassignmentNotification(t, {
          requestId,
          employeeName: `${before.firstName} ${before.lastName}`.trim(),
          previousCompanyId: before.companyId,
          newCompanyId: Number(fieldsToUpdate.companyId),
          previousDepartmentId: before.departmentId ?? null,
          newDepartmentId: (fieldsToUpdate.departmentId as number | undefined) ?? before.departmentId ?? null,
          effectiveDate,
          payrollPeriod: sbuPayrollPeriod,
        });
      }
      const employee = await Employee.findByPk(request.employeeId, { transaction: t });

      const employeeUserRecord = await userRepository.readByEmployeeId(request.employeeId, t);
      if (request.actionType === 'UPDATE' && employeeUserRecord) {
        const deactivatingForExit =
          draft.status === 'EXITED' && draft.previousStatus !== 'EXITED' && employeeUserRecord.status !== 'INACTIVE';
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id, status, requestId, previousStatus, ...userFieldsToUpdate } = draft.get({ plain: true });

        await employeeUserRecord.update(
          {
            ...employeeUserRecord,
            firstName: userFieldsToUpdate.firstName,
            email: userFieldsToUpdate.email,
            lastName: userFieldsToUpdate.lastName,
            ...(deactivatingForExit ? { status: 'INACTIVE', accessVersion: employeeUserRecord.accessVersion + 1 } : {}),
          },
          { transaction: t },
        );
        if (deactivatingForExit) {
          await AuditLog.create(
            {
              userId: checkerId,
              action: 'UPDATE',
              entity: 'user',
              entityId: String(employeeUserRecord.id),
              description: 'Account deactivated after employee exit status approval',
            },
            { transaction: t },
          );
        }
      }

      if (request.actionType === 'CREATE' && employee?.shouldCreateUser) {
        shouldCreateUser = true;

        const userValidatedDetails = createUserSchema.parse({
          firstName: employee.firstName,
          lastName: employee.lastName,
          email: employee.email,
          profileType: 'EMPLOYEE',
          employeeId: employee.id,
        });
        const createdUser = await userRepository.create(
          {
            ...userValidatedDetails,
            status: 'ACTIVE',
            password: null,
            profileImage: '',
            employeeId: employee.id,
          },
          t,
        );
        if (env.AUTH_METHOD === 'LOCAL') {
          const token = await passwordSetupService.issue({ userId: createdUser.id, email: employee.email, transaction: t });
          passwordSetup = { email: employee.email, token };
        }
      }
    });

    if (passwordSetup) {
      await passwordSetupService.deliver(passwordSetup);
    } else if (request.actionType === 'CREATE' && shouldCreateUser) {
      await MailUtil.sendMail({
        to: employeeEmail,
        subject: `Welcome Aboard!`,
        body: `
        <h3>Welcome aboard!</h3>
        <p>An employee account has been created for you on the Orbit360 platform.</p>
        <p>You can access the Employee Self-Service Portal by logging in to <a href="${config.get('mail.frontendURL')}">orbit360</a> with your staff credentials.</p>
        <p>Your portal provides access to tools for leave management, performance appraisals, and more.</p>
        <p>If you have any questions, please contact the HR department.</p>`,
      });
    }
  };

  static readonly rejectMaintenance = async (requestId: number, checkerId: number, reason: string) => {
    if (!requestId) {
      throw ApiError.notFound('Request ID not provided');
    }

    const request = await EmployeeChangeRequest.findByPk(requestId);

    if (!request || request.status !== 'PENDING_APPROVAL') {
      throw ApiError.notFound('Modification request not found or already processed.');
    }

    if (request.requestedBy === checkerId) {
      throw ApiError.badRequest('Maker-Checker violation: You cannot approve/reject your own request.');
    }

    const suspensionRequest =
      request.actionType === 'UPDATE' && (await EmployeeSuspensionRequest.findOne({ where: { requestId } }));
    if (suspensionRequest) {
      return EmployeeSuspensionService.decide(requestId, checkerId, false, reason);
    }

    const rejectionNote = ApprovalUtil.requireRejectionNote(reason);
    return await db.transaction(async (t) => {
      const [updated] = await EmployeeChangeRequest.update(
        {
          status: 'REJECTED',
          reviewedBy: checkerId,
          reviewerComment: rejectionNote,
        },
        { where: { id: requestId, status: 'PENDING_APPROVAL' }, transaction: t },
      );
      if (updated !== 1) {
        throw ApiError.conflict('Employee request already processed.');
      }
      NotificationService.notifyAfterCommit(t, 'EMPLOYEE_MANAGEMENT_REJECTED', {
        recordId: requestId,
        userId: request.requestedBy,
      });

      const draft = await EmployeeDraft.findOne({ where: { requestId }, transaction: t });

      if (!draft?.previousStatus) {
        throw ApiError.internalServerError('Could not complete this request. Kindly contact the system administrator');
      }

      if (draft.previousStatus !== 'SUSPENDED') {
        await Employee.update(
          { status: draft.previousStatus },
          { where: { id: request.employeeId, status: 'PENDING_APPROVAL' }, fields: ['status'], silent: true, transaction: t },
        );
      }
    });
  };

  static readonly createLoanRequest = async ({
    employeeId,
    loan,
    userId,
  }: {
    employeeId: number;
    loan: CreationAttributes<Loan>;
    userId: number;
  }) => {
    const employee = await EmployeeRepository.readById(employeeId);

    if (!employee) {
      throw ApiError.badRequest('Employee record not found');
    }

    this.checkEmployeeEligibility({ employee });

    const loanTypeConfiguration = await LoanType.findByPk(loan.loanTypeId);

    if (!loanTypeConfiguration) {
      throw ApiError.badRequest('Missing configuration for the loan type selected. Kindly contact the system administrator');
    }

    if (loan.tenureMonths > loanTypeConfiguration.maxTenureMonths) {
      throw ApiError.badRequest(
        `${loanTypeConfiguration.name} loan cannot be more than ${loanTypeConfiguration.maxTenureMonths} months`,
      );
    }

    this.checkThriftRequest({ loanType: loanTypeConfiguration.name, loan });
    await this.checkSalaryAdvanceRequest({ employee, loan, loanType: loanTypeConfiguration.name });

    return await db.transaction(async (transaction) => {
      const loanRecord = await LoanRepository.create(
        { ...loan, employeeId, interestRate: loanTypeConfiguration.interestRate },
        { transaction },
      );
      await AuditLog.create(
        {
          action: 'CREATE',
          entity: 'loan',
          entityId: String(loanRecord.id),
          userId,
          description: `LOAN REQUEST: ${JSON.stringify(loanRecord.get({ plain: true }))} `,
        },
        { transaction },
      );

      NotificationService.notifyAfterCommit(transaction, 'LOAN_APPLIED', {
        loanId: loanRecord.id,
        requesterEmployeeId: employeeId,
        submittedAt: loanRecord.createdAt,
        actorUserId: userId,
      });
      NotificationService.notifyAfterCommit(transaction, 'LOAN_REVIEW', { recordId: loanRecord.id, employeeId, userId });

      return loanRecord;
    });
  };

  static readonly updateLoanRequest = async ({
    employeeId,
    loan,
    userId,
    loanId,
  }: {
    employeeId: number;
    loan: Attributes<Loan>;
    userId: number;
    loanId: number;
  }) => {
    const employee = await EmployeeRepository.readById(employeeId);

    if (!employee) {
      throw ApiError.badRequest('Employee record not found');
    }

    const loanRecord = await LoanRepository.readById(loanId);

    if (!loanRecord) {
      throw ApiError.badRequest('Loan record not found');
    }

    if (!['PENDING_REVIEW'].includes(loanRecord.status.toUpperCase())) {
      throw ApiError.badRequest('This loan request is not available for update.');
    }

    this.checkEmployeeEligibility({ employee });

    const loanTypeConfiguration = await LoanType.findByPk(loan.loanTypeId);

    if (!loanTypeConfiguration) {
      throw ApiError.badRequest('Missing configuration for the loan type selected. Kindly contact the system administrator');
    }

    if (loan.tenureMonths > loanTypeConfiguration.maxTenureMonths) {
      throw ApiError.badRequest(
        `${loanTypeConfiguration.name} loan cannot be more than ${loanTypeConfiguration.maxTenureMonths} months`,
      );
    }

    this.checkThriftRequest({ loanType: loanTypeConfiguration.name, loan });
    await this.checkSalaryAdvanceRequest({ employee, loan, loanType: loanTypeConfiguration.name });

    return await db.transaction(async (transaction) => {
      const loanRecord = await LoanRepository.update(loanId, loan, { transaction });
      await AuditLog.create(
        {
          action: 'UPDATE',
          entity: 'LOAN',
          entityId: String(loanId),
          userId,
          description: `LOAN REQUEST UPDATE: ${JSON.stringify(loan)}`,
        },
        { transaction },
      );

      return loanRecord;
    });
  };

  private static readonly checkEmployeeEligibility = ({ employee }) => {
    if (['PENDING_APPROVAL'].includes(employee.status)) {
      throw ApiError.badRequest(
        'There is an ongoing maintenance on this employee record. Kindly clear the pending maintenance and try again.',
      );
    }

    if (!['ACTIVE', 'ON_LEAVE'].includes(employee.status)) {
      throw ApiError.badRequest('Only active employees are allowed to initiate loan requests');
    }

    if (differenceInMonths(new Date(), employee.hireDate) < 12) {
      throw ApiError.badRequest(
        'Only employees that have spent minimum of twelve (12) months are allowed to initiate loan requests',
      );
    }
  };

  private static readonly checkThriftRequest = ({ loanType, loan }) => {
    // Thrift can only last till the end of a cycle, which is June and December
    if (loanType.toUpperCase() === 'THRIFT') {
      const endDate = addMonths(loan.startDate, loan.tenureMonths);

      const year = getYear(loan.startDate);
      const month = getMonth(loan.startDate);

      const cycleEnd = month <= 5 ? endOfMonth(new Date(year, 5)) : endOfMonth(new Date(year, 11));

      if (endDate > cycleEnd) {
        throw ApiError.badRequest(`${loanType} loan tenure cannot extend beyond the end of the current cycle`);
      }
    }
  };

  private static readonly checkSalaryAdvanceRequest = async ({ loanType, employee, loan }) => {
    if (loanType?.toUpperCase() === 'SALARY ADVANCE') {
      const activeLoans = await LoanRepository.readEmployeesActiveLoans([employee.id]);

      // Check that salary advance is not more than monthly net monthly pay
      const payrollCalculations = calculatePayroll({
        employee,
        payrollLoans: activeLoans,
        payPeriod: '2025-01',
        pensionRate: 0.08,
      });

      const maxAmount = 0.5 * payrollCalculations.netSalary;
      if (loan.principalAmount > maxAmount) {
        throw ApiError.badRequest('Salary advance cannot be more than 50% of monthly net');
      }
    }
  };

  static readonly cancelLoanRequest = async ({ employeeId, loanId }: { employeeId: number; loanId: number }) => {
    const loanRecord = await LoanRepository.readById(loanId);

    if (!loanRecord) {
      throw ApiError.notFound('Loan record not found');
    }

    if (!['PENDING_APPROVAL', 'PENDING_REVIEW'].includes(loanRecord.status.toUpperCase())) {
      throw ApiError.badRequest('This loan cannot be cancelled.');
    }

    if (loanRecord.employeeId !== employeeId) {
      throw ApiError.forbidden('You are not permitted to perform this activity');
    }

    const [updated] = await Loan.update(
      { status: 'CANCELLED' },
      { where: { id: loanId, employeeId, status: ['PENDING_APPROVAL', 'PENDING_REVIEW'] } },
    );
    if (updated !== 1) {
      throw ApiError.conflict('This loan cannot be cancelled.');
    }

    await NotificationService.notify('LOAN_CANCELLED', {
      loanId: loanRecord.id,
      requesterEmployeeId: loanRecord.employeeId,
      submittedAt: loanRecord.createdAt,
    });
    return [updated];
  };

  static readonly getLoans = ({ employeeId, rows, page }) => {
    return LoanRepository.read({ rows, page, filters: { employeeId } });
  };
}
