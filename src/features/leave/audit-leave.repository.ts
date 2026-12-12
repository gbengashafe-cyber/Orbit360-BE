import type { ModelStatic } from 'sequelize';
import type { Employee } from '../employee/employee.model';
import type { Leave } from './leave.model';

export class AuditLeaveRepository {
  constructor(
    private readonly leaves: ModelStatic<Leave>,
    private readonly employees: ModelStatic<Employee>,
  ) {}

  readonly list = ({ page, rows }: { page: number; rows: number }) =>
    this.leaves.findAndCountAll({
      attributes: ['id', 'employeeId', 'startDate', 'endDate', 'status', 'reason', 'createdAt', 'updatedAt'],
      include: [{ model: this.employees, as: 'employee', attributes: ['firstName', 'lastName'] }],
      limit: rows,
      offset: (page - 1) * rows,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });
}
