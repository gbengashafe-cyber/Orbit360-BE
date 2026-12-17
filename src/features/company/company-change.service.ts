import { createHash } from 'node:crypto';
import { Op, UniqueConstraintError, type ModelStatic, type Sequelize, type Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { Department } from '../department/department.model';
import type { Employee } from '../employee/employee.model';
import type { User } from '../users/user.model';
import type { Company } from './company.model';
import type { CompanyChangeRequest } from './company-change-request.model';

const schema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .transform((name) => name.toUpperCase()),
    description: z.string().trim().max(100).nullable(),
    isActive: z.boolean(),
  })
  .strict();
type CompanyState = z.infer<typeof schema>;

export class CompanyChangeService {
  constructor(
    private readonly db: Sequelize,
    private readonly companies: ModelStatic<Company>,
    private readonly departments: ModelStatic<Department>,
    private readonly employees: ModelStatic<Employee>,
    private readonly requests: ModelStatic<CompanyChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}
  private readonly state = (company: Company): CompanyState => ({
    name: company.name,
    description: company.description ?? null,
    isActive: company.isActive,
  });
  private readonly hash = (state: CompanyState) =>
    createHash('sha256')
      .update(JSON.stringify([state.name, state.description, state.isActive]))
      .digest('hex');
  private readonly assertAdmin = async (id: number, transaction: Transaction) => {
    const user = await this.users.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const isNotUserAdministrator =
      !user || user.status !== 'ACTIVE' || user.profileType !== 'ADMIN' || user.permissionSet !== 'USER_ADMIN';
    if (isNotUserAdministrator) {
      throw ApiError.forbidden('Only active user administrators can manage companies');
    }
  };
  private readonly assertEmpty = async (companyId: number, transaction: Transaction) => {
    const [departmentCount, employeeCount] = await Promise.all([
      this.departments.count({ where: { companyId }, transaction }),
      this.employees.count({ where: { companyId }, transaction }),
    ]);
    const hasAssignments = departmentCount > 0 || employeeCount > 0;
    if (hasAssignments) {
      throw ApiError.conflict('Reassign all employees and departments before deactivating this company');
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
        description: `Company change request ${id}: ${description}`,
      },
      { transaction },
    );
  readonly submit = async ({ companyId, makerId, input }: { companyId?: number; makerId: number; input: unknown }) => {
    const next = schema.parse(input);
    try {
      return await this.db.transaction(async (transaction) => {
        await this.assertAdmin(makerId, transaction);
        let original: CompanyState | null = null;
        if (companyId) {
          const company = await this.companies.findByPk(companyId, { transaction, lock: transaction.LOCK.UPDATE });
          if (!company) {
            throw ApiError.notFound('Company not found');
          }
          original = this.state(company);
          if (await this.requests.count({ where: { companyId, requestStatus: 'PENDING_APPROVAL' }, transaction })) {
            throw ApiError.conflict('A company change request is already pending');
          }
          if (this.hash(original) === this.hash(next)) {
            throw ApiError.badRequest('Choose a change to submit');
          }
          const isDeactivation = original.isActive && !next.isActive;
          if (isDeactivation) {
            await this.assertEmpty(companyId, transaction);
          }
        } else if (!next.isActive) {
          throw ApiError.badRequest('A new company must be active');
        }
        const duplicate = await this.companies.findOne({
          where: { name: next.name, ...(companyId ? { id: { [Op.ne]: companyId } } : {}) },
          transaction,
        });
        if (duplicate) {
          throw ApiError.conflict('A company with this name already exists');
        }
        const request = await this.requests.create(
          {
            ...next,
            companyId: companyId ?? null,
            pendingName: companyId ? null : next.name,
            requestedBy: makerId,
            actionType: companyId ? 'UPDATE' : 'CREATE',
            originalStateHash: original ? this.hash(original) : null,
          },
          { transaction },
        );
        await this.audit(makerId, request.id, 'CREATE', 'Submitted', transaction);
        return { id: request.id };
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw ApiError.conflict('A request for this company is already pending');
      }
      throw error;
    }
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
    try {
      return await this.db.transaction(async (transaction) => {
        await this.assertAdmin(checkerId, transaction);
        const request = await this.requests.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!request) {
          throw ApiError.notFound('Company change request not found');
        }
        if (request.requestStatus !== 'PENDING_APPROVAL') {
          throw ApiError.conflict('The request has already been reviewed');
        }
        if (request.requestedBy === checkerId) {
          throw ApiError.forbidden('You cannot review your own company request');
        }
        const reviewerComment = decision === 'REJECTED' ? ApprovalUtil.requireRejectionNote(comment) : comment;
        if (decision === 'APPROVED') {
          let company: Company | null = null;
          if (request.companyId) {
            company = await this.companies.findByPk(request.companyId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!company) {
              throw ApiError.conflict('The company no longer exists');
            }
            const companyHasChanged = !request.originalStateHash || this.hash(this.state(company)) !== request.originalStateHash;
            if (companyHasChanged) {
              throw ApiError.conflict('The company has changed; submit a new request');
            }
            const isDeactivation = company.isActive && !request.isActive;
            if (isDeactivation) {
              await this.assertEmpty(company.id, transaction);
            }
          }
          const duplicate = await this.companies.findOne({
            where: { name: request.name, ...(company ? { id: { [Op.ne]: company.id } } : {}) },
            transaction,
          });
          if (duplicate) {
            throw ApiError.conflict('A company with this name already exists');
          }
          const details = { name: request.name, description: request.description, isActive: request.isActive };
          if (company) {
            await company.update(details, { transaction });
          } else {
            company = await this.companies.create(details, { transaction });
          }
          await request.update({ companyId: company.id }, { transaction });
        }
        await request.update(
          { requestStatus: decision, pendingName: null, reviewedBy: checkerId, reviewerComment, reviewedAt: new Date() },
          { transaction },
        );
        await this.audit(checkerId, request.id, 'UPDATE', decision === 'APPROVED' ? 'Approved' : 'Rejected', transaction);
        return { id: request.id };
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw ApiError.conflict('A company with this name already exists');
      }
      throw error;
    }
  };
  readonly list = ({ page, rows }: { page: number; rows: number }) =>
    this.requests.findAndCountAll({
      attributes: { exclude: ['originalStateHash', 'pendingName'] },
      limit: rows,
      offset: (page - 1) * rows,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });
}
