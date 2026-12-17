import { createHash } from 'node:crypto';
import { Op, type ModelStatic, type Sequelize, type Transaction } from 'sequelize';
import { z } from 'zod';
import type { AuditLog } from '../../audit-log/audit-log.model';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { Department } from '../department/department.model';
import type { JobRolePermissions, Permission } from '../permissions/permission.model';
import type { User } from '../users/user.model';
import type { JobRoleChangeRequest } from './job-role-change-request.model';
import type { JobRole } from './job-role.model';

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
type RoleState = z.infer<typeof roleSchema>;

export class JobRoleChangeService {
  constructor(
    private readonly db: Sequelize,
    private readonly roles: ModelStatic<JobRole>,
    private readonly grants: ModelStatic<JobRolePermissions>,
    private readonly permissions: ModelStatic<Permission>,
    private readonly departments: ModelStatic<Department>,
    private readonly requests: ModelStatic<JobRoleChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  private readonly state = async (role: JobRole, transaction: Transaction): Promise<RoleState> => {
    const grants = await this.grants.findAll({
      where: { jobRoleId: role.id },
      attributes: ['permission'],
      transaction,
      raw: true,
    });
    const permissions = grants.map((grant) => grant.permission);
    permissions.sort((a, b) => {
      if (a < b) return -1;
      if (a > b) return 1;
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

  private readonly assertAdministrator = async (userId: number, transaction: Transaction) => {
    const user = await this.users.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    const notAdministrator = !user || user.status !== 'ACTIVE' || user.profileType !== 'ADMIN';
    if (notAdministrator) throw ApiError.forbidden('Only active user administrators can manage job roles');
  };

  private readonly validatePermissions = async (codes: string[], existing: string[], transaction: Transaction) => {
    if (new Set(codes).size !== codes.length) throw ApiError.badRequest('Permissions must not be duplicated');
    const newReservedGrant = codes.some((code) => restrictedPermissions.has(code) && !existing.includes(code));
    if (newReservedGrant) throw ApiError.badRequest('Elevated bundle permissions cannot be added to a job role');
    const matches = await this.permissions.count({ where: { code: { [Op.in]: codes } }, transaction });
    if (matches !== codes.length) throw ApiError.badRequest('One or more permissions are not in the catalog');
  };

  private readonly audit = (
    actorId: number,
    requestId: number,
    action: 'CREATE' | 'UPDATE',
    label: string,
    transaction: Transaction,
  ) =>
    this.auditLogs.create(
      {
        userId: actorId,
        action,
        entity: 'user',
        entityId: String(actorId),
        description: `Job role change request ${requestId}: ${label}`,
      },
      { transaction },
    );

  readonly submit = async ({ roleId, makerId, input }: { roleId?: number; makerId: number; input: unknown }) => {
    const nextState = roleSchema.parse(input);
    nextState.permissions.sort((a, b) => a.localeCompare(b));
    return this.db.transaction(async (transaction) => {
      await this.assertAdministrator(makerId, transaction);
      const department = await this.departments.findByPk(nextState.departmentId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!department || !department.isActive) throw ApiError.badRequest('Choose an active department');
      let original: RoleState | null = null;
      if (roleId) {
        const role = await this.roles.findByPk(roleId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!role) throw ApiError.notFound('Job role not found');
        original = await this.state(role, transaction);
        if (await this.requests.count({ where: { jobRoleId: roleId, requestStatus: 'PENDING_APPROVAL' }, transaction })) {
          throw ApiError.conflict('A job role change request is already pending');
        }
        if (this.hash(original) === this.hash(nextState)) throw ApiError.badRequest('Choose a change to submit');
      } else if (!nextState.isActive) {
        throw ApiError.badRequest('A new job role must be active');
      }
      await this.validatePermissions(nextState.permissions, original?.permissions || [], transaction);
      const duplicateRole = await this.roles.findOne({
        where: { title: nextState.title, departmentId: nextState.departmentId, ...(roleId ? { id: { [Op.ne]: roleId } } : {}) },
        transaction,
      });
      if (duplicateRole) throw ApiError.conflict('A job role with this title already exists in the department');
      const pendingCreate = await this.requests.findOne({
        where: {
          actionType: 'CREATE',
          title: nextState.title,
          departmentId: nextState.departmentId,
          requestStatus: 'PENDING_APPROVAL',
        },
        transaction,
      });
      if (pendingCreate) throw ApiError.conflict('A request for this job role is already pending');
      const request = await this.requests.create(
        {
          ...nextState,
          jobRoleId: roleId ?? null,
          requestedBy: makerId,
          actionType: roleId ? 'UPDATE' : 'CREATE',
          originalStateHash: original ? this.hash(original) : null,
        },
        { transaction },
      );
      await this.audit(makerId, request.id, 'CREATE', 'Submitted', transaction);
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
    return this.db.transaction(async (transaction) => {
      await this.assertAdministrator(checkerId, transaction);
      const request = await this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!request) throw ApiError.notFound('Job role change request not found');
      if (request.requestStatus !== 'PENDING_APPROVAL') throw ApiError.conflict('The request has already been reviewed');
      if (request.requestedBy === checkerId) throw ApiError.forbidden('You cannot review your own job role request');
      const reviewerComment = decision === 'REJECTED' ? ApprovalUtil.requireRejectionNote(comment) : comment;
      if (decision === 'APPROVED') {
        const department = await this.departments.findByPk(request.departmentId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!department || !department.isActive) throw ApiError.conflict('The department is no longer active');
        let role: JobRole | null = null;
        let original: RoleState | null = null;
        if (request.jobRoleId) {
          role = await this.roles.findByPk(request.jobRoleId, { transaction, lock: transaction.LOCK.UPDATE });
          if (!role) throw ApiError.conflict('The job role no longer exists');
          original = await this.state(role, transaction);
          if (!request.originalStateHash || this.hash(original) !== request.originalStateHash)
            throw ApiError.conflict('The job role has changed; submit a new request');
        }
        const permissions = typeof request.permissions === 'string' ? JSON.parse(request.permissions) : request.permissions;
        await this.validatePermissions(permissions, original?.permissions || [], transaction);
        const details = {
          title: request.title,
          description: request.description,
          departmentId: request.departmentId,
          isActive: request.isActive,
        };
        if (role) {
          await role.update(details, { transaction });
        } else {
          role = await this.roles.create(details, { transaction });
        }
        await this.grants.destroy({ where: { jobRoleId: role.id }, transaction });
        if (permissions.length)
          await this.grants.bulkCreate(
            permissions.map((permission: string) => ({ jobRoleId: role!.id, permission })),
            { transaction },
          );
        await request.update({ jobRoleId: role.id }, { transaction });
      }
      await request.update(
        { requestStatus: decision, reviewedBy: checkerId, reviewerComment, reviewedAt: new Date() },
        { transaction },
      );
      await this.audit(checkerId, request.id, 'UPDATE', decision === 'APPROVED' ? 'Approved' : 'Rejected', transaction);
      return { id: request.id };
    });
  };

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
}
