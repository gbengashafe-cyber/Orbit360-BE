import { Op, WhereOptions } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { Employee } from '../../features/employee/employee.model';
import { HrOrganizationalScopeService } from './hr-organizational-scope.service';

export async function hrEmployeeWhere(userId: number): Promise<WhereOptions> {
  const scope = await HrOrganizationalScopeService.require(userId);
  return scope.groupWide ? {} : { companyId: { [Op.in]: scope.companyIds } };
}

export async function optionalHrEmployeeWhere(userId: number): Promise<WhereOptions | null> {
  const scope = await HrOrganizationalScopeService.resolve(userId);
  if (!scope) {
    return null;
  }
  return scope.groupWide ? {} : { companyId: { [Op.in]: scope.companyIds } };
}

export async function assertEmployeeInHrScope(userId: number, employeeId: number) {
  const [scope, employee] = await Promise.all([
    HrOrganizationalScopeService.require(userId),
    Employee.findByPk(employeeId, { attributes: ['id', 'companyId'] }),
  ]);
  if (!employee) {
    throw ApiError.notFound('Employee not found');
  }
  if (!HrOrganizationalScopeService.covers(scope, employee.companyId)) {
    throw ApiError.forbidden('Employee is outside your HR organizational assignment');
  }
  return employee;
}

export async function filterUsersInHrScopeForEmployee(userIds: number[], employeeId: number): Promise<number[]> {
  if (!userIds.length) {
    return [];
  }
  const employee = await Employee.findByPk(employeeId, { attributes: ['id', 'companyId'], logging: false });
  if (!employee) {
    return [];
  }

  const eligibility = await Promise.all(
    userIds.map(async (userId) => {
      const scope = await HrOrganizationalScopeService.resolve(userId);
      return scope && HrOrganizationalScopeService.covers(scope, employee.companyId) ? userId : null;
    }),
  );
  return eligibility.filter((userId): userId is number => userId !== null);
}
