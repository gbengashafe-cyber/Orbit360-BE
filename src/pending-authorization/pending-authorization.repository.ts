import { Op, WhereOptions } from 'sequelize';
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
import { Employee } from '../features/employee/employee.model';
import { Exit } from '../features/exit/exit.model';
import { JobRoleChangeRequest } from '../features/job-role/job-role-change-request.model';
import { JobRole } from '../features/job-role/job-role.model';
import { Leave } from '../features/leave/leave.model';
import { LoanType } from '../features/loans/loan-types/loan-types.model';
import { Loan } from '../features/loans/loan.model';
import { PayrollBatch } from '../features/payroll/payroll-batch.model';
import { JobApplication } from '../features/recruitment/job-application.model';
import { JobPosting } from '../features/recruitment/job-posting.model';
import { TrainingRequest } from '../features/training/training-request.model';
import { UserChangeRequest } from '../features/users/user-change-request.model';
import { User } from '../features/users/user.model';
import { PendingModuleItemsProps } from './pending-authorization.service';
import { BaseRepositoryParams } from '../types/repository-params.type';

type TrainingAuthorizationScope = {
  supervisorEmployeeId?: number;
  includeHrApprovals: boolean;
};

const authorizationScope = ({ supervisorEmployeeId, includeHrApprovals }: TrainingAuthorizationScope) => {
  const supervisorPendingItems = supervisorEmployeeId
    ? [{ status: 'PENDING_SUPERVISOR_APPROVAL', '$employee.supervisor_id$': supervisorEmployeeId }]
    : [];
  const hrPendingItems = includeHrApprovals ? [{ status: 'PENDING_HR_APPROVAL' }] : [];
  return { [Op.or]: [...supervisorPendingItems, ...hrPendingItems] };
};

export class AuthorizationRepository {
  private static pendingLoanScope(userId: number, userEmployeeId?: number) {
    return {
      status: 'PENDING_APPROVAL',
      reviewedBy: { [Op.ne]: userId },
      ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
    };
  }

  private static pendingPayrollScope(userId: number) {
    return { status: 'PENDING_APPROVAL', createdBy: { [Op.ne]: userId } };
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
    return Loan.findAll({
      where: this.pendingLoanScope(userId, userEmployeeId),
      include: [
        { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName'], required: true, where: employeeWhere },
        { model: User, as: 'reviewer', attributes: ['id', 'firstName', 'lastName'] },
      ],
      limit,
      raw: true,
      nest: true,
    });
  };

  static readonly getPendingLeaves = async ({ limit, supervisorId }: { limit: number; supervisorId: number }) => {
    return Leave.findAll({
      where: { status: 'PENDING_APPROVAL' },
      include: [
        { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName'], where: { supervisorId }, required: true },
      ],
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
    exitEmployeeWhere?: WhereOptions,
  ) => {
    const tasks: Promise<{ key: string; count: number }>[] = [];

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
    if (modules.includes('LEAVES')) {
      tasks.push(
        Leave.count({
          where: { status: 'PENDING_APPROVAL', employeeId: { [Op.ne]: userEmployeeId } },
          include: [{ model: Employee, as: 'employee', attributes: [], where: { supervisorId: userEmployeeId }, required: true }],
        }).then((c) => ({
          key: 'leaves',
          count: c,
        })),
      );
    }
    if (modules.includes('EXITS')) {
      tasks.push(
        Exit.count({
          where: AuthorizationRepository.pendingExitScope(userEmployeeId),
          include: [{ model: Employee, as: 'employee', attributes: [], required: true, where: exitEmployeeWhere ?? {} }],
        }).then((c) => ({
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
          where: {
            status: 'PENDING_APPROVAL',
            requestedBy: { [Op.ne]: userId },
            ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
          },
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
    limitToDirectReports,
    trainingScope = { includeHrApprovals: false },
    employeeWhere,
  }: BaseRepositoryParams &
    Omit<PendingModuleItemsProps, 'usersPermissions' | 'userIsSupervisor' | 'isUserAdmin'> & {
      limitToDirectReports: boolean;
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
          where: AuthorizationRepository.pendingLoanScope(userId, userEmployeeId),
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
              required: true,
              where: employeeWhere ?? {},
              include: [
                { model: Department, as: 'department', attributes: ['id', 'name', 'description'] },
                { model: JobRole, as: 'jobRole', attributes: ['id', 'title', 'description'] },
              ],
            },
          ],
          order: [['createdAt', 'DESC']],
        });
      case 'LEAVES': {
        return Leave.findAndCountAll({
          where: { status: 'PENDING_APPROVAL', ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}) },
          limit: rows,
          offset: offset,
          include: [
            {
              model: Employee,
              as: 'employee',
              attributes: ['id', 'firstName', 'lastName'],
              where: limitToDirectReports ? { supervisorId: userEmployeeId } : undefined,
              required: true,
            },
          ],
          order: [['createdAt', 'DESC']],
          distinct: true,
        });
      }
      case 'EMPLOYEES': {
        return EmployeeChangeRequest.findAndCountAll({
          where: {
            status: 'PENDING_APPROVAL',
            requestedBy: { [Op.ne]: userId },
            ...(userEmployeeId ? { employeeId: { [Op.ne]: userEmployeeId } } : {}),
          },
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
