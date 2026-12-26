import { EmployeeRepository } from '../features/employee/employee.repository';
import { userAdminModules } from '../features/users/user-change-request.service';
import { BaseRepositoryParams } from '../types/repository-params.type';
import { ApiError } from '../utils/api-error';
import { AuthorizationRepository } from './pending-authorization.repository';
import { hrEmployeeWhere, optionalHrEmployeeWhere } from '../dashboard/hr-dashboard/hr-workflow-scope';

export type PendingModuleItemsProps = {
  moduleName: string;
  userId: number;
  userEmployeeId: number;
  isUserAdmin: boolean;
  userIsSupervisor: boolean;
  limitToDirectReports: boolean;
  usersPermissions: string[];
};

export class AuthorizationService {
  static readonly getGroupedPending = async ({
    page,
    rows,
    permissions,
    employeeId,
    userId,
  }: {
    page: number;
    rows: number;
    permissions: string[];
    employeeId?: number;
    userId?: number;
  }) => {
    const canApproveLoans = permissions.includes('APPROVE_LOANS');
    const loanEmployeeWhere = canApproveLoans && userId ? await optionalHrEmployeeWhere(userId) : null;
    const canApproveEmployees = permissions.includes('APPROVE_EMPLOYEES') && permissions.includes('MANAGE_EMPLOYEES');
    const [loans, leaves, employees] = await Promise.all([
      canApproveLoans && userId && loanEmployeeWhere
        ? AuthorizationRepository.getPendingLoans({
            limit: rows,
            userId,
            userEmployeeId: employeeId,
            employeeWhere: loanEmployeeWhere,
          })
        : [],
      employeeId ? AuthorizationRepository.getPendingLeaves({ limit: rows, supervisorId: employeeId }) : [],
      canApproveEmployees ? AuthorizationRepository.getPendingEmployees(rows) : [],
    ]);

    const allItems = [
      ...loans.map((item) => ({ ...item, entityType: 'loans' })),
      ...leaves.map((item) => ({ ...item, entityType: 'leaves' })),
      ...employees.map((item) => ({ ...item, entityType: 'employees' })),
    ];

    allItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const startIndex = (page - 1) * rows;
    const paginatedSubset = allItems.slice(startIndex, startIndex + rows);

    const grouped = paginatedSubset.reduce(
      (acc: any, item: any) => {
        const { entityType, ...data } = item;
        if (!acc[entityType]) acc[entityType] = [];
        acc[entityType].push(data);
        return acc;
      },
      { loans: [], leaves: [], employees: [] },
    );

    return {
      data: grouped,
      pagination: {
        totalOnPage: paginatedSubset.length,
        page,
        rows,
      },
    };
  };

  static readonly getBadgeCounts = async (
    userPermissions: string[],
    userId: number,
    userEmployeeId: number,
    isUserAdmin = false,
  ) => {
    let authorizedModules = userPermissions
      .filter((perm) => perm.startsWith('APPROVE_'))
      .map((perm) => perm.replace('APPROVE_', ''))
      .filter((module) => !userAdminModules.includes(module));
    if (isUserAdmin) authorizedModules.push(...userAdminModules);

    const loanEmployeeWhere = authorizedModules.includes('LOANS') ? await optionalHrEmployeeWhere(userId) : null;
    if (authorizedModules.includes('LOANS') && !loanEmployeeWhere) {
      authorizedModules = authorizedModules.filter((module) => module !== 'LOANS');
    }

    const exitEmployeeWhere = authorizedModules.includes('EXITS') ? await optionalHrEmployeeWhere(userId) : null;
    if (authorizedModules.includes('EXITS') && !exitEmployeeWhere) {
      authorizedModules = authorizedModules.filter((module) => module !== 'EXITS');
    }

    // If the user is a supervisor, add leaves module
    const supervisorSearch = userEmployeeId
      ? await EmployeeRepository.readWithNoCompany({
          filters: { supervisorId: userEmployeeId },
          rows: 1,
          page: 1,
        })
      : null;

    if (supervisorSearch?.count) {
      authorizedModules.push('LEAVES');
      authorizedModules.push('TRAINING_REQUESTS');
    }

    if (authorizedModules.length === 0) {
      return { total: 0, breakdown: {} };
    }

    const trainingScope = {
      supervisorEmployeeId: supervisorSearch?.count ? userEmployeeId : undefined,
      includeHrApprovals: userPermissions.includes('APPROVE_TRAINING_REQUESTS'),
    };

    const results = await AuthorizationRepository.getCountsByModules(
      authorizedModules,
      userId,
      userEmployeeId,
      trainingScope,
      loanEmployeeWhere ? { employeeWhere: loanEmployeeWhere, userId, userEmployeeId } : undefined,
      exitEmployeeWhere ?? undefined,
    );

    const breakdown: Record<string, number> = {};
    let total = 0;

    results.forEach(({ key, count }) => {
      breakdown[key] = count;
      total += count;
    });

    return { total, breakdown };
  };

  static readonly getCheckerHistory = async (checkerId: number, page = 1, rows = 25) => {
    const { loans } = await AuthorizationRepository.getApprovedByChecker(checkerId, rows);

    const groupedData = {
      loans: {
        loans,
      },
    };

    return {
      success: true,
      data: groupedData,
      summary: {
        totalItems: loans.length,
        checkerId,
        page,
      },
    };
  };

  static readonly getPendingModuleItems = async ({
    moduleName: requestedModuleName,
    userId,
    userEmployeeId,
    isUserAdmin,
    usersPermissions,
    userIsSupervisor,
    page,
    rows,
  }: BaseRepositoryParams & Omit<PendingModuleItemsProps, 'limitToDirectReports'>) => {
    const moduleName = requestedModuleName.toUpperCase();
    const isAdminModule = userAdminModules.includes(moduleName);
    if (isAdminModule && !isUserAdmin) {
      throw ApiError.forbidden('Only user administrators can review these requests');
    }

    const isNotAdminModuleAndNotAnEmployee = !isAdminModule && !userEmployeeId;

    if (isNotAdminModuleAndNotAnEmployee) {
      throw ApiError.forbidden('Only employees can review these requests');
    }

    let limitToDirectReports = true;
    if (moduleName === 'LEAVES') {
      limitToDirectReports = !usersPermissions?.includes('APPROVE_EMPLOYEES');
    }

    if (moduleName === 'TRAINING REQUESTS') {
      limitToDirectReports = !usersPermissions?.includes('APPROVE_TRAINING_REQUESTS');
    }

    const trainingScope = {
      supervisorEmployeeId: userIsSupervisor ? userEmployeeId : undefined,
      includeHrApprovals: usersPermissions.includes('APPROVE_TRAINING_REQUESTS'),
    };

    const supervisorsCanAccess = ['TRAINING REQUESTS', 'LEAVES'].includes(moduleName);
    if (supervisorsCanAccess && userIsSupervisor) {
      usersPermissions.push('APPROVE_TRAINING_REQUESTS');
      usersPermissions.push('APPROVE_LEAVES');
    }

    if (!isAdminModule && !this.hasModuleApprovalPermission({ moduleName, usersPermissions })) {
      throw ApiError.forbidden(`You do not have permission to approve ${moduleName}.`);
    }

    const employeeWhere = ['LOANS', 'EXITS'].includes(moduleName) ? await hrEmployeeWhere(userId) : undefined;
    const result = await AuthorizationRepository.getPendingByModule({
      moduleName,
      page,
      rows,
      userEmployeeId,
      userId,
      limitToDirectReports,
      trainingScope,
      employeeWhere,
    });

    if (!result) {
      throw ApiError.badRequest(`No authorization setup found for module type: ${moduleName}`);
    }

    return {
      data: result.rows,
      pagination: {
        total: result.count,
        page,
        rows,
        pages: Math.ceil(result.count / rows),
      },
    };
  };

  static readonly hasModuleApprovalPermission = ({
    moduleName,
    usersPermissions,
  }: {
    moduleName: string;
    usersPermissions: string[];
  }): boolean => {
    const requiredPermission = `APPROVE_${moduleName.split(' ').join('_').toUpperCase()}`;

    const hasPermission = usersPermissions.includes(requiredPermission);

    return hasPermission;
  };
}
