import { Op, type CreationAttributes, type ModelStatic, type Transaction } from 'sequelize';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { Department } from '../department/department.model';
import type { JobRolePermissions, Permission } from '../permissions/permission.model';
import type { User } from '../users/user.model';
import type { JobRoleChangeRequest } from './job-role-change-request.model';
import type { JobRole } from './job-role.model';

export interface IJobRoleChangeRepository {
  lockAdministrator(userId: number, transaction: Transaction): Promise<User | null>;
  lockDepartment(departmentId: number, transaction: Transaction): Promise<Department | null>;
  lockRole(roleId: number, transaction: Transaction): Promise<JobRole | null>;
  getRolePermissions(roleId: number, transaction: Transaction): Promise<string[]>;
  hasPendingRoleRequest(roleId: number, transaction: Transaction): Promise<boolean>;
  permissionsExist(codes: string[], transaction: Transaction): Promise<boolean>;
  findDuplicateRole(input: {
    title: string;
    departmentId: number;
    excludeRoleId?: number;
    transaction: Transaction;
  }): Promise<JobRole | null>;
  findPendingCreation(input: {
    title: string;
    departmentId: number;
    transaction: Transaction;
  }): Promise<JobRoleChangeRequest | null>;
  createRequest(input: CreationAttributes<JobRoleChangeRequest>, transaction: Transaction): Promise<JobRoleChangeRequest>;
  lockRequest(requestId: number, transaction: Transaction): Promise<JobRoleChangeRequest | null>;
  applyApprovedRequest(input: {
    request: JobRoleChangeRequest;
    role: JobRole | null;
    permissions: string[];
    transaction: Transaction;
  }): Promise<JobRole>;
  reviewRequest(input: {
    request: JobRoleChangeRequest;
    decision: 'APPROVED' | 'REJECTED';
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }): Promise<void>;
  recordAudit(input: {
    actorId: number;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    label: string;
    transaction: Transaction;
  }): Promise<void>;
  list(input: { page: number; rows: number }): Promise<{ count: number; rows: JobRoleChangeRequest[] }>;
}

export class JobRoleChangeRepository implements IJobRoleChangeRepository {
  constructor(
    private readonly roles: ModelStatic<JobRole>,
    private readonly grants: ModelStatic<JobRolePermissions>,
    private readonly permissions: ModelStatic<Permission>,
    private readonly departments: ModelStatic<Department>,
    private readonly requests: ModelStatic<JobRoleChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  readonly lockAdministrator = (userId: number, transaction: Transaction) =>
    this.users.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly lockDepartment = (departmentId: number, transaction: Transaction) =>
    this.departments.findByPk(departmentId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly lockRole = (roleId: number, transaction: Transaction) =>
    this.roles.findByPk(roleId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly getRolePermissions = async (roleId: number, transaction: Transaction) => {
    const grants = await this.grants.findAll({
      where: { jobRoleId: roleId },
      attributes: ['permission'],
      transaction,
      raw: true,
    });
    return grants.map((grant) => grant.permission);
  };

  readonly hasPendingRoleRequest = async (roleId: number, transaction: Transaction) =>
    (await this.requests.count({ where: { jobRoleId: roleId, requestStatus: 'PENDING_APPROVAL' }, transaction })) > 0;

  readonly permissionsExist = async (codes: string[], transaction: Transaction) =>
    (await this.permissions.count({ where: { code: { [Op.in]: codes } }, transaction })) === codes.length;

  readonly findDuplicateRole = ({
    title,
    departmentId,
    excludeRoleId,
    transaction,
  }: {
    title: string;
    departmentId: number;
    excludeRoleId?: number;
    transaction: Transaction;
  }) =>
    this.roles.findOne({
      where: { title, departmentId, ...(excludeRoleId ? { id: { [Op.ne]: excludeRoleId } } : {}) },
      transaction,
    });

  readonly findPendingCreation = ({
    title,
    departmentId,
    transaction,
  }: {
    title: string;
    departmentId: number;
    transaction: Transaction;
  }) =>
    this.requests.findOne({
      where: { actionType: 'CREATE', title, departmentId, requestStatus: 'PENDING_APPROVAL' },
      transaction,
    });

  readonly createRequest = (input: CreationAttributes<JobRoleChangeRequest>, transaction: Transaction) =>
    this.requests.create(input, { transaction });

  readonly lockRequest = (requestId: number, transaction: Transaction) =>
    this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });

  readonly applyApprovedRequest = async ({
    request,
    role,
    permissions,
    transaction,
  }: {
    request: JobRoleChangeRequest;
    role: JobRole | null;
    permissions: string[];
    transaction: Transaction;
  }) => {
    const details = {
      title: request.title,
      description: request.description,
      departmentId: request.departmentId,
      isActive: request.isActive,
    };
    if (role) {
      await role.update(details, { transaction });
    }
    const savedRole = role ?? (await this.roles.create(details, { transaction }));
    await this.grants.destroy({ where: { jobRoleId: savedRole.id }, transaction });
    if (permissions.length) {
      await this.grants.bulkCreate(
        permissions.map((permission) => ({ jobRoleId: savedRole.id, permission })),
        { transaction },
      );
    }
    await request.update({ jobRoleId: savedRole.id }, { transaction });
    return savedRole;
  };

  readonly reviewRequest = async ({
    request,
    decision,
    checkerId,
    comment,
    transaction,
  }: {
    request: JobRoleChangeRequest;
    decision: 'APPROVED' | 'REJECTED';
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }) => {
    await request.update(
      { requestStatus: decision, reviewedBy: checkerId, reviewerComment: comment, reviewedAt: new Date() },
      { transaction },
    );
  };

  readonly recordAudit = async ({
    actorId,
    requestId,
    action,
    label,
    transaction,
  }: {
    actorId: number;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    label: string;
    transaction: Transaction;
  }) => {
    await this.auditLogs.create(
      {
        userId: actorId,
        action,
        entity: 'user',
        entityId: String(actorId),
        description: `Job role change request ${requestId}: ${label}`,
      },
      { transaction },
    );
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
