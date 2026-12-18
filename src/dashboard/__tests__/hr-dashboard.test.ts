import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { Op } from 'sequelize';
import { Company } from '../../features/company/company.model';
import { Employee } from '../../features/employee/employee.model';
import { Leave } from '../../features/leave/leave.model';
import { Loan } from '../../features/loans/loan.model';
import { TrainingRequest } from '../../features/training/training-request.model';
import { DashboardRepository } from '../dashboard.repository';
import { DashboardService } from '../dashboard.service';
import { HrOrganizationalScope } from '../hr-dashboard/hr-organizational-scope.model';
import { HrOrganizationalScopeService } from '../hr-dashboard/hr-organizational-scope.service';

afterEach(() => mock.restoreAll());

const filters = { from: '2026-01-01', to: '2026-03-31' };

const mockDashboardQueries = () => {
  mock.method(Company, 'findAll', async () => [] as any);
  mock.method(DashboardRepository, 'getDepartmentOptions', async () => [] as any);
  mock.method(DashboardRepository, 'getWorkforceSummary', async () => ({
    totalWorkforce: 8,
    activeEmployees: 7,
    suspendedEmployees: 1,
  }));
  mock.method(DashboardRepository, 'getEmployeesOnLeaveToday', async () => 2);
  mock.method(DashboardRepository, 'getGenderDistribution', async () => [{ name: 'F', value: '5' }] as any);
  mock.method(DashboardRepository, 'getCompanyDistribution', async () => []);
  mock.method(DashboardRepository, 'getDepartmentDistribution', async () => []);
  mock.method(DashboardRepository, 'getTenureDistribution', async () => [] as any);
};

describe('HR analytics authorization and metrics', () => {
  it('denies a user with no effective organizational assignment', async () => {
    mock.method(HrOrganizationalScope, 'findAll', async () => [] as any);
    await assert.rejects(HrOrganizationalScopeService.require(7), /No active HR organizational assignment/);
  });

  it('rejects a manipulated SBU outside an officer assignment before querying metrics', async () => {
    mock.method(HrOrganizationalScopeService, 'require', async () => ({ groupWide: false, companyIds: [11] }));
    await assert.rejects(
      DashboardService.getDashboard({
        user: { id: 7, permissions: ['VIEW_HR_ANALYTICS'], employeeRecord: { id: 0, companyId: 11 } },
        filters: { ...filters, companyId: 12 },
      }),
      /only view analytics for their current SBU/,
    );
  });

  it('returns group hiring to an unfiltered group-wide manager and fills genuine zero months', async () => {
    mock.method(HrOrganizationalScopeService, 'require', async () => ({ groupWide: true, companyIds: [] }));
    mockDashboardQueries();
    mock.method(DashboardRepository, 'getNewHires', async () => 3);
    mock.method(DashboardRepository, 'getHiringTrend', async () => [{ month: '2026-02', value: '3' }] as any);

    const result = await DashboardService.getDashboard({
      user: { id: 8, permissions: ['VIEW_HR_ANALYTICS'] },
      filters,
    });

    assert.deepEqual(result.snapshot, {
      totalWorkforce: 8,
      activeEmployees: 7,
      suspendedEmployees: 1,
      employeesOnLeaveToday: 2,
    });
    assert.deepEqual(result.period.newHires, { state: 'available', value: 3 });
    assert.deepEqual(result.hiringTrend, {
      state: 'available',
      scope: 'group',
      data: [
        { month: '2026-01', value: 0 },
        { month: '2026-02', value: 3 },
        { month: '2026-03', value: 0 },
      ],
    });
  });

  it('locks an officer to the current SBU and returns its hiring trend', async () => {
    mock.method(HrOrganizationalScopeService, 'require', async () => ({ groupWide: false, companyIds: [11] }));
    mockDashboardQueries();
    mock.method(DashboardRepository, 'getNewHires', async (_scope: any, scopedFilters: any) => {
      assert.equal(scopedFilters.companyId, 11);
      return 2;
    });
    mock.method(DashboardRepository, 'getHiringTrend', async (_scope: any, scopedFilters: any) => {
      assert.equal(scopedFilters.companyId, 11);
      return [{ month: '2026-01', value: '2' }] as any;
    });

    const result = await DashboardService.getDashboard({
      user: { id: 9, permissions: ['VIEW_HR_ANALYTICS'], employeeRecord: { id: 0, companyId: 11 } },
      filters,
    });

    assert.equal(result.effectiveFilters.companyId, 11);
    assert.deepEqual(result.period.newHires, { state: 'available', value: 2 });
    assert.equal(result.hiringTrend.scope, 'sbu');
    assert.deepEqual(result.hiringTrend.data, [
      { month: '2026-01', value: 2 },
      { month: '2026-02', value: 0 },
      { month: '2026-03', value: 0 },
    ]);
  });

  it('separates total workforce, active employment and employment suspension', async () => {
    mock.method(Employee, 'findOne', async (options: any) => {
      assert.deepEqual(options.where.status[Op.in], ['ACTIVE', 'ON_LEAVE', 'SUSPENDED']);
      const expressions = options.attributes.map((attribute: any) => attribute[0]?.val ?? '').join(' ');
      assert.match(expressions, /ACTIVE.*ON_LEAVE/);
      assert.match(expressions, /SUSPENDED/);
      return { totalWorkforce: '5', activeEmployees: '4', suspendedEmployees: '1' } as any;
    });
    assert.deepEqual(await DashboardRepository.getWorkforceSummary({ groupWide: false, companyIds: [4] }, filters), {
      totalWorkforce: 5,
      activeEmployees: 4,
      suspendedEmployees: 1,
    });
  });

  it('counts leave by approved date overlap and enforces loan maker-checker exclusions', async () => {
    mock.method(Leave, 'count', async (options: any) => {
      assert.equal(options.where.status, 'approved');
      assert.equal(options.where.startDate[Op.lte], '2026-12-05');
      assert.equal(options.where.endDate[Op.gte], '2026-12-05');
      assert.deepEqual(options.include[0].where.status[Op.in], ['ACTIVE', 'ON_LEAVE']);
      return 2;
    });
    assert.equal(
      await DashboardRepository.getEmployeesOnLeaveToday({ groupWide: false, companyIds: [4] }, filters, '2026-12-05'),
      2,
    );

    mock.method(Loan, 'count', async (options: any) => {
      assert.equal(options.where.status, 'PENDING_APPROVAL');
      assert.equal(options.where.employeeId[Op.ne], 44);
      assert.equal(options.where.reviewedBy[Op.ne], 99);
      assert.deepEqual(options.include[0].where.companyId[Op.in], [4]);
      return 1;
    });
    assert.equal(
      await DashboardRepository.getPendingLoans({ groupWide: false, companyIds: [4] }, filters, 'PENDING_APPROVAL', 99, 44),
      1,
    );
  });

  it('counts training backlogs through the registered employee association alias', async () => {
    mock.method(TrainingRequest, 'count', async (options: any) => {
      assert.equal(options.where.status, 'PENDING_HR_REVIEW');
      assert.equal(options.include[0].as, 'employee');
      assert.deepEqual(options.include[0].where.companyId[Op.in], [4]);
      return 3;
    });

    assert.equal(
      await DashboardRepository.getPendingTraining({ groupWide: false, companyIds: [4] }, filters, 'PENDING_HR_REVIEW'),
      3,
    );
  });
});
