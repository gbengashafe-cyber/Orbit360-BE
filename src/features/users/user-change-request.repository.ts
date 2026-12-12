import type { CreationAttributes, ModelStatic, Transaction } from 'sequelize';
import type { UserChangeRequest } from './user-change-request.model';
import type { User } from './user.model';
import type { AuditLog } from '../../audit-log/audit-log.model';

export interface IUserChangeRequestRepository {
  lockUser(userId: number, transaction: Transaction): Promise<User | null>;
  findUserByEmail(email: string, transaction: Transaction): Promise<User | null>;
  createUser(request: UserChangeRequest, transaction: Transaction): Promise<User>;
  approveCreation(
    request: UserChangeRequest,
    userId: number,
    checkerId: number,
    comment: string | null,
    transaction: Transaction,
  ): Promise<void>;
  hasPendingRequest(userId: number, transaction: Transaction): Promise<boolean>;
  create(request: CreationAttributes<UserChangeRequest>, transaction: Transaction): Promise<UserChangeRequest>;
  list(input: { page: number; rows: number }): Promise<{ count: number; rows: UserChangeRequest[] }>;
  findById(requestId: number): Promise<UserChangeRequest | null>;
  recordAudit(input: {
    actorId: number;
    userId: number | null;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    description: string;
    transaction: Transaction;
  }): Promise<void>;
  lockRequest(requestId: number, transaction: Transaction): Promise<UserChangeRequest | null>;
  getRequestUserId(requestId: number, transaction: Transaction): Promise<number | null>;
  lockActiveUserAdmins(transaction: Transaction): Promise<User[]>;
  approve(input: {
    request: UserChangeRequest;
    user: User;
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }): Promise<void>;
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
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  readonly lockUser = (userId: number, transaction: Transaction) =>
    this.users.findByPk(userId, { attributes: { exclude: ['password'] }, transaction, lock: transaction.LOCK.UPDATE });

  readonly findUserByEmail = (email: string, transaction: Transaction) => this.users.findOne({ where: { email }, transaction });

  readonly createUser = (request: UserChangeRequest, transaction: Transaction) =>
    this.users.create(
      {
        firstName: request.firstName,
        lastName: request.lastName,
        email: request.email,
        employeeId: null,
        password: null,
        profileType: request.profileType,
        permissionSet: request.permissionSet,
        status: 'ACTIVE',
      },
      { transaction },
    );

  readonly approveCreation = async (
    request: UserChangeRequest,
    userId: number,
    checkerId: number,
    comment: string | null,
    transaction: Transaction,
  ) => {
    await request.update(
      {
        userId,
        pendingEmail: null,
        requestStatus: 'APPROVED',
        reviewedBy: checkerId,
        reviewerComment: comment,
        reviewedAt: new Date(),
      },
      { transaction },
    );
  };

  readonly hasPendingRequest = async (userId: number, transaction: Transaction) =>
    (await this.requests.count({ where: { userId, requestStatus: 'PENDING_APPROVAL' }, transaction })) > 0;

  readonly create = (request: CreationAttributes<UserChangeRequest>, transaction: Transaction) =>
    this.requests.create(request, { transaction });

  readonly list = ({ page, rows }: { page: number; rows: number }) =>
    this.requests.findAndCountAll({
      attributes: { exclude: ['originalStateHash'] },
      limit: rows,
      offset: (page - 1) * rows,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });

  readonly findById = (requestId: number) =>
    this.requests.findByPk(requestId, { attributes: { exclude: ['originalStateHash'] } });

  readonly recordAudit = async ({
    actorId,
    userId,
    requestId,
    action,
    description,
    transaction,
  }: {
    actorId: number;
    userId: number | null;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    description: string;
    transaction: Transaction;
  }) => {
    await this.auditLogs.create(
      {
        userId: actorId,
        action,
        entity: this.users.name,
        entityId: String(userId ?? actorId),
        description: `User change request ${requestId}: ${description}`,
      },
      { transaction },
    );
  };

  readonly lockRequest = (requestId: number, transaction: Transaction) =>
    this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly getRequestUserId = async (requestId: number, transaction: Transaction) => {
    const request = await this.requests.findByPk(requestId, { attributes: ['userId'], transaction });
    return request?.userId ?? null;
  };

  readonly lockActiveUserAdmins = (transaction: Transaction) =>
    this.users.findAll({
      attributes: ['id'],
      where: { status: 'ACTIVE', profileType: 'ADMIN', permissionSet: 'USER_ADMIN' },
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

  readonly approve = async ({
    request,
    user,
    checkerId,
    comment,
    transaction,
  }: {
    request: UserChangeRequest;
    user: User;
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }) => {
    const accessChanged =
      user.status !== request.status || user.profileType !== request.profileType || user.permissionSet !== request.permissionSet;
    const reactivatingAccount = user.status !== 'ACTIVE' && request.status === 'ACTIVE';
    await user.update(
      {
        profileType: request.profileType,
        permissionSet: request.permissionSet,
        status: request.status,
        ...(reactivatingAccount ? { failedLoginAttempts: 0 } : {}),
        ...(accessChanged ? { accessVersion: user.accessVersion + 1 } : {}),
      },
      { transaction },
    );
    await request.update(
      { requestStatus: 'APPROVED', reviewedBy: checkerId, reviewerComment: comment, reviewedAt: new Date() },
      { transaction },
    );
  };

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
      { requestStatus: 'REJECTED', pendingEmail: null, reviewedBy: checkerId, reviewerComment: comment, reviewedAt: new Date() },
      { transaction },
    );
  };
}
