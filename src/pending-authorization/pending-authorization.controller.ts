import { Request, Response } from 'express';
import { ApiResponse } from '../utils/api-response';
import { AuthorizationService } from './pending-authorization.service';
import { ApiError } from '../utils/api-error';

export class AuthorizationController {
  static readonly getDashboard = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;

    const result = await AuthorizationService.getGroupedPending({
      page,
      rows,
      permissions: req.user?.permissions || [],
      employeeId: req.user?.employeeRecord?.id,
    });
    res.json(ApiResponse({ ...result, message: '' }));
  };

  static readonly getCounts = async (req: Request, res: Response) => {
    const permissions = req.user?.permissions || [];
    const userId = req.user?.id as number;
    const userEmployeeId = req.user?.employeeRecord?.id as number;
    const isUserAdmin = req.user?.profileType === 'ADMIN' && req.user?.permissionSet === 'USER_ADMIN';

    const data = await AuthorizationService.getBadgeCounts(permissions, userId, userEmployeeId, isUserAdmin);

    return res.json(ApiResponse({ data }));
  };

  static readonly getModulePending = async (req: Request, res: Response) => {
    const { moduleName } = req.params;
    const { page, rows } = req.pagination;
    const userId = req.user?.id as number;
    const userEmployeeId = req.user?.employeeRecord?.id as number;
    const canManageEmployees = !!req.user?.permissions?.includes('MANAGE_EMPLOYEES');
    const isUserAdmin = req.user?.profileType === 'ADMIN' && req.user?.permissionSet === 'USER_ADMIN';
    const isAdminChanges = ['USER CHANGES', 'JOB ROLE CHANGES', 'DEPARTMENT CHANGES', 'COMPANY CHANGES'].includes(
      moduleName.toUpperCase(),
    );

    if (isAdminChanges && !isUserAdmin) {
      throw ApiError.forbidden('Only user administrators can review these requests');
    }

    if (moduleName.toUpperCase() === 'LEAVES' && !userEmployeeId && !canManageEmployees) {
      throw ApiError.forbidden('You do not have permission to access leave requests');
    }

    if (!isAdminChanges && !['LEAVES', 'TRAINING REQUESTS'].includes(moduleName.toLocaleUpperCase())) {
      hasModuleApprovalPermission({ moduleName, req });
    }

    const result = await AuthorizationService.getPendingModuleItems({
      moduleName,
      page,
      rows,
      userId,
      userEmployeeId,
      canManageEmployees,
    });

    return res.json(
      ApiResponse({
        message: `Pending ${moduleName} items retrieved`,
        ...result,
      }),
    );
  };
}

const hasModuleApprovalPermission = ({ moduleName, req }) => {
  const requiredPermission = `APPROVE_${moduleName.split(' ').join('_').toUpperCase()}`;

  const hasPermission = req.user?.permissions?.includes(requiredPermission);

  if (!hasPermission) {
    throw ApiError.forbidden(`You do not have permission to approve ${moduleName}.`);
  }
};
