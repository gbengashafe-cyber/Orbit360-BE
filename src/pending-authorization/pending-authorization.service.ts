import { EmployeeRepository } from '../features/employee/employee.repository';
import { ApiError } from '../utils/api-error';
import { AuthorizationRepository } from './pending-authorization.repository';

export type PendingModuleItemsProps = {
  moduleName: string;
  page: number;
  rows: number;
  userId: number;
  userEmployeeId: number;
  canManageEmployees: boolean;
  isUserAdmin: boolean;
  userIsSupervisor: boolean;
  isHr: boolean;
  usersPermissions: string[];
};

export class AuthorizationService {
  static readonly getGroupedPending = async ({
    page,
    rows,
    permissions,
    employeeId,
  }: {
    page: number;
    rows: number;
    permissions: string[];
    employeeId?: number;
  }) => {
    const canApproveLoans = permissions.includes('APPROVE_LOANS');
    const canApproveEmployees = permissions.includes('APPROVE_EMPLOYEES') && permissions.includes('MANAGE_EMPLOYEES');
    const [loans, leaves, employees] = await Promise.all([
      canApproveLoans ? AuthorizationRepository.getPendingLoans(rows) : [],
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
    const authorizedModules = userPermissions
      .filter((perm) => perm.startsWith('APPROVE_'))
      .map((perm) => perm.replace('APPROVE_', ''))
      .filter((module) => !['USERS', 'JOB_ROLES', 'DEPARTMENTS', 'COMPANIES'].includes(module));
    if (isUserAdmin) authorizedModules.push('USERS', 'JOB ROLES', 'DEPARTMENTS', 'COMPANIES');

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

    const results = await AuthorizationRepository.getCountsByModules(
      authorizedModules,
      userId,
      userEmployeeId,
      userPermissions.includes('APPROVE_TRAINING_REQUESTS'),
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
  }: BaseRepositoryParams & Omit<PendingModuleItemsProps, 'exemptHrItems'>) => {
    const moduleName = requestedModuleName.toUpperCase();
    const isAdminModule = userAdminModules.includes(moduleName);
    if (isAdminModule && !isUserAdmin) {
      throw ApiError.forbidden('Only user administrators can review these requests');
    }

    const isNotAdminModuleAndNotAnEmployee = !isAdminModule && !userEmployeeId;

    if (isNotAdminModuleAndNotAnEmployee) {
      throw ApiError.forbidden('Only employees can review these requests');
    }

    if (['TRAINING REQUESTS', 'LEAVES'].includes(moduleName) && userIsSupervisor) {
      usersPermissions.push('APPROVE_TRAINING_REQUESTS');
      usersPermissions.push('APPROVE_LEAVES');
    }

    if (!isAdminModule) {
      this.hasModuleApprovalPermission({ moduleName, usersPermissions });
    }

    const result = await AuthorizationRepository.getPendingByModule({
      moduleName,
      page,
      rows,
      userEmployeeId,
      canManageEmployees,
      userId,
      isHr,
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
  }) => {
    const requiredPermission = `APPROVE_${moduleName.split(' ').join('_').toUpperCase()}`;

    const hasPermission = usersPermissions.includes(requiredPermission);

    if (!hasPermission) {
      throw ApiError.forbidden(`You do not have permission to approve ${moduleName}.`);
    }
  };
}
