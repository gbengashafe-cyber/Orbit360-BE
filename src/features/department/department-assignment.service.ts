import type { ModelStatic, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { Department } from './department.model';

export class DepartmentAssignmentService {
  constructor(private readonly departments: ModelStatic<Department>) {}
  readonly assertAssignable = async ({ departmentId, transaction }: { departmentId: number; transaction: Transaction }) => {
    const department = await this.departments.findByPk(departmentId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!department || !department.isActive) {
      throw ApiError.badRequest('Choose an active department');
    }
  };
}
