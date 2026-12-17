import { UniqueConstraintError, type Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { IUserChangeRequestRepository } from './user-change-request.repository';
import type { User } from './user.model';
import { UserUtil } from './user.util';
import {
  nonStaffUserCreationSchema,
  userChangeRequestSchema,
  userChangeReviewCommentSchema,
  userIdSchema,
  userListQuerySchema,
} from './user.validator';

interface TransactionManager {
  transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
}

type UserState = Parameters<typeof UserUtil.hashUserState>[0];

export const userAdminModules = ['USERS', 'JOB ROLES', 'DEPARTMENTS', 'COMPANIES'];

export class UserChangeRequestService {
  constructor(
    private readonly repository: IUserChangeRequestRepository,
    private readonly transactionManager: TransactionManager,
    private readonly passwordSetup?: {
      local: boolean;
      issue(input: { userId: number; email: string; transaction: Transaction }): Promise<string>;
      deliver(input: { email: string; token: string }): Promise<unknown>;
    },
  ) {}

  readonly submitCreation = async ({ makerId, input }: { makerId: unknown; input: unknown }) => {
    const requestedBy = userIdSchema.parse(makerId);
    const details = nonStaffUserCreationSchema.parse(input);
    const email = details.email.toLowerCase();
    const employeeHasPermissionSet = details.profileType === 'EMPLOYEE' && !!details.permissionSet;
    const adminHasNoPermissionSet = details.profileType === 'ADMIN' && !details.permissionSet;
    if (employeeHasPermissionSet || adminHasNoPermissionSet) {
      throw ApiError.badRequest('Choose a valid profile and permission set');
    }
    try {
      return await this.transactionManager.transaction(async (transaction) => {
        this.assertActiveUserAdministrator(await this.repository.lockUser(requestedBy, transaction));
        if (await this.repository.findUserByEmail(email, transaction)) {
          throw ApiError.conflict('An account with this email already exists');
        }
        const request = await this.repository.create(
          {
            firstName: details.firstName,
            lastName: details.lastName,
            email,
            employeeId: null,
            profileImage: null,
            profileType: details.profileType,
            permissionSet: details.permissionSet ?? null,
            status: 'ACTIVE',
            userId: null,
            actionType: 'CREATE',
            pendingEmail: email,
            requestedBy,
          },
          transaction,
        );
        await this.repository.recordAudit({
          actorId: requestedBy,
          userId: null,
          requestId: request.id,
          action: 'CREATE',
          description: 'Submitted account creation',
          transaction,
        });
        return { id: request.id };
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw ApiError.conflict('An account creation request for this email is already pending');
      }
      throw error;
    }
  };

  readonly submit = async ({ userId, makerId, changes }: { userId: unknown; makerId: unknown; changes: unknown }) => {
    const targetId = userIdSchema.parse(userId);
    const requestedBy = userIdSchema.parse(makerId);
    const validatedChanges = userChangeRequestSchema.parse(changes);

    return this.transactionManager.transaction(async (transaction) => {
      // Lock both users in a stable order; the target lock serializes pending-request checks.
      const users = new Map<number, User | null>();
      for (const id of [...new Set([targetId, requestedBy])].sort((a, b) => a - b)) {
        users.set(id, await this.repository.lockUser(id, transaction));
      }
      this.assertActiveUserAdministrator(users.get(requestedBy));
      const user = users.get(targetId);
      if (!user) {
        throw ApiError.notFound('User not found');
      }
      if (await this.repository.hasPendingRequest(targetId, transaction)) {
        throw ApiError.conflict('A user change request is already pending');
      }

      const originalState = UserUtil.getUserState(user);
      const snapshot = { ...originalState, ...validatedChanges };
      const modifiedEmployeeHasPermissionSet = snapshot.profileType === 'EMPLOYEE' && snapshot.permissionSet !== null;
      const modifiedAdminHasNoPermissionSet = snapshot.profileType === 'ADMIN' && !snapshot.permissionSet;
      if (modifiedEmployeeHasPermissionSet || modifiedAdminHasNoPermissionSet) {
        throw ApiError.badRequest('Employee profiles cannot have a permission set, and admin profiles require one');
      }
      const request = await this.repository.create(
        { ...snapshot, originalStateHash: UserUtil.hashUserState(originalState), userId: targetId, requestedBy },
        transaction,
      );
      await this.repository.recordAudit({
        actorId: requestedBy,
        userId: targetId,
        requestId: request.id,
        action: 'CREATE',
        description: 'Submitted',
        transaction,
      });
      return { id: request.id };
    });
  };

  readonly reject = async ({ requestId, checkerId, comment }: { requestId: unknown; checkerId: unknown; comment?: unknown }) => {
    const id = userIdSchema.parse(requestId);
    const reviewerId = userIdSchema.parse(checkerId);
    const reviewerComment = userChangeReviewCommentSchema.parse(comment) ?? null;

    return this.transactionManager.transaction(async (transaction) => {
      const checker = await this.repository.lockUser(reviewerId, transaction);
      this.assertActiveUserAdministrator(checker);
      const request = await this.repository.lockRequest(id, transaction);
      if (!request) {
        throw ApiError.notFound('User change request not found');
      }

      this.assertReviewAllowed({ request, checkerId: reviewerId, decision: 'REJECTED' });
      const rejectionNote = ApprovalUtil.requireRejectionNote(reviewerComment);
      await this.repository.reject({ request, checkerId: reviewerId, comment: rejectionNote, transaction });
      await this.repository.recordAudit({
        actorId: reviewerId,
        userId: request.userId,
        requestId: id,
        action: 'UPDATE',
        description: 'Rejected',
        transaction,
      });
      return { id };
    });
  };

  readonly approve = async ({ requestId, checkerId, comment }: { requestId: unknown; checkerId: unknown; comment?: unknown }) => {
    const id = userIdSchema.parse(requestId);
    const reviewerId = userIdSchema.parse(checkerId);
    const reviewerComment = userChangeReviewCommentSchema.parse(comment) ?? null;

    const result = await this.transactionManager.transaction(async (transaction) => {
      const targetId = await this.repository.getRequestUserId(id, transaction);
      if (!targetId) {
        const checker = await this.repository.lockUser(reviewerId, transaction);
        this.assertActiveUserAdministrator(checker);
        const request = await this.repository.lockRequest(id, transaction);
        if (!request) {
          throw ApiError.notFound('User change request not found');
        }
        if (request.actionType !== 'CREATE' || request.userId !== null) {
          throw ApiError.conflict('The request target has changed');
        }
        this.assertReviewAllowed({ request, checkerId: reviewerId, decision: 'APPROVED' });
        if (await this.repository.findUserByEmail(request.email, transaction)) {
          throw ApiError.conflict('An account with this email already exists');
        }
        const user = await this.repository.createUser(request, transaction);
        const token = this.passwordSetup?.local
          ? await this.passwordSetup.issue({ userId: user.id, email: user.email, transaction })
          : null;
        await this.repository.approveCreation(request, user.id, reviewerId, reviewerComment, transaction);
        await this.repository.recordAudit({
          actorId: reviewerId,
          userId: user.id,
          requestId: id,
          action: 'UPDATE',
          description: 'Approved account creation',
          transaction,
        });
        return { id, setup: token ? { email: user.email, token } : null };
      }

      // Lock active administrators in a stable order before evaluating the last-admin rule.
      const admins = await this.repository.lockActiveUserAdmins(transaction);
      const users = new Map<number, User | null>();
      for (const userId of [...new Set([targetId, reviewerId])].sort((a, b) => a - b)) {
        users.set(userId, await this.repository.lockUser(userId, transaction));
      }
      const checker = users.get(reviewerId);
      this.assertActiveUserAdministrator(checker);
      if (!admins.some((admin) => admin.id === reviewerId)) {
        throw ApiError.forbidden('Only active user administrators can review user change requests');
      }
      const user = users.get(targetId);
      if (!user) {
        throw ApiError.notFound('User not found');
      }
      const request = await this.repository.lockRequest(id, transaction);
      if (!request) {
        throw ApiError.notFound('User change request not found');
      }
      if (request.userId !== targetId) {
        throw ApiError.conflict('The request target has changed');
      }

      this.assertReviewAllowed({
        request,
        checkerId: reviewerId,
        decision: 'APPROVED',
        currentState: UserUtil.getUserState(user),
      });
      const targetIsAdmin = admins.some((admin) => admin.id === targetId);
      const targetRemainsAdmin =
        request.status === 'ACTIVE' && request.profileType === 'ADMIN' && String(request.permissionSet) === 'USER_ADMIN';
      if (targetIsAdmin && !targetRemainsAdmin && admins.length <= 1) {
        throw ApiError.conflict('The last active user administrator cannot be removed or disabled');
      }

      await this.repository.approve({ request, user, checkerId: reviewerId, comment: reviewerComment, transaction });
      await this.repository.recordAudit({
        actorId: reviewerId,
        userId: targetId,
        requestId: id,
        action: 'UPDATE',
        description: 'Approved',
        transaction,
      });
      return { id };
    });
    if ('setup' in result && result.setup && this.passwordSetup) {
      try {
        await this.passwordSetup.deliver(result.setup);
      } catch {
        /* The account is approved; the recipient can request another link. */
      }
    }
    return { id: result.id };
  };

  readonly list = async ({ page, rows }: { page: number; rows: number }) => {
    const query = userListQuerySchema.parse({ page, rows });
    return this.repository.list(query);
  };

  readonly getById = async (requestId: unknown) => {
    const request = await this.repository.findById(userIdSchema.parse(requestId));
    if (!request) {
      throw ApiError.notFound('User change request not found');
    }
    return request;
  };

  private readonly assertActiveUserAdministrator = (user: User | null | undefined): void => {
    if (!user || user.status !== 'ACTIVE' || user.profileType !== 'ADMIN' || String(user.permissionSet) !== 'USER_ADMIN') {
      throw ApiError.forbidden('Only active user administrators can review user change requests');
    }
  };

  // The review operation must separately authorize the checker and hold the relevant database locks.
  readonly assertReviewAllowed = ({
    request,
    checkerId,
    decision,
    currentState,
  }: {
    request: { requestedBy: number; requestStatus: string; originalStateHash: string | null; actionType?: 'CREATE' | 'UPDATE' };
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
      request.actionType !== 'CREATE' &&
      (!currentState || !request.originalStateHash || UserUtil.hashUserState(currentState) !== request.originalStateHash)
    ) {
      throw ApiError.conflict('The user state has changed or cannot be verified; submit a new request');
    }
  };
}
