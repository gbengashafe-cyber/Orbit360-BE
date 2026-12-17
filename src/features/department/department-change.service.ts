import { createHash } from 'node:crypto';
import type { Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { Department } from './department.model';
import type { DepartmentChangeRequest } from './department-change-request.model';
import type { IDepartmentChangeRepository } from './department-change.repository';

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
    private readonly repository: IDepartmentChangeRepository,
    private readonly transactionManager: { transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> },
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
    const user = await this.repository.lockUser(id, transaction);
    const isNotUserAdministrator =
      !user ||
      user.status !== 'ACTIVE' ||
      user.profileType !== 'ADMIN' ||
      !user.permissionSet ||
      user.permissionSet !== 'USER_ADMIN';
    if (isNotUserAdministrator) {
      throw ApiError.forbidden('Only active user administrators can manage departments');
    }
  };
  private readonly assertEmpty = async (departmentId: number, transaction: Transaction) => {
    const hasAssignments = await this.repository.hasAssignments(departmentId, transaction);
    if (hasAssignments) {
      throw ApiError.conflict('Reassign all employees and job roles before deactivating this department');
    }
  };
  private readonly originalForChange = async (departmentId: number, next: DepartmentState, transaction: Transaction) => {
    const department = await this.repository.lockDepartment(departmentId, transaction);
    if (!department) {
      throw ApiError.notFound('Department not found');
    }
    const original = this.state(department);
    if (await this.repository.hasPendingRequest(departmentId, transaction)) {
      throw ApiError.conflict('A department change request is already pending');
    }
    if (this.hash(original) === this.hash(next)) {
      throw ApiError.badRequest('Choose a change to submit');
    }
    if (original.isActive && !next.isActive) {
      await this.assertEmpty(departmentId, transaction);
    }
    return original;
  };
  private readonly approve = async (request: DepartmentChangeRequest, transaction: Transaction) => {
    const company = await this.repository.lockCompany(request.companyId, transaction);
    if (!company || !company.isActive) {
      throw ApiError.conflict('The company is no longer active');
    }
    let department: Department | null = null;
    if (request.departmentId) {
      department = await this.repository.lockDepartment(request.departmentId, transaction);
      if (!department) {
        throw ApiError.conflict('The department no longer exists');
      }
      const departmentHasChanged = !request.originalStateHash || this.hash(this.state(department)) !== request.originalStateHash;
      if (departmentHasChanged) {
        throw ApiError.conflict('The department has changed; submit a new request');
      }
      if (department.isActive && !request.isActive) {
        await this.assertEmpty(department.id, transaction);
      }
    }
    const duplicate = await this.repository.findDuplicate({
      name: request.name,
      companyId: request.companyId,
      excludeId: department?.id,
      transaction,
    });
    if (duplicate) {
      throw ApiError.conflict('A department with this name already exists in the company');
    }
    await this.repository.applyApprovedRequest({ request, department, transaction });
  };

  readonly submit = async ({ departmentId, makerId, input }: { departmentId?: number; makerId: number; input: unknown }) => {
    const next = schema.parse(input);
    return this.transactionManager.transaction(async (transaction) => {
      await this.assertAdmin(makerId, transaction);
      const company = await this.repository.lockCompany(next.companyId, transaction);
      if (!company || !company.isActive) {
        throw ApiError.badRequest('Choose an active company');
      }
      let original: DepartmentState | null = null;
      if (departmentId) {
        original = await this.originalForChange(departmentId, next, transaction);
      } else if (!next.isActive) {
        throw ApiError.badRequest('A new department must be active');
      }
      const duplicate = await this.repository.findDuplicate({
        name: next.name,
        companyId: next.companyId,
        excludeId: departmentId,
        transaction,
      });
      if (duplicate) {
        throw ApiError.conflict('A department with this name already exists in the company');
      }
      const pending = await this.repository.findPendingCreation({ name: next.name, companyId: next.companyId, transaction });
      if (pending) {
        throw ApiError.conflict('A request for this department is already pending');
      }
      const request = await this.repository.createRequest(
        {
          ...next,
          departmentId: departmentId ?? null,
          requestedBy: makerId,
          actionType: departmentId ? 'UPDATE' : 'CREATE',
          originalStateHash: original ? this.hash(original) : null,
        },
        transaction,
      );
      await this.repository.recordAudit({
        actorId: makerId,
        requestId: request.id,
        action: 'CREATE',
        description: 'Submitted',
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
  }) =>
    this.transactionManager.transaction(async (transaction) => {
      await this.assertAdmin(checkerId, transaction);
      const request = await this.repository.lockRequest(requestId, transaction);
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
        await this.approve(request, transaction);
      }
      await this.repository.reviewRequest({ request, decision, checkerId, comment: reviewerComment, transaction });
      await this.repository.recordAudit({
        actorId: checkerId,
        requestId: request.id,
        action: 'UPDATE',
        description: decision === 'APPROVED' ? 'Approved' : 'Rejected',
        transaction,
      });
      return { id: request.id };
    });
  readonly list = ({ page, rows }: { page: number; rows: number }) => this.repository.list({ page, rows });
}
