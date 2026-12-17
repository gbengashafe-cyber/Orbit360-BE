import { Op, type CreationAttributes, type ModelStatic, type Transaction } from 'sequelize';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { Department } from '../department/department.model';
import type { Employee } from '../employee/employee.model';
import type { User } from '../users/user.model';
import type { CompanyChangeRequest } from './company-change-request.model';
import type { Company } from './company.model';

export interface ICompanyChangeRepository {
  lockUser(id: number, transaction: Transaction): Promise<User | null>;
  lockCompany(id: number, transaction: Transaction): Promise<Company | null>;
  hasAssignments(companyId: number, transaction: Transaction): Promise<boolean>;
  hasPendingRequest(companyId: number, transaction: Transaction): Promise<boolean>;
  findDuplicate(input: { name: string; excludeId?: number; transaction: Transaction }): Promise<Company | null>;
  createRequest(input: CreationAttributes<CompanyChangeRequest>, transaction: Transaction): Promise<CompanyChangeRequest>;
  lockRequest(id: number, transaction: Transaction): Promise<CompanyChangeRequest | null>;
  applyApprovedRequest(input: {
    request: CompanyChangeRequest;
    company: Company | null;
    transaction: Transaction;
  }): Promise<void>;
  reviewRequest(input: {
    request: CompanyChangeRequest;
    decision: 'APPROVED' | 'REJECTED';
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }): Promise<void>;
  recordAudit(input: {
    actorId: number;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    description: string;
    transaction: Transaction;
  }): Promise<void>;
  list(input: { page: number; rows: number }): Promise<{ count: number; rows: CompanyChangeRequest[] }>;
}

export class CompanyChangeRepository implements ICompanyChangeRepository {
  constructor(
    private readonly companies: ModelStatic<Company>,
    private readonly departments: ModelStatic<Department>,
    private readonly employees: ModelStatic<Employee>,
    private readonly requests: ModelStatic<CompanyChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  readonly lockUser = (id: number, transaction: Transaction) =>
    this.users.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly lockCompany = (id: number, transaction: Transaction) =>
    this.companies.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly hasAssignments = async (companyId: number, transaction: Transaction) => {
    const [departments, employees] = await Promise.all([
      this.departments.count({ where: { companyId }, transaction }),
      this.employees.count({ where: { companyId }, transaction }),
    ]);
    return departments > 0 || employees > 0;
  };

  readonly hasPendingRequest = async (companyId: number, transaction: Transaction) =>
    (await this.requests.count({ where: { companyId, requestStatus: 'PENDING_APPROVAL' }, transaction })) > 0;

  readonly findDuplicate = ({ name, excludeId, transaction }: { name: string; excludeId?: number; transaction: Transaction }) =>
    this.companies.findOne({ where: { name, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) }, transaction });

  readonly createRequest = (input: CreationAttributes<CompanyChangeRequest>, transaction: Transaction) =>
    this.requests.create(input, { transaction });

  readonly lockRequest = (id: number, transaction: Transaction) =>
    this.requests.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly applyApprovedRequest = async ({
    request,
    company,
    transaction,
  }: {
    request: CompanyChangeRequest;
    company: Company | null;
    transaction: Transaction;
  }) => {
    const details = { name: request.name, description: request.description, isActive: request.isActive };
    if (company) {
      await company.update(details, { transaction });
    }
    const savedCompany = company ?? (await this.companies.create(details, { transaction }));
    await request.update({ companyId: savedCompany.id }, { transaction });
  };

  readonly reviewRequest = async ({
    request,
    decision,
    checkerId,
    comment,
    transaction,
  }: {
    request: CompanyChangeRequest;
    decision: 'APPROVED' | 'REJECTED';
    checkerId: number;
    comment: string | null;
    transaction: Transaction;
  }) => {
    await request.update(
      { requestStatus: decision, pendingName: null, reviewedBy: checkerId, reviewerComment: comment, reviewedAt: new Date() },
      { transaction },
    );
  };

  readonly recordAudit = async ({
    actorId,
    requestId,
    action,
    description,
    transaction,
  }: {
    actorId: number;
    requestId: number;
    action: 'CREATE' | 'UPDATE';
    description: string;
    transaction: Transaction;
  }) => {
    await this.auditLogs.create(
      {
        userId: actorId,
        action,
        entity: 'user',
        entityId: String(actorId),
        description: `Company change request ${requestId}: ${description}`,
      },
      { transaction },
    );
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
