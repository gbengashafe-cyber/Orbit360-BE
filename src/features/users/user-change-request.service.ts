import type { InferAttributes, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { UserChangeRequest } from './user-change-request.model';
import type { IUserChangeRequestRepository } from './user-change-request.repository';
import { userChangeRequestSchema, userIdSchema } from './user.validator';

interface TransactionManager {
  transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
}

export class UserChangeRequestService {
  constructor(
    private readonly repository: IUserChangeRequestRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

  readonly submit = async ({ userId, makerId, changes }: { userId: unknown; makerId: unknown; changes: unknown }) => {
    const targetId = userIdSchema.parse(userId);
    const requestedBy = userIdSchema.parse(makerId);
    const validatedChanges = userChangeRequestSchema.parse(changes);

    return this.transactionManager.transaction(async (transaction) => {
      // Locking the user serializes pending-request checks for this account.
      const user = await this.repository.lockUser(targetId, transaction);
      if (!user) throw ApiError.notFound('User not found');
      if (await this.repository.hasPendingRequest(targetId, transaction)) {
        throw ApiError.conflict('A user change request is already pending');
      }

      const snapshot: Pick<
        InferAttributes<UserChangeRequest>,
        'firstName' | 'lastName' | 'email' | 'profileImage' | 'employeeId' | 'profileType' | 'permissionSet' | 'status'
      > = {
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        profileImage: user.profileImage,
        employeeId: user.employeeId,
        profileType: user.profileType,
        permissionSet: user.permissionSet,
        status: user.status,
        ...validatedChanges,
      };
      const request = await this.repository.create({ ...snapshot, userId: targetId, requestedBy }, transaction);
      return { id: request.id };
    });
  };
}
