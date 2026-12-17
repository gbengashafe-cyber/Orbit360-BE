import { createHash } from 'node:crypto';
import { UniqueConstraintError, type Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { CompanyChangeRequest } from './company-change-request.model';
import type { ICompanyChangeRepository } from './company-change.repository';
import type { Company } from './company.model';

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
    private readonly repository: ICompanyChangeRepository,
    private readonly transactionManager: { transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> },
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
    const user = await this.repository.lockUser(id, transaction);
    const isNotUserAdministrator =
      !user ||
      user.status !== 'ACTIVE' ||
      user.profileType !== 'ADMIN' ||
      !user.permissionSet ||
      user.permissionSet !== 'USER_ADMIN';
    if (isNotUserAdministrator) {
      throw ApiError.forbidden('Only active user administrators can manage companies');
    }
  };
  private readonly assertEmpty = async (companyId: number, transaction: Transaction) => {
    const hasAssignments = await this.repository.hasAssignments(companyId, transaction);
    if (hasAssignments) {
      throw ApiError.conflict('Reassign all employees and departments before deactivating this company');
    }
  };
  private readonly approve = async (request: CompanyChangeRequest, transaction: Transaction) => {
    let company: Company | null = null;
    if (request.companyId) {
      company = await this.repository.lockCompany(request.companyId, transaction);
      if (!company) {
        throw ApiError.conflict('The company no longer exists');
      }
      const companyHasChanged = !request.originalStateHash || this.hash(this.state(company)) !== request.originalStateHash;
      if (companyHasChanged) {
        throw ApiError.conflict('The company has changed; submit a new request');
      }
      if (company.isActive && !request.isActive) {
        await this.assertEmpty(company.id, transaction);
      }
    }
    const duplicate = await this.repository.findDuplicate({ name: request.name, excludeId: company?.id, transaction });
    if (duplicate) {
      throw ApiError.conflict('A company with this name already exists');
    }
    await this.repository.applyApprovedRequest({ request, company, transaction });
  };
  readonly submit = async ({ companyId, makerId, input }: { companyId?: number; makerId: number; input: unknown }) => {
    const next = schema.parse(input);
    try {
      return await this.transactionManager.transaction(async (transaction) => {
        await this.assertAdmin(makerId, transaction);
        let original: CompanyState | null = null;
        if (companyId) {
          const company = await this.repository.lockCompany(companyId, transaction);
          if (!company) {
            throw ApiError.notFound('Company not found');
          }
          original = this.state(company);
          if (await this.repository.hasPendingRequest(companyId, transaction)) {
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
        const duplicate = await this.repository.findDuplicate({ name: next.name, excludeId: companyId, transaction });
        if (duplicate) {
          throw ApiError.conflict('A company with this name already exists');
        }
        const request = await this.repository.createRequest(
          {
            ...next,
            companyId: companyId ?? null,
            pendingName: companyId ? null : next.name,
            requestedBy: makerId,
            actionType: companyId ? 'UPDATE' : 'CREATE',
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
      return await this.transactionManager.transaction(async (transaction) => {
        await this.assertAdmin(checkerId, transaction);
        const request = await this.repository.lockRequest(requestId, transaction);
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
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw ApiError.conflict('A company with this name already exists');
      }
      throw error;
    }
  };
  readonly list = ({ page, rows }: { page: number; rows: number }) => this.repository.list({ page, rows });
}
