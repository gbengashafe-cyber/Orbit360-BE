import { Op } from 'sequelize';
import { ApiError } from '../utils/api-error';
import { Company } from '../features/company/company.model';
import { Department } from '../features/department/department.model';
import { Employee } from '../features/employee/employee.model';
import { listRequests } from '../features/staff-movement/staff-movement.requests';
import { DashboardRepository, DashboardStatsParams } from './dashboard.repository';
import { HrOrganizationalScopeService, HrScopeCoverage, lagosToday } from './hr-dashboard/hr-organizational-scope.service';

interface DashboardUser {
  id: number;
  permissions: string[];
  employeeRecord?: { id: number; companyId?: number };
}

const permissionSet = (user: DashboardUser) => new Set((user.permissions ?? []).map((value) => value.toUpperCase()));

const monthKeys = (from: string, to: string) => {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  const keys: string[] = [];
  const cursor = new Date(Date.UTC(fromYear, fromMonth - 1, 1));
  const end = new Date(Date.UTC(toYear, toMonth - 1, 1));
  while (cursor <= end) {
    keys.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
};

const normalizeDistribution = (rows: Array<{ name: string; value: string | number }>) =>
  rows.map((row) => ({ ...row, value: Number(row.value) }));

const filtersMatchMovement = (item: any, filters: DashboardStatsParams) => {
  if (filters.companyId && Number(item.current?.companyId) !== filters.companyId) {
    return false;
  }
  if (filters.departmentId && Number(item.current?.departmentId) !== filters.departmentId) {
    return false;
  }
  return true;
};

export class DashboardService {
  private static officerFilters(scope: HrScopeCoverage, user: DashboardUser, filters: DashboardStatsParams) {
    if (scope.groupWide) {
      return filters;
    }
    const employeeCompanyId = Number(user.employeeRecord?.companyId);
    let companyId =
      employeeCompanyId && HrOrganizationalScopeService.covers(scope, employeeCompanyId) ? employeeCompanyId : undefined;
    if (!companyId && scope.companyIds.length === 1) {
      companyId = scope.companyIds[0];
    }
    if (!companyId) {
      throw ApiError.forbidden('HR Officer current SBU is not covered by an active analytics assignment');
    }
    if (filters.companyId && filters.companyId !== companyId) {
      throw ApiError.forbidden('HR Officers can only view analytics for their current SBU');
    }
    return { ...filters, companyId };
  }

  private static async validateScopeFilters(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    if (filters.companyId && !HrOrganizationalScopeService.covers(scope, filters.companyId)) {
      throw ApiError.forbidden('SBU is outside your HR organizational assignment');
    }
    if (filters.departmentId && !filters.companyId) {
      throw ApiError.badRequest('Select an SBU before selecting a department');
    }
    if (filters.departmentId) {
      const department = await Department.findOne({ where: { id: filters.departmentId, companyId: filters.companyId } });
      if (!department) {
        throw ApiError.forbidden('Department is outside the selected authorized SBU');
      }
    }
  }

  private static async filterOptions(scope: HrScopeCoverage, companyId?: number) {
    const companies = await Company.findAll({
      where: scope.groupWide ? {} : { id: { [Op.in]: scope.companyIds } },
      attributes: ['id', 'name'],
      order: [['name', 'ASC']],
    });
    const departments = companyId ? await DashboardRepository.getDepartmentOptions(companyId) : [];
    return { companies, departments };
  }

  private static async movementBacklog(userId: number, filters: DashboardStatsParams) {
    const matching: unknown[] = [];
    for (let page = 1; ; page += 1) {
      const result = (await listRequests(userId, { view: 'assigned', page, rows: 100 })) as any;
      matching.push(...result.rows.filter((item: any) => filtersMatchMovement(item, filters)));
      if (page * 100 >= result.total) {
        break;
      }
    }
    return matching.length;
  }

  private static async operations(user: DashboardUser, scope: HrScopeCoverage, filters: DashboardStatsParams) {
    const permissions = permissionSet(user);
    const cards: Array<{ key: string; label: string; count: number; href: string }> = [];
    const actorEmployeeId = user.employeeRecord?.id;

    if (actorEmployeeId) {
      cards.push({
        key: 'leave-approvals',
        label: 'Leave approvals',
        count: await DashboardRepository.getPendingLeaveApprovals(scope, filters, actorEmployeeId),
        href: '/leave-approvals',
      });
    }
    if (permissions.has('MANAGE_LOANS')) {
      cards.push({
        key: 'loan-reviews',
        label: 'Loan reviews',
        count: await DashboardRepository.getPendingLoans(scope, filters, 'PENDING_REVIEW', user.id, actorEmployeeId),
        href: '/Cooperative',
      });
    }
    if (permissions.has('APPROVE_LOANS')) {
      cards.push({
        key: 'loan-approvals',
        label: 'Loan approvals',
        count: await DashboardRepository.getPendingLoans(scope, filters, 'PENDING_APPROVAL', user.id, actorEmployeeId),
        href: '/Cooperative',
      });
    }
    if (permissions.has('MANAGE_TRAINING_REQUESTS')) {
      cards.push({
        key: 'training-reviews',
        label: 'Training reviews',
        count: await DashboardRepository.getPendingTraining(scope, filters, 'PENDING_HR_REVIEW'),
        href: '/training-request-reviews',
      });
    }
    if (permissions.has('APPROVE_TRAINING_REQUESTS')) {
      cards.push({
        key: 'training-approvals',
        label: 'Training approvals',
        count: await DashboardRepository.getPendingTraining(scope, filters, 'PENDING_HR_APPROVAL'),
        href: '/training-request-reviews',
      });
    }
    if (permissions.has('MANAGE_ONBOARDING')) {
      cards.push({
        key: 'onboarding',
        label: 'Onboarding reviews',
        count: await DashboardRepository.getPendingOnboarding(scope, filters),
        href: '/Onboarding',
      });
    }
    const hasMovementCapability = permissions.has('REVIEW_STAFF_MOVEMENT') || permissions.has('APPROVE_STAFF_MOVEMENT');
    const hasActiveMovementIdentity =
      actorEmployeeId && hasMovementCapability
        ? Boolean(await Employee.count({ where: { id: actorEmployeeId, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] } } }))
        : false;
    if (hasActiveMovementIdentity) {
      cards.push({
        key: 'staff-movement',
        label: 'Staff Movement',
        count: await this.movementBacklog(user.id, filters),
        href: '/staff-movement?view=assigned',
      });
    }
    return cards;
  }

  static async getDashboard({ user, filters }: { user: DashboardUser; filters: DashboardStatsParams }) {
    const scope = await HrOrganizationalScopeService.require(user.id);
    const effectiveFilters = this.officerFilters(scope, user, filters);
    await this.validateScopeFilters(scope, effectiveFilters);
    const today = lagosToday();

    const [
      options,
      workforce,
      employeesOnLeaveToday,
      genderDistribution,
      companyDistribution,
      departmentDistribution,
      tenureDistribution,
      operations,
    ] = await Promise.all([
      this.filterOptions(scope, effectiveFilters.companyId),
      DashboardRepository.getWorkforceSummary(scope, effectiveFilters),
      DashboardRepository.getEmployeesOnLeaveToday(scope, effectiveFilters, today),
      DashboardRepository.getGenderDistribution(scope, effectiveFilters),
      DashboardRepository.getCompanyDistribution(scope, effectiveFilters),
      DashboardRepository.getDepartmentDistribution(scope, effectiveFilters),
      DashboardRepository.getTenureDistribution(scope, effectiveFilters, today),
      this.operations(user, scope, effectiveFilters),
    ]);

    const [hireCount, rawTrend] = await Promise.all([
      DashboardRepository.getNewHires(scope, effectiveFilters),
      DashboardRepository.getHiringTrend(scope, effectiveFilters),
    ]);
    const values = new Map(rawTrend.map((row) => [row.month, Number(row.value)]));
    const newHires = { state: 'available' as const, value: hireCount };
    let hiringScope: 'group' | 'sbu' | 'department' = 'group';
    if (effectiveFilters.departmentId) {
      hiringScope = 'department';
    } else if (effectiveFilters.companyId) {
      hiringScope = 'sbu';
    }
    const hiringTrend = {
      state: 'available' as const,
      scope: hiringScope,
      data: monthKeys(effectiveFilters.from, effectiveFilters.to).map((month) => ({
        month,
        value: values.get(month) ?? 0,
      })),
    };

    return {
      access: { groupWide: scope.groupWide, companyIds: scope.companyIds },
      effectiveFilters: { ...effectiveFilters, asOf: today },
      filterOptions: options,
      snapshot: { ...workforce, employeesOnLeaveToday },
      period: { newHires },
      hiringTrend,
      distributions: {
        gender: normalizeDistribution(genderDistribution).map((row) => ({
          ...row,
          name: ({ M: 'Male', F: 'Female', UNKNOWN: 'Unknown' } as Record<string, string>)[row.name] ?? row.name,
        })),
        companies: companyDistribution,
        departments: departmentDistribution,
        tenure: normalizeDistribution(tenureDistribution),
      },
      operations,
      deferred: ['attrition', 'exitAnalytics', 'historicalHeadcount', 'employmentType'],
    };
  }
}
