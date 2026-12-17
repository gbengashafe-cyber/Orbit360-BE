import { createHash } from 'node:crypto';
import { Op, type ModelStatic, type Sequelize, type Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { Company } from '../company/company.model';
import type { Employee } from '../employee/employee.model';
import type { JobRole } from '../job-role/job-role.model';
import type { User } from '../users/user.model';
import type { Department } from './department.model';
import type { DepartmentChangeRequest } from './department-change-request.model';

const schema = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(100).nullable(),
    companyId: z.number().int().positive(),
    isActive: z.boolean(),
  })
  .strict();
type DepartmentState = z.infer<typeof schema>;

export class DepartmentChangeService {
  constructor(
    private readonly db: Sequelize,
    private readonly departments: ModelStatic<Department>,
    private readonly companies: ModelStatic<Company>,
    private readonly employees: ModelStatic<Employee>,
    private readonly roles: ModelStatic<JobRole>,
    private readonly requests: ModelStatic<DepartmentChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  private readonly state = (department: Department): DepartmentState => ({
    name: department.name,
    description: department.description ?? null,
    companyId: department.companyId,
    isActive: department.isActive,
  });
  private readonly hash = (state: DepartmentState) =>
    createHash('sha256')
      .update(JSON.stringify([state.name, state.description, state.companyId, state.isActive]))
      .digest('hex');
  private readonly assertAdmin = async (id: number, transaction: Transaction) => {
    const user = await this.users.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const isNotUserAdministrator =
      !user || user.status !== 'ACTIVE' || user.profileType !== 'ADMIN' || user.permissionSet !== 'USER_ADMIN';
    if (isNotUserAdministrator) {
      throw ApiError.forbidden('Only active user administrators can manage departments');
    }
  };
  private readonly assertEmpty = async (departmentId: number, transaction: Transaction) => {
    const [employeeCount, roleCount] = await Promise.all([
      this.employees.count({ where: { departmentId }, transaction }),
      this.roles.count({ where: { departmentId }, transaction }),
    ]);
    const hasAssignments = employeeCount > 0 || roleCount > 0;
    if (hasAssignments) {
      throw ApiError.conflict('Reassign all employees and job roles before deactivating this department');
    }
  };
  private readonly audit = (
    actorId: number,
    id: number,
    action: 'CREATE' | 'UPDATE',
    description: string,
    transaction: Transaction,
  ) =>
    this.auditLogs.create(
      {
        userId: actorId,
        action,
        entity: 'user',
        entityId: String(actorId),
        description: `Department change request ${id}: ${description}`,
      },
      { transaction },
    );

  readonly submit = async ({ departmentId, makerId, input }: { departmentId?: number; makerId: number; input: unknown }) => {
    const next = schema.parse(input);
    return this.db.transaction(async (transaction) => {
      await this.assertAdmin(makerId, transaction);
      const company = await this.companies.findByPk(next.companyId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!company || !company.isActive) {
        throw ApiError.badRequest('Choose an active company');
      }
      let original: DepartmentState | null = null;
      if (departmentId) {
        const department = await this.departments.findByPk(departmentId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!department) {
          throw ApiError.notFound('Department not found');
        }
        original = this.state(department);
        if (await this.requests.count({ where: { departmentId, requestStatus: 'PENDING_APPROVAL' }, transaction })) {
          throw ApiError.conflict('A department change request is already pending');
        }
        if (this.hash(original) === this.hash(next)) {
          throw ApiError.badRequest('Choose a change to submit');
        }
        const isDeactivation = original.isActive && !next.isActive;
        if (isDeactivation) {
          await this.assertEmpty(departmentId, transaction);
        }
      } else if (!next.isActive) {
        throw ApiError.badRequest('A new department must be active');
      }
      const duplicate = await this.departments.findOne({
        where: { name: next.name, companyId: next.companyId, ...(departmentId ? { id: { [Op.ne]: departmentId } } : {}) },
        transaction,
      });
      if (duplicate) {
        throw ApiError.conflict('A department with this name already exists in the company');
      }
      const pending = await this.requests.findOne({
        where: { actionType: 'CREATE', name: next.name, companyId: next.companyId, requestStatus: 'PENDING_APPROVAL' },
        transaction,
      });
      if (pending) {
        throw ApiError.conflict('A request for this department is already pending');
      }
      const request = await this.requests.create(
        {
          ...next,
          departmentId: departmentId ?? null,
          requestedBy: makerId,
          actionType: departmentId ? 'UPDATE' : 'CREATE',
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
  }) =>
    this.db.transaction(async (transaction) => {
      await this.assertAdmin(checkerId, transaction);
      const request = await this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!request) {
        throw ApiError.notFound('Department change request not found');
      }
      if (request.requestStatus !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('The request has already been reviewed');
      }
      if (request.requestedBy === checkerId) {
        throw ApiError.forbidden('You cannot review your own department request');
      }
      const reviewerComment = decision === 'REJECTED' ? ApprovalUtil.requireRejectionNote(comment) : comment;
      if (decision === 'APPROVED') {
        const company = await this.companies.findByPk(request.companyId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!company || !company.isActive) {
          throw ApiError.conflict('The company is no longer active');
        }
        let department: Department | null = null;
        if (request.departmentId) {
          department = await this.departments.findByPk(request.departmentId, { transaction, lock: transaction.LOCK.UPDATE });
          if (!department) {
            throw ApiError.conflict('The department no longer exists');
          }
          const departmentHasChanged =
            !request.originalStateHash || this.hash(this.state(department)) !== request.originalStateHash;
          if (departmentHasChanged) {
            throw ApiError.conflict('The department has changed; submit a new request');
          }
          const isDeactivation = department.isActive && !request.isActive;
          if (isDeactivation) {
            await this.assertEmpty(department.id, transaction);
          }
        }
        const details = {
          name: request.name,
          description: request.description,
          companyId: request.companyId,
          isActive: request.isActive,
        };
        const duplicate = await this.departments.findOne({
          where: {
            name: request.name,
            companyId: request.companyId,
            ...(department ? { id: { [Op.ne]: department.id } } : {}),
          },
          transaction,
        });
        if (duplicate) {
          throw ApiError.conflict('A department with this name already exists in the company');
        }
        if (department) {
          await department.update(details, { transaction });
        } else {
          department = await this.departments.create(details, { transaction });
        }
        await request.update({ departmentId: department.id }, { transaction });
      }
      await request.update(
        { requestStatus: decision, reviewedBy: checkerId, reviewerComment, reviewedAt: new Date() },
        { transaction },
      );
      await this.audit(checkerId, request.id, 'UPDATE', decision === 'APPROVED' ? 'Approved' : 'Rejected', transaction);
      return { id: request.id };
    });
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
