import type { CreationAttributes, ModelStatic, Transaction } from 'sequelize';
import type { UserChangeRequest } from './user-change-request.model';
import type { User } from './user.model';

export interface IUserChangeRequestRepository {
  lockUser(userId: number, transaction: Transaction): Promise<User | null>;
  hasPendingRequest(userId: number, transaction: Transaction): Promise<boolean>;
  create(request: CreationAttributes<UserChangeRequest>, transaction: Transaction): Promise<UserChangeRequest>;
}

export class UserChangeRequestRepository implements IUserChangeRequestRepository {
  constructor(
    private readonly users: ModelStatic<User>,
    private readonly requests: ModelStatic<UserChangeRequest>,
  ) {}

  readonly lockUser = (userId: number, transaction: Transaction) =>
    this.users.findByPk(userId, { attributes: { exclude: ['password'] }, transaction, lock: transaction.LOCK.UPDATE });

  readonly hasPendingRequest = async (userId: number, transaction: Transaction) =>
    (await this.requests.count({ where: { userId, requestStatus: 'PENDING_APPROVAL' }, transaction })) > 0;

  readonly create = (request: CreationAttributes<UserChangeRequest>, transaction: Transaction) =>
    this.requests.create(request, { transaction });
}
