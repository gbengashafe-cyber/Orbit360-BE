import { z } from 'zod';
import type { assertEmployeeInHrScope } from '../../dashboard/hr-dashboard/hr-workflow-scope';
import { ApiError } from '../../utils/api-error';
import type { Exit } from './exit.model';

type ExitActor = { id: number; permissions: string[]; employeeRecord?: { id: number } } | undefined;

// Set only by the review and approval endpoints.
const DECISION_FIELDS = [
  'reviewerComment',
  'reviewerComments',
  'reviewerId',
  'reviewerDate',
  'finalComments',
  'finalApprovalStatus',
  'finalApprovalDate',
  'finalApprovalBy',
];
const IDENTITY_FIELDS = ['id', 'employeeId', 'createdAt', 'updatedAt'];
const CLEARANCE_FIELDS = [
  'itAdminClearance',
  'supervisorClearance',
  'financeClearance',
  'hrClearance',
  'itClearanceStatus',
  'itClearanceDate',
  'itComments',
  'supervisorApprovalDate',
  'supervisorComments',
];
const OPEN_STATUSES: Exit['status'][] = ['submitted', 'under_review', 'clearance_pending'];

const hasAnyField = (body: Record<string, unknown>, fields: string[]) =>
  fields.some((field) => Object.prototype.hasOwnProperty.call(body, field));

// Owners submit, read and withdraw their own exit request. HR access needs an exit permission and an organizational
// assignment that covers the employee.
export class ExitAccessService {
  constructor(private readonly assertInHrScope: typeof assertEmployeeInHrScope) {}

  // A request can be deleted only while it is open; decided requests are kept.
  readonly openStatuses = OPEN_STATUSES;

  private readonly isOwner = (actor: ExitActor, employeeId: number) => actor?.employeeRecord?.id === employeeId;

  readonly assertCanRead = async (actor: ExitActor, employeeId: unknown): Promise<number> => {
    const id = z.coerce.number().int().positive().parse(employeeId);
    if (this.isOwner(actor, id)) return id;
    if (!actor?.permissions.some((permission) => ['MANAGE_EXITS', 'APPROVE_EXITS'].includes(permission))) {
      throw ApiError.forbidden('You do not have permission to access this exit request');
    }
    await this.assertInHrScope(actor.id, id);
    return id;
  };

  readonly assertCanCreate = (actor: ExitActor, body: Record<string, unknown>) => {
    if (!this.isOwner(actor, Number(body.employeeId))) {
      throw ApiError.forbidden('You can only submit an exit request for yourself');
    }
    const startsDecided = body.status !== undefined && body.status !== 'submitted';
    if (startsDecided || hasAnyField(body, [...DECISION_FIELDS, ...CLEARANCE_FIELDS])) {
      throw ApiError.badRequest('A new exit request cannot include a decision or clearance');
    }
  };

  // Permissions are checked by the route. HR staff do not process their own exit.
  readonly assertCanProcess = async (actor: ExitActor, employeeId: number) => {
    if (!actor || this.isOwner(actor, employeeId)) {
      throw ApiError.forbidden('You cannot process your own exit request');
    }
    await this.assertInHrScope(actor.id, employeeId);
  };

  readonly assertValidUpdate = (exit: Exit, body: Record<string, unknown>) => {
    if (hasAnyField(body, DECISION_FIELDS) || ['approved', 'rejected'].includes(String(body.status).trim().toLowerCase())) {
      throw ApiError.badRequest('Use the review or approval endpoints to record a decision');
    }
    if (hasAnyField(body, IDENTITY_FIELDS)) throw ApiError.badRequest('The exit request owner cannot be changed');
    const { status } = body;
    if (status !== undefined && ![...OPEN_STATUSES, 'withdrawn', 'completed'].includes(status as string)) {
      throw ApiError.badRequest('Invalid exit status');
    }

    if (['rejected', 'withdrawn', 'completed'].includes(exit.status)) throw ApiError.conflict('This exit request is closed');
    if (exit.status === 'approved' && status !== undefined && status !== 'completed') {
      throw ApiError.conflict('An approved exit request can only be completed');
    }
    if (status === 'completed' && exit.status !== 'approved') {
      throw ApiError.conflict('An exit request must be approved before it is completed');
    }
  };

  readonly assertOwnsForDelete = (actor: ExitActor, employeeId: number) => {
    if (!this.isOwner(actor, employeeId)) throw ApiError.forbidden('Only the employee can delete this exit request');
  };
}
