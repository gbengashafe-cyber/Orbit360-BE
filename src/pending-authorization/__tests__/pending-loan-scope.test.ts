import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { Op } from 'sequelize';
import { HrOrganizationalScopeService } from '../../dashboard/hr-dashboard/hr-organizational-scope.service';
import { EmployeeRepository } from '../../features/employee/employee.repository';
import { Loan } from '../../features/loans/loan.model';
import { AuthorizationRepository } from '../pending-authorization.repository';
import { AuthorizationService } from '../pending-authorization.service';

afterEach(() => mock.restoreAll());

describe('pending loan authorization scope', () => {
  it('applies SBU, owner and reviewer maker-checker restrictions to the authorization queue', async () => {
    let query: any;
    mock.method(Loan, 'findAndCountAll', async (options: any) => {
      query = options;
      return { count: 0, rows: [] } as any;
    });
    const employeeWhere = { companyId: { [Op.in]: [10] } };

    await AuthorizationRepository.getPendingByModule({
      moduleName: 'LOANS',
      page: 1,
      rows: 10,
      userId: 6,
      userEmployeeId: 106,
      limitToDirectReports: true,
      employeeWhere,
    });

    assert.equal(query.where.status, 'PENDING_APPROVAL');
    assert.equal(query.where.reviewedBy[Op.ne], 6);
    assert.equal(query.where.employeeId[Op.ne], 106);
    assert.equal(query.include[0].required, true);
    assert.deepEqual(query.include[0].where, employeeWhere);
  });

  it('does not expose a loan count or grouped queue without an effective assignment', async () => {
    mock.method(HrOrganizationalScopeService, 'resolve', async () => null);
    mock.method(EmployeeRepository, 'readWithNoCompany', async () => ({ count: 0 }) as any);
    mock.method(AuthorizationRepository, 'getPendingLoans', async () => {
      throw new Error('Unscoped loan queue must not be loaded');
    });
    mock.method(AuthorizationRepository, 'getPendingLeaves', async () => []);
    mock.method(AuthorizationRepository, 'getCountsByModules', async (modules: string[]) => {
      assert.equal(modules.includes('LOANS'), false);
      return [];
    });

    const grouped = await AuthorizationService.getGroupedPending({
      page: 1,
      rows: 10,
      permissions: ['APPROVE_LOANS'],
      employeeId: 106,
      userId: 6,
    });
    const counts = await AuthorizationService.getBadgeCounts(['APPROVE_LOANS'], 6, 106);

    assert.deepEqual(grouped.data.loans, []);
    assert.deepEqual(counts, { total: 0, breakdown: {} });
  });

  it('passes the effective reviewer scope to grouped and module loan queues', async () => {
    mock.method(HrOrganizationalScopeService, 'resolve', async () => ({ groupWide: false, companyIds: [10] }));
    mock.method(AuthorizationRepository, 'getPendingLoans', async (options: any) => {
      assert.equal(options.userId, 6);
      assert.equal(options.userEmployeeId, 106);
      assert.deepEqual(options.employeeWhere.companyId[Op.in], [10]);
      return [];
    });
    mock.method(AuthorizationRepository, 'getPendingLeaves', async () => []);
    mock.method(AuthorizationRepository, 'getPendingByModule', async (options: any) => {
      assert.deepEqual(options.employeeWhere.companyId[Op.in], [10]);
      return { count: 0, rows: [] } as any;
    });

    await AuthorizationService.getGroupedPending({
      page: 1,
      rows: 10,
      permissions: ['APPROVE_LOANS'],
      employeeId: 106,
      userId: 6,
    });
    await AuthorizationService.getPendingModuleItems({
      moduleName: 'loans',
      page: 1,
      rows: 10,
      userId: 6,
      userEmployeeId: 106,
      isUserAdmin: false,
      usersPermissions: ['APPROVE_LOANS'],
      userIsSupervisor: false,
    });
  });
});
