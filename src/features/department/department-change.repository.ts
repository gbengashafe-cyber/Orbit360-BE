import { Op, type CreationAttributes, type ModelStatic, type Transaction } from 'sequelize';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { Company } from '../company/company.model';
import type { Employee } from '../employee/employee.model';
import type { JobRole } from '../job-role/job-role.model';
import type { User } from '../users/user.model';
import type { DepartmentChangeRequest } from './department-change-request.model';
import type { Department } from './department.model';

export interface IDepartmentChangeRepository {
  lockUser(id: number, transaction: Transaction): Promise<User | null>;
  lockCompany(id: number, transaction: Transaction): Promise<Company | null>;
  lockDepartment(id: number, transaction: Transaction): Promise<Department | null>;
  hasAssignments(departmentId: number, transaction: Transaction): Promise<boolean>;
  hasPendingRequest(departmentId: number, transaction: Transaction): Promise<boolean>;
  findDuplicate(input: {
    name: string;
    companyId: number;
    excludeId?: number;
    transaction: Transaction;
  }): Promise<Department | null>;
  findPendingCreation(input: {
    name: string;
    companyId: number;
    transaction: Transaction;
  }): Promise<DepartmentChangeRequest | null>;
  createRequest(input: CreationAttributes<DepartmentChangeRequest>, transaction: Transaction): Promise<DepartmentChangeRequest>;
  lockRequest(id: number, transaction: Transaction): Promise<DepartmentChangeRequest | null>;
  applyApprovedRequest(input: {
    request: DepartmentChangeRequest;
    department: Department | null;
    transaction: Transaction;
  }): Promise<void>;
  reviewRequest(input: {
    request: DepartmentChangeRequest;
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
  list(input: { page: number; rows: number }): Promise<{ count: number; rows: DepartmentChangeRequest[] }>;
}

export class DepartmentChangeRepository implements IDepartmentChangeRepository {
  constructor(
    private readonly departments: ModelStatic<Department>,
    private readonly companies: ModelStatic<Company>,
    private readonly employees: ModelStatic<Employee>,
    private readonly roles: ModelStatic<JobRole>,
    private readonly requests: ModelStatic<DepartmentChangeRequest>,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
  ) {}

  readonly lockUser = (id: number, transaction: Transaction) =>
    this.users.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly lockCompany = (id: number, transaction: Transaction) =>
    this.companies.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly lockDepartment = (id: number, transaction: Transaction) =>
    this.departments.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly hasAssignments = async (departmentId: number, transaction: Transaction) => {
    const [employees, roles] = await Promise.all([
      this.employees.count({ where: { departmentId }, transaction }),
      this.roles.count({ where: { departmentId }, transaction }),
    ]);
    return employees > 0 || roles > 0;
  };

  readonly hasPendingRequest = async (departmentId: number, transaction: Transaction) =>
    (await this.requests.count({ where: { departmentId, requestStatus: 'PENDING_APPROVAL' }, transaction })) > 0;

  readonly findDuplicate = ({
    name,
    companyId,
    excludeId,
    transaction,
  }: {
    name: string;
    companyId: number;
    excludeId?: number;
    transaction: Transaction;
  }) =>
    this.departments.findOne({
      where: { name, companyId, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) },
      transaction,
    });

  readonly findPendingCreation = ({
    name,
    companyId,
    transaction,
  }: {
    name: string;
    companyId: number;
    transaction: Transaction;
  }) =>
    this.requests.findOne({ where: { actionType: 'CREATE', name, companyId, requestStatus: 'PENDING_APPROVAL' }, transaction });

  readonly createRequest = (input: CreationAttributes<DepartmentChangeRequest>, transaction: Transaction) =>
    this.requests.create(input, { transaction });

  readonly lockRequest = (id: number, transaction: Transaction) =>
    this.requests.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

  readonly applyApprovedRequest = async ({
    request,
    department,
    transaction,
  }: {
    request: DepartmentChangeRequest;
    department: Department | null;
    transaction: Transaction;
  }) => {
    const details = {
      name: request.name,
      description: request.description,
      companyId: request.companyId,
      isActive: request.isActive,
    };
    if (department) {
      await department.update(details, { transaction });
    }
    const savedDepartment = department ?? (await this.departments.create(details, { transaction }));
    await request.update({ departmentId: savedDepartment.id }, { transaction });
  };

  readonly reviewRequest = async ({
    request,
    decision,
    checkerId,
    comment,
    transaction,
  }: {
    request: DepartmentChangeRequest;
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
        description: `Department change request ${requestId}: ${description}`,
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
