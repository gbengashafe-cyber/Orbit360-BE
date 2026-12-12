import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { Company } from '../../company/company.model';
import { Department } from '../../department/department.model';
import { Employee } from '../employee.model';
import { NotificationService } from '../../notifications/notification.service';
import { JobRolePermissions } from '../../permissions/permission.model';
import { MovementHrScope } from '../../staff-movement/staff-movement.models';
import { User } from '../../users/user.model';
import { scheduleEmployeeSbuReassignmentNotification } from '../employee-sbu.notifications';

afterEach(() => mock.restoreAll());

const movementScopeRows = () => {
  const rows: { get: (field: string) => number }[] = [];
  for (const userId of [10, 11]) {
    for (const companyId of [1, 2]) rows.push({ get: (field) => (field === 'userId' ? userId : companyId) });
  }
  return rows;
};

it('schedules one post-commit SBU reassignment notice per distinct scoped HR recipient', async () => {
  const transaction = {} as any;
  mock.method(MovementHrScope, 'findAll', async () => movementScopeRows() as any);
  mock.method(
    User,
    'findAll',
    async () =>
      [
        { id: 10, employeeId: 200 },
        { id: 11, employeeId: 201 },
      ] as any,
  );
  mock.method(Employee, 'findByPk', async (id: number) => ({ jobRoleId: id === 200 ? 100 : 101 }) as any);
  mock.method(JobRolePermissions, 'findOne', async () => ({ id: 1 }) as any);
  mock.method(Company, 'findByPk', async (id: number) => ({ name: id === 1 ? 'SBU A' : 'SBU B' }) as any);
  mock.method(Department, 'findByPk', async (id: number) => ({ name: id === 21 ? 'Old Department' : 'New Department' }) as any);
  const notice = mock.method(NotificationService, 'notifyAfterCommit', () => {});

  await scheduleEmployeeSbuReassignmentNotification(transaction, {
    requestId: 27,
    employeeName: 'Synthetic Employee',
    previousCompanyId: 1,
    newCompanyId: 2,
    previousDepartmentId: 21,
    newDepartmentId: 22,
    effectiveDate: '2026-12-01',
    payrollPeriod: '2026-12',
  });

  assert.equal(notice.mock.callCount(), 2);
  assert.deepEqual(
    notice.mock.calls.map((call) => (call.arguments[2] as any).userId).sort((left, right) => left - right),
    [10, 11],
  );
  for (const call of notice.mock.calls) {
    const payload = call.arguments[2] as any;
    assert.equal(call.arguments[0], transaction);
    assert.equal(call.arguments[1], 'EMPLOYEE_SBU_REASSIGNED');
    assert.deepEqual(payload, {
      recordId: 27,
      userId: payload.userId,
      employeeName: 'Synthetic Employee',
      previousCompanyName: 'SBU A',
      newCompanyName: 'SBU B',
      previousDepartmentName: 'Old Department',
      newDepartmentName: 'New Department',
      effectiveDate: '2026-12-01',
      payrollPeriod: '2026-12',
    });
  }
});
