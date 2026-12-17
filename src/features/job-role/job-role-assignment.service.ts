import type { ModelStatic, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { JobRole } from './job-role.model';

export class JobRoleAssignmentService {
  constructor(private readonly roles: ModelStatic<JobRole>) {}

  readonly assertAssignable = async ({ roleId, transaction }: { roleId: number; transaction: Transaction }) => {
    const role = await this.roles.findByPk(roleId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!role || !role.isActive) {
      throw ApiError.badRequest('Choose an active job role');
    }
  };
}
