import { Op, WhereOptions } from 'sequelize';
import { db } from '../db';
import { CompanyChangeRequest } from '../features/company/company-change-request.model';
import { Company } from '../features/company/company.model';
import { Complaint } from '../features/complaints/complaint.model';
import { ComplaintRepository } from '../features/complaints/complaint.repository';
import { toReviewerView } from '../features/complaints/complaint.serializer';
import { ComplaintService } from '../features/complaints/complaint.service';
import { DepartmentChangeRequest } from '../features/department/department-change-request.model';
import { Department } from '../features/department/department.model';
import { EmployeeChangeRequest } from '../features/employee/employee-change-request.model';
import { EmployeeDraft } from '../features/employee/employee-draft.model';
import { EmployeeSuspension, EmployeeSuspensionRequest } from '../features/employee/employee-suspension.model';
import { Employee } from '../features/employee/employee.model';
import { Exit } from '../features/exit/exit.model';
import { JobRoleChangeRequest } from '../features/job-role/job-role-change-request.model';
import { JobRole } from '../features/job-role/job-role.model';
import { Leave } from '../features/leave/leave.model';
import { LoanType } from '../features/loans/loan-types/loan-types.model';
import { Loan } from '../features/loans/loan.model';
import { LoanEventRequest } from '../features/loans/loan-event-request.model';
import { PayrollBatch } from '../features/payroll/payroll-batch.model';
import { PayrollOverride } from '../features/payroll/payroll-override.model';
import { JobApplication } from '../features/recruitment/job-application.model';
import { JobPosting } from '../features/recruitment/job-posting.model';
import { TrainingRequest } from '../features/training/training-request.model';
import { UserChangeRequest } from '../features/users/user-change-request.model';
import { User } from '../features/users/user.model';
import { PendingModuleItemsProps } from './pending-authorization.service';
import { BaseRepositoryParams } from '../types/repository-params.type';

interface TrainingAuthorizationScope {
  supervisorEmployeeId?: number;
  includeHrApprovals: boolean;
}

const authorizationScope = ({ supervisorEmployeeId, includeHrApprovals }: TrainingAuthorizationScope) => {
  const supervisorPendingItems = supervisorEmployeeId
    ? [{ status: 'PENDING_SUPERVISOR_APPROVAL', '$employee.supervisor_id$': supervisorEmployeeId }]
    : [];
  const hrPendingItems = includeHrApprovals ? [{ status: 'PENDING_HR_APPROVAL' }] : [];
  return { [Op.or]: [...supervisorPendingItems, ...hrPendingItems] };
};

export class AuthorizationRepository {
  private static pendingLoanScope(userId: number, userEmployeeId?: number) {
    const excludeOwner = userEmployeeId ? ` AND \`Loan\`.\`employee_id\` <> ${db.escape(userEmployeeId)}` : '';
    const event = `EXISTS (SELECT 1 FROM loan_event_requests ler WHERE ler.loan_id = \`Loan\`.\`id\` AND ler.status = 'PENDING_APPROVAL' AND ler.requested_by <> ${db.escape(userId)}${excludeOwner})`;
    return {
      [Op.or]: [
        {
          status: 'PENDING_APPROVAL',
          reviewedBy: { [Op.ne]: userId },
          ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
        },
        db.literal(event),
      ],
    };
  }
  private static pendingLeaveScope(supervisorEmployeeId: number, attributes: string[] = []) {
    return {
      where: { status: 'PENDING_APPROVAL', employeeId: { [Op.ne]: supervisorEmployeeId } },
      include: [{ model: Employee, as: 'employee', attributes, where: { supervisorId: supervisorEmployeeId }, required: true }],
    };
  }

  private static countPendingLeaves(supervisorEmployeeId?: number) {
    return supervisorEmployeeId ? Leave.count(this.pendingLeaveScope(supervisorEmployeeId)) : Promise.resolve(0);
  }

  private static pendingPayrollScope(userId: number) {
    return { status: 'PENDING_APPROVAL', createdBy: { [Op.ne]: userId } };
  }

  private static pendingEmployeeScope(userId: number, userEmployeeId?: number) {
    const ordinaryRequest =
      'NOT EXISTS (SELECT 1 FROM employee_suspension_requests sr WHERE sr.request_id = `EmployeeChangeRequest`.`id`)';
    const sameCompany = userEmployeeId
      ? ` OR EXISTS (SELECT 1 FROM employee_suspension_requests sr JOIN employees reviewer ON reviewer.id = ${db.escape(userEmployeeId)} AND reviewer.company_id = sr.company_id WHERE sr.request_id = \`EmployeeChangeRequest\`.\`id\`)`
      : '';
    return {
      status: 'PENDING_APPROVAL',
      requestedBy: { [Op.ne]: userId },
      ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
      [Op.and]: [db.literal(`(${ordinaryRequest}${sameCompany})`)],
    };
  }

  private static pendingPayrollOverrideScope(userId: number) {
    return { status: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } };
  }

  private static pendingPayrollOverrideCounts(modules: string[], userId: number) {
    return modules.includes('PAYROLL_OVERRIDE')
      ? [
          PayrollOverride.count({ where: this.pendingPayrollOverrideScope(userId) }).then((count) => ({
            key: 'payroll overrides',
            count,
          })),
        ]
      : [];
  }

  private static pendingExitScope(userEmployeeId?: number) {
    return {
      finalApprovalStatus: 'cleared',
      ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
    };
  }

  static readonly getPendingLoans = async ({
    limit,
    userId,
    userEmployeeId,
    employeeWhere,
  }: {
    limit: number;
    userId: number;
    userEmployeeId?: number;
    employeeWhere: WhereOptions;
  }) => {
    const loans = await Loan.findAll({
      where: this.pendingLoanScope(userId, userEmployeeId),
      include: [
        { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName'], required: true, where: employeeWhere },
        { model: User, as: 'reviewer', attributes: ['id', 'firstName', 'lastName'] },
        {
          model: LoanEventRequest,
          as: 'eventRequests',
          where: { status: 'PENDING_APPROVAL' },
          required: false,
          separate: true,
          include: [{ model: User, as: 'requester', attributes: ['id', 'firstName', 'lastName'] }],
        },
      ],
      limit,
    });
    return loans.map((loan) => loan.get({ plain: true }));
  };

  static readonly getPendingLeaves = async ({ limit, supervisorId }: { limit: number; supervisorId: number }) => {
    return Leave.findAll({
      ...AuthorizationRepository.pendingLeaveScope(supervisorId, ['id', 'firstName', 'lastName']),
      limit,
      raw: true,
      nest: true,
    });
  };

  static readonly getPendingEmployees = async (limit: number) => {
    return Employee.findAll({
      where: { status: 'pending_approval' },
      limit,
      raw: true,
    });
  };

  static readonly getPendingCounts = async () => {
    return Promise.all([
      Loan.count({ where: { status: 'PENDING_APPROVAL' } }),
      Leave.count({ where: { status: 'PENDING_APPROVAL' } }),
      Employee.count({ where: { status: 'pending_approval' } }),
    ]);
  };

  static readonly getApprovedByChecker = async (checkerId: number, limit: number) => {
    const [loans] = await Promise.all([
      Loan.findAll({
        where: { approvedBy: checkerId },
        include: ['employee'],
        limit,
        order: [['approvedDate', 'DESC']],
        raw: true,
        nest: true,
      }),
    ]);

    return { loans };
  };
  static readonly getCountsByModules = async (
    modules: string[],
    userId: number,
    userEmployeeId: number,
    trainingScope: TrainingAuthorizationScope = { includeHrApprovals: false },
    loanScope?: { employeeWhere: WhereOptions; userId: number; userEmployeeId?: number },
  ) => {
    const tasks: Array<Promise<{ key: string; count: number }>> = [];

    if (modules.includes('COMPANIES')) {
      tasks.push(
        CompanyChangeRequest.count({ where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } } }).then(
          (count) => ({ key: 'companies', count }),
        ),
      );
    }

    if (modules.includes('DEPARTMENTS')) {
      tasks.push(
        DepartmentChangeRequest.count({ where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } } }).then(
          (count) => ({ key: 'departments', count }),
        ),
      );
    }

    if (modules.includes('JOB ROLES')) {
      tasks.push(
        JobRoleChangeRequest.count({ where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } } }).then(
          (count) => ({ key: 'job roles', count }),
        ),
      );
    }

    if (modules.includes('USERS')) {
      tasks.push(
        UserChangeRequest.count({ where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } } }).then(
          (count) => ({
            key: 'users',
            count,
          }),
        ),
      );
    }

    if (modules.includes('LOANS')) {
      const scope = loanScope ?? { employeeWhere: { id: -1 }, userId, userEmployeeId };
      tasks.push(
        Loan.count({
          where: this.pendingLoanScope(scope.userId, scope.userEmployeeId),
          include: [{ model: Employee, as: 'employee', attributes: [], required: true, where: scope.employeeWhere }],
        }).then((c) => ({ key: 'loans', count: c })),
      );
    }
    if (modules.includes('PAYROLLS')) {
      tasks.push(
        PayrollBatch.count({ where: AuthorizationRepository.pendingPayrollScope(userId) }).then((c) => ({
          key: 'payrolls',
          count: c,
        })),
      );
    }
    tasks.push(...AuthorizationRepository.pendingPayrollOverrideCounts(modules, userId));
    if (modules.includes('LEAVES')) {
      tasks.push(
        AuthorizationRepository.countPendingLeaves(userEmployeeId).then((c) => ({
          key: 'leaves',
          count: c,
        })),
      );
    }
    if (modules.includes('EXITS')) {
      tasks.push(
        Exit.count({ where: AuthorizationRepository.pendingExitScope(userEmployeeId) }).then((c) => ({
          key: 'exits',
          count: c,
        })),
      );
    }
    if (modules.includes('RECRUITMENTS')) {
      tasks.push(
        JobApplication.count({ where: { status: 'INTERVIEW_SCHEDULED' } }).then((c) => ({
          key: 'recruitments',
          count: c,
        })),
      );
    }
    if (modules.includes('EMPLOYEES')) {
      tasks.push(
        EmployeeChangeRequest.count({
          where: this.pendingEmployeeScope(userId, userEmployeeId),
        }).then((c) => ({
          key: 'employees',
          count: c,
        })),
      );
    }
    if (modules.includes('JOB_POSTINGS')) {
      tasks.push(
        JobPosting.count({ where: { status: 'PENDING_APPROVAL' } }).then((c) => ({
          key: 'job postings',
          count: c,
        })),
      );
    }
    if (modules.includes('TRAINING_REQUESTS')) {
      tasks.push(
        TrainingRequest.count({
          where: authorizationScope(trainingScope),
          include: [{ model: Employee, as: 'employee', attributes: [] }],
        }).then((c) => ({
          key: 'training requests',
          count: c,
        })),
      );
    }
    if (modules.includes('COMPLAINTS')) {
      tasks.push(
        Complaint.count({ where: ComplaintService.pendingApprovalWhere(userId, userEmployeeId), logging: false }).then((c) => ({
          key: 'complaints',
          count: c,
        })),
      );
    }

    return Promise.all(tasks);
  };

  static readonly getPendingByModule = async ({
    moduleName,
    page,
    rows,
    userEmployeeId,
    userId,
    trainingScope = { includeHrApprovals: false },
    employeeWhere,
  }: BaseRepositoryParams &
    Omit<PendingModuleItemsProps, 'usersPermissions' | 'userIsSupervisor' | 'isUserAdmin'> & {
      trainingScope?: TrainingAuthorizationScope;
      employeeWhere?: WhereOptions;
    }) => {
    const offset = (page - 1) * rows;

    switch (moduleName.toUpperCase()) {
      case 'COMPANIES':
        return CompanyChangeRequest.findAndCountAll({
          where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } },
          attributes: { exclude: ['originalStateHash', 'pendingName'] },
          limit: rows,
          offset,
          order: [
            ['createdAt', 'DESC'],
            ['id', 'DESC'],
          ],
        });
      case 'DEPARTMENTS':
        return DepartmentChangeRequest.findAndCountAll({
          where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } },
          attributes: { exclude: ['originalStateHash'] },
          limit: rows,
          offset,
          order: [
            ['createdAt', 'DESC'],
            ['id', 'DESC'],
          ],
        });
      case 'JOB ROLES':
        return JobRoleChangeRequest.findAndCountAll({
          where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } },
          attributes: { exclude: ['originalStateHash'] },
          limit: rows,
          offset,
          order: [
            ['createdAt', 'DESC'],
            ['id', 'DESC'],
          ],
        });
      case 'USERS':
        return UserChangeRequest.findAndCountAll({
          where: { requestStatus: 'PENDING_APPROVAL', requestedBy: { [Op.ne]: userId } },
          attributes: { exclude: ['originalStateHash'] },
          limit: rows,
          offset,
          order: [
            ['createdAt', 'DESC'],
            ['id', 'DESC'],
          ],
        });
      case 'LOANS':
        return Loan.findAndCountAll({
          where: this.pendingLoanScope(userId, userEmployeeId),
          limit: rows,
          offset: offset,
          include: [
            {
              model: Employee,
              as: 'employee',
              attributes: ['id', 'firstName', 'lastName', 'email', 'staffId'],
              required: true,
              where: employeeWhere,
            },
            { model: User, as: 'reviewer', attributes: ['id', 'firstName', 'lastName'] },
            { model: LoanType },
            {
              model: LoanEventRequest,
              as: 'eventRequests',
              where: { status: 'PENDING_APPROVAL' },
              required: false,
              separate: true,
              include: [{ model: User, as: 'requester', attributes: ['id', 'firstName', 'lastName'] }],
            },
          ],
          order: [['createdAt', 'DESC']],
        });
      case 'PAYROLLS':
        return PayrollBatch.findAndCountAll({
          where: AuthorizationRepository.pendingPayrollScope(userId),
          limit: rows,
          offset: offset,
          include: [{ model: User, as: 'initiator', attributes: ['id', 'firstName', 'lastName'] }],
          order: [['createdAt', 'DESC']],
        });
      case 'PAYROLL OVERRIDES':
        return PayrollOverride.findAndCountAll({
          where: AuthorizationRepository.pendingPayrollOverrideScope(userId),
          limit: rows,
          offset,
          include: [
            {
              model: PayrollBatch,
              as: 'batch',
              attributes: ['id', 'companyId', 'batchId', 'payPeriod', 'recordCount', 'status'],
              include: [{ model: Company, as: 'company', attributes: ['id', 'name'] }],
            },
            { model: User, as: 'initiator', attributes: ['id', 'firstName', 'lastName'] },
          ],
          order: [['createdAt', 'DESC']],
        });
      case 'JOB POSTINGS':
        return JobPosting.findAndCountAll({
          where: { status: 'PENDING_APPROVAL' },
          limit: rows,
          offset: offset,
          include: [{ model: User, as: 'initiator', attributes: ['id', 'firstName', 'lastName'] }],
          order: [['createdAt', 'DESC']],
        });
      case 'TRAINING REQUESTS':
        return TrainingRequest.findAndCountAll({
          where: authorizationScope(trainingScope),
          limit: rows,
          offset: offset,
          include: [
            { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'staffId'] },
            { model: User, as: 'supervisorApprover', attributes: ['id', 'firstName', 'lastName'] },
            { model: User, as: 'hrReviewer', attributes: ['id', 'firstName', 'lastName'] },
            { model: User, as: 'hrApprover', attributes: ['id', 'firstName', 'lastName'] },
          ],
          order: [['createdAt', 'DESC']],
        });
      case 'EXITS':
        return Exit.findAndCountAll({
          where: AuthorizationRepository.pendingExitScope(userEmployeeId),
          limit: rows,
          offset: offset,
          include: [
            {
              model: Employee,
              as: 'employee',
              attributes: ['id', 'firstName', 'lastName', 'staffId', 'hireDate'],
              include: [
                { model: Department, as: 'department', attributes: ['id', 'name', 'description'] },
                { model: JobRole, as: 'jobRole', attributes: ['id', 'title', 'description'] },
              ],
            },
          ],
          order: [['createdAt', 'DESC']],
        });
      case 'LEAVES': {
        if (!userEmployeeId) {
          return { count: 0, rows: [] };
        }
        return Leave.findAndCountAll({
          ...AuthorizationRepository.pendingLeaveScope(userEmployeeId, ['id', 'firstName', 'lastName']),
          limit: rows,
          offset: offset,
          order: [['createdAt', 'DESC']],
          distinct: true,
        });
      }
      case 'EMPLOYEES': {
        return EmployeeChangeRequest.findAndCountAll({
          where: this.pendingEmployeeScope(userId, userEmployeeId),
          limit: rows,
          offset,
          distinct: true,
          include: [
            {
              model: User,
              as: 'initiator',
              attributes: ['id', 'firstName', 'lastName'],
            },
            {
              model: EmployeeDraft,
              as: 'employeeDraft',
              include: [
                { model: Employee, as: 'draftSupervisor', attributes: ['id', 'firstName', 'lastName'] },
                { model: Department, attributes: ['id', 'name'] },
                { model: Company, attributes: ['id', 'name'] },
                { model: JobRole, attributes: ['id', 'title'] },
              ],
            },
            {
              model: EmployeeSuspensionRequest,
              as: 'suspensionRequest',
              include: [
                { model: EmployeeSuspension, as: 'suspension', attributes: ['id', 'startDate', 'endDate', 'payPercentage'] },
              ],
            },
            {
              model: Employee,
              as: 'employee',
              attributes: ['id', 'staffId', 'firstName', 'lastName'],
            },
          ],
          order: [['createdAt', 'DESC']],
        });
      }
      case 'COMPLAINTS': {
        // Rows go through the reviewer serializer so anonymous complaints never expose the employee.
        const result = await ComplaintRepository.findForReviewers({
          page,
          rows,
          where: ComplaintService.pendingApprovalWhere(userId, userEmployeeId),
        });
        return { count: result.count, rows: result.rows.map((complaint) => toReviewerView(complaint)) };
      }

      default:
        return null;
    }
  };
}
