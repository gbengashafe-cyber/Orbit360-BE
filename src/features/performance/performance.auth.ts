import { NextFunction, Request, Response } from 'express';
import { Employee } from '../employee/employee.model';
import { ApiError } from '../../utils/api-error';

export const PERFORMANCE_PERMISSIONS = {
  viewDashboard: 'VIEW_PERFORMANCE_DASHBOARD',
  viewOwn: 'VIEW_OWN_PERFORMANCE',
  viewGoals: 'VIEW_PERFORMANCE_GOALS',
  viewTeam: 'VIEW_PERFORMANCE_TEAM',
  viewAllGoals: 'VIEW_ALL_PERFORMANCE_GOALS',
  manageGoals: 'MANAGE_PERFORMANCE_GOALS',
  viewCycles: 'VIEW_PERFORMANCE_CYCLES',
  manageCycles: 'MANAGE_PERFORMANCE_CYCLES',
  approveCycles: 'APPROVE_PERFORMANCE_CYCLES',
  viewAppraisals: 'VIEW_PERFORMANCE_APPRAISALS',
  viewAllAppraisals: 'VIEW_ALL_PERFORMANCE_APPRAISALS',
  manageAppraisals: 'MANAGE_PERFORMANCE_APPRAISALS',
  approveAppraisals: 'APPROVE_PERFORMANCE_APPRAISALS',
} as const;

const hasPermission = (req: Request, permission: string) =>
  req.user?.role?.toUpperCase() === 'ADMIN' ||
  Boolean(req.user?.permissions?.some((item) => item.toUpperCase() === permission.toUpperCase()));

export const requireAnyPerformancePermission =
  (...permissions: string[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (permissions.some((permission) => hasPermission(req, permission))) return next();
    throw ApiError.forbidden('You are not authorized to access performance records');
  };

export const isPerformanceAdmin = (req: Request) => req.user?.role?.toUpperCase() === 'ADMIN';

export const canViewAllPerformance = (req: Request) =>
  isPerformanceAdmin(req) ||
  hasPermission(req, PERFORMANCE_PERMISSIONS.viewDashboard) ||
  hasPermission(req, PERFORMANCE_PERMISSIONS.viewTeam) ||
  hasPermission(req, PERFORMANCE_PERMISSIONS.viewAllGoals) ||
  hasPermission(req, PERFORMANCE_PERMISSIONS.viewAllAppraisals);

export const requesterEmployee = async (req: Request) => {
  if (!req.user?.employeeRecord?.id) return null;
  return Employee.findByPk(req.user.employeeRecord.id, { attributes: ['id', 'companyId', 'supervisorId'] });
};

export const assertEmployeeAccess = async (req: Request, employeeId: number, { write = false } = {}) => {
  const employee = await Employee.findByPk(employeeId, { attributes: ['id', 'companyId', 'supervisorId'] });
  if (!employee) throw ApiError.notFound('Employee not found');

  const requester = await requesterEmployee(req);
  if (!requester || requester.companyId !== employee.companyId) {
    throw ApiError.forbidden('You are not authorized to access this employee performance record');
  }

  if (isPerformanceAdmin(req)) return employee;

  const ownRecord = requester.id === employee.id;
  const managesRecord = requester.id === employee.supervisorId;
  const managerPermission =
    hasPermission(req, PERFORMANCE_PERMISSIONS.manageGoals) || hasPermission(req, PERFORMANCE_PERMISSIONS.manageAppraisals);
  const viewPermission = canViewAllPerformance(req);

  if (ownRecord && (!write || hasPermission(req, PERFORMANCE_PERMISSIONS.viewOwn))) return employee;
  if (managesRecord && (managerPermission || viewPermission)) return employee;
  if (!write && viewPermission) return employee;

  throw ApiError.forbidden('You are not authorized to access this employee performance record');
};

export const assertRequesterIdentity = (req: Request, suppliedId: number | string | undefined, field: string) => {
  const requesterId = req.user?.employeeRecord?.id;
  if (!requesterId || suppliedId == null || Number(suppliedId) !== Number(requesterId)) {
    throw ApiError.forbidden(`${field} must match the authenticated employee`);
  }
};

export const assertManagerIdentity = async (req: Request, employeeId: number, suppliedManagerId: number | string | undefined) => {
  const employee = await assertEmployeeAccess(req, employeeId, { write: true });
  if (isPerformanceAdmin(req)) return employee;
  if (suppliedManagerId != null && Number(suppliedManagerId) !== Number(req.user?.employeeRecord?.id)) {
    throw ApiError.forbidden('Manager identity must match the authenticated user');
  }
  if (employee.supervisorId !== req.user?.employeeRecord?.id) {
    throw ApiError.forbidden('The authenticated user is not the employee manager');
  }
  return employee;
};

export const requireCompanyScopedCycleAccess = () => {
  throw ApiError.forbidden('Performance cycles require an approved company-scoped authorization contract');
};

export const requireCompanyScopedDashboardAccess = () => {
  throw ApiError.forbidden('Performance aggregates require an approved company-scoped authorization contract');
};

export const kpiCompanyId = async (req: Request) => {
  const requester = await requesterEmployee(req);
  if (!requester?.companyId) throw ApiError.forbidden('KPI access requires verified organizational authorization');
  return requester.companyId;
};

export const requireKpiCompanyAccess = async (req: Request, _res: Response, next: NextFunction) => {
  await kpiCompanyId(req);
  next();
};
