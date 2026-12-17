import { createHash } from 'node:crypto';
import { type Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { JobRoleChangeRequest } from './job-role-change-request.model';
import type { JobRole } from './job-role.model';
import type { IJobRoleChangeRepository } from './job-role-change.repository';

const restrictedPermissions = new Set(['MANAGE_USERS', 'LIST_EMPLOYEE_DIRECTORY', 'VIEW_AUDIT_LOGS', 'AUDIT_LIST_LEAVES']);
const roleSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(100).nullable(),
    departmentId: z.number().int().positive(),
    isActive: z.boolean(),
    permissions: z.array(z.string().min(1).max(50)).max(200),
  })
  .strict();
const newRoleSchema = roleSchema.omit({ isActive: true });
type RoleState = z.infer<typeof roleSchema>;

export class JobRoleChangeService {
  constructor(
    private readonly repository: IJobRoleChangeRepository,
    private readonly transactionManager: { transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> },
  ) {}

  private readonly state = async (role: JobRole, transaction: Transaction): Promise<RoleState> => {
    const permissions = await this.repository.getRolePermissions(role.id, transaction);
    permissions.sort((a, b) => {
      if (a < b) {
        return -1;
      }
      if (a > b) {
        return 1;
      }
      return 0;
    });
    return {
      title: role.title,
      description: role.description ?? null,
      departmentId: role.departmentId,
      isActive: role.isActive,
      permissions,
    };
  };

  private readonly hash = (state: RoleState) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          state.title,
          state.description,
          state.departmentId,
          state.isActive,
          [...state.permissions].sort((a, b) => a.localeCompare(b)),
        ]),
      )
      .digest('hex');

  private readonly assertUserAdministrator = async (userId: number, transaction: Transaction) => {
    const user = await this.repository.lockAdministrator(userId, transaction);
    const notUserAdministrator =
      !user ||
      user.status !== 'ACTIVE' ||
      user.profileType !== 'ADMIN' ||
      !user.permissionSet ||
      user.permissionSet !== 'USER_ADMIN';

    if (notUserAdministrator) {
      throw ApiError.forbidden('Only active user administrators can manage job roles');
    }
  };

  private readonly validatePermissions = async (codes: string[], existing: string[], transaction: Transaction) => {
    if (new Set(codes).size !== codes.length) {
      throw ApiError.badRequest('Permissions must not be duplicated');
    }
    const newReservedGrant = codes.some((code) => restrictedPermissions.has(code) && !existing.includes(code));
    if (newReservedGrant) {
      throw ApiError.badRequest('Elevated bundle permissions cannot be added to a job role');
    }
    if (!(await this.repository.permissionsExist(codes, transaction))) {
      throw ApiError.badRequest('One or more permissions are not in the catalog');
    }
  };

  private readonly approve = async (request: JobRoleChangeRequest, transaction: Transaction) => {
    const department = await this.repository.lockDepartment(request.departmentId, transaction);
    if (!department || !department.isActive) {
      throw ApiError.conflict('The department is no longer active');
    }
    let role: JobRole | null = null;
    let original: RoleState | null = null;
    if (request.jobRoleId) {
      role = await this.repository.lockRole(request.jobRoleId, transaction);
      if (!role) {
        throw ApiError.conflict('The job role no longer exists');
      }
      original = await this.state(role, transaction);
      if (!request.originalStateHash || this.hash(original) !== request.originalStateHash) {
        throw ApiError.conflict('The job role has changed; submit a new request');
      }
    }
    const permissions = typeof request.permissions === 'string' ? JSON.parse(request.permissions) : request.permissions;
    await this.validatePermissions(permissions, original?.permissions || [], transaction);
    await this.repository.applyApprovedRequest({ request, role, permissions, transaction });
  };

  readonly create = async ({ makerId, input }: { makerId: number; input: unknown }) =>
    this.submit({ makerId, nextState: { ...newRoleSchema.parse(input), isActive: true } });

  readonly update = async ({ roleId, makerId, input }: { roleId: number; makerId: number; input: unknown }) =>
    this.submit({ roleId, makerId, nextState: roleSchema.parse(input) });

  private readonly submit = async ({
    roleId,
    makerId,
    nextState,
  }: {
    roleId?: number;
    makerId: number;
    nextState: RoleState;
  }) => {
    nextState.permissions.sort((a, b) => a.localeCompare(b));

    return this.transactionManager.transaction(async (transaction) => {
      await this.assertUserAdministrator(makerId, transaction);
      const department = await this.repository.lockDepartment(nextState.departmentId, transaction);
      if (!department || !department.isActive) {
        throw ApiError.badRequest('Choose an active department');
      }
      let original: RoleState | null = null;
      if (roleId) {
        const role = await this.repository.lockRole(roleId, transaction);
        if (!role) {
          throw ApiError.notFound('Job role not found');
        }
        original = await this.state(role, transaction);
        if (await this.repository.hasPendingRoleRequest(roleId, transaction)) {
          throw ApiError.conflict('A job role change request is already pending');
        }
        if (this.hash(original) === this.hash(nextState)) {
          throw ApiError.badRequest('Choose a change to submit');
        }
      }
      await this.validatePermissions(nextState.permissions, original?.permissions || [], transaction);
      const duplicateRole = await this.repository.findDuplicateRole({
        title: nextState.title,
        departmentId: nextState.departmentId,
        excludeRoleId: roleId,
        transaction,
      });
      if (duplicateRole) {
        throw ApiError.conflict('A job role with this title already exists in the department');
      }
      const pendingCreate = await this.repository.findPendingCreation({
        title: nextState.title,
        departmentId: nextState.departmentId,
        transaction,
      });
      if (pendingCreate) {
        throw ApiError.conflict('A request for this job role is already pending');
      }
      const request = await this.repository.createRequest(
        {
          ...nextState,
          jobRoleId: roleId ?? null,
          requestedBy: makerId,
          actionType: roleId ? 'UPDATE' : 'CREATE',
          originalStateHash: original ? this.hash(original) : null,
        },
        transaction,
      );
      await this.repository.recordAudit({
        actorId: makerId,
        requestId: request.id,
        action: 'CREATE',
        label: 'Submitted',
        transaction,
      });
      return { id: request.id };
    });
  };

  readonly review = async ({
    requestId,
    checkerId,
    decision,
    comment,
  }: {
    requestId: number;
    checkerId: number;
    decision: 'APPROVED' | 'REJECTED';
    comment: string | null;
  }) => {
    return this.transactionManager.transaction(async (transaction) => {
      await this.assertUserAdministrator(checkerId, transaction);
      const request = await this.repository.lockRequest(requestId, transaction);
      if (!request) {
        throw ApiError.notFound('Job role change request not found');
      }
      if (request.requestStatus !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('The request has already been reviewed');
      }
      if (request.requestedBy === checkerId) {
        throw ApiError.forbidden('You cannot review your own job role request');
      }
      const reviewerComment = decision === 'REJECTED' ? ApprovalUtil.requireRejectionNote(comment) : comment;
      if (decision === 'APPROVED') {
        await this.approve(request, transaction);
      }
      await this.repository.reviewRequest({ request, decision, checkerId, comment: reviewerComment, transaction });
      await this.repository.recordAudit({
        actorId: checkerId,
        requestId: request.id,
        action: 'UPDATE',
        label: decision === 'APPROVED' ? 'Approved' : 'Rejected',
        transaction,
      });
      return { id: request.id };
    });
  };

  readonly list = ({ page, rows }: { page: number; rows: number }) => this.repository.list({ page, rows });
}
