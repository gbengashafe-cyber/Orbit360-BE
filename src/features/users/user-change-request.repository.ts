import type { CreationAttributes, ModelStatic, Transaction } from 'sequelize';
import type { UserChangeRequest } from './user-change-request.model';
import type { User } from './user.model';

export interface IUserChangeRequestRepository {
  lockUser(userId: number, transaction: Transaction): Promise<User | null>;
  hasPendingRequest(userId: number, transaction: Transaction): Promise<boolean>;
  create(request: CreationAttributes<UserChangeRequest>, transaction: Transaction): Promise<UserChangeRequest>;
  lockRequest(requestId: number, transaction: Transaction): Promise<UserChangeRequest | null>;
  reject(input: {
    request: UserChangeRequest;
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }): Promise<void>;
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

  readonly lockRequest = (requestId: number, transaction: Transaction) =>
    this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly reject = async ({
    request,
    checkerId,
    comment,
    transaction,
  }: {
    request: UserChangeRequest;
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }) => {
    await request.update(
      { requestStatus: 'REJECTED', reviewedBy: checkerId, reviewerComment: comment, reviewedAt: new Date() },
      { transaction },
    );
  };
}
