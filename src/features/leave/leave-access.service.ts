import { Op, type ModelStatic } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import type { Employee } from '../employee/employee.model';

type LeaveActor = { permissions: string[]; employeeRecord?: { id: number } } | undefined;

export class LeaveAccessService {
  constructor(private readonly employees: ModelStatic<Employee>) {}

  readonly canManageEmployees = (actor: LeaveActor): boolean => !!actor?.permissions?.includes('MANAGE_EMPLOYEES');

  readonly getEmployeeFilter = (actor: LeaveActor) => {
    if (this.canManageEmployees(actor)) {
      return undefined;
    }
    const employeeId = actor?.employeeRecord?.id;
    if (!employeeId) {
      throw ApiError.forbidden('An employee record is required to access leave requests');
    }
    return { [Op.or]: [{ id: employeeId }, { supervisorId: employeeId }] };
  };

  readonly assertCanReadEmployee = async ({ actor, employeeId }: { actor: LeaveActor; employeeId: unknown }) => {
    const id = z.coerce.number().int().positive().parse(employeeId);
    if (this.canManageEmployees(actor) || actor?.employeeRecord?.id === id) {
      return;
    }
    const supervisorId = actor?.employeeRecord?.id;
    if (!supervisorId) {
      throw ApiError.forbidden('You do not have permission to access this leave record');
    }
    const employee = await this.employees.findOne({ where: { id, supervisorId }, attributes: ['id'] });
    if (!employee) {
      throw ApiError.forbidden('You do not have permission to access this leave record');
    }
  };

  readonly assertCanCancel = ({ actor, employeeId }: { actor: LeaveActor; employeeId: number }): void => {
    if (!this.canManageEmployees(actor) && actor?.employeeRecord?.id !== employeeId) {
      throw ApiError.forbidden('Only the employee or an authorized HR user can cancel this leave request');
    }
  };
}
