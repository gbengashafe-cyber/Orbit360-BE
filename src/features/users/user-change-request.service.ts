import type { Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { IUserChangeRequestRepository } from './user-change-request.repository';
import { UserUtil } from './user.util';
import { userChangeRequestSchema, userIdSchema } from './user.validator';

interface TransactionManager {
  transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
}

type UserState = Parameters<typeof UserUtil.hashUserState>[0];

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

      const originalState = UserUtil.getUserState(user);
      const snapshot = { ...originalState, ...validatedChanges };
      const request = await this.repository.create(
        { ...snapshot, originalStateHash: UserUtil.hashUserState(originalState), userId: targetId, requestedBy },
        transaction,
      );
      return { id: request.id };
    });
  };

  // The review operation must separately authorize the checker and hold the relevant database locks.
  readonly assertReviewAllowed = ({
    request,
    checkerId,
    decision,
    currentState,
  }: {
    request: { requestedBy: number; requestStatus: string; originalStateHash: string | null };
    checkerId: number;
    decision: 'APPROVED' | 'REJECTED';
    currentState?: UserState;
  }): void => {
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw ApiError.badRequest('Invalid review decision');
    }
    if (request.requestStatus !== 'PENDING_APPROVAL') {
      throw ApiError.conflict('The user change request has already been reviewed');
    }
    if (request.requestedBy === checkerId) {
      throw ApiError.forbidden('You cannot review your own user change request');
    }
    if (
      decision === 'APPROVED' &&
      (!currentState || !request.originalStateHash || UserUtil.hashUserState(currentState) !== request.originalStateHash)
    ) {
      throw ApiError.conflict('The user state has changed or cannot be verified; submit a new request');
    }
  };
}
