import { Op, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { Employee } from '../employee/employee.model';
import { EmployeeChangeRequest } from '../employee/employee-change-request.model';
import { EmployeeSuspension } from '../employee/employee-suspension.model';
import { JobRolePermissions } from '../permissions/permission.model';
import { identity, MovementIdentity } from './staff-movement.authority';
import { TERMINAL_STATES } from './staff-movement.foundation';
import { MovementHrScope, MovementRequest, MovementRequestDetail } from './staff-movement.models';

export const HR_AUTHORITIES = ['HR_OFFICER', 'HR_MANAGER'] as const;
export type HrAuthority = (typeof HR_AUTHORITIES)[number];
export const hrPermission: Record<HrAuthority, string> = {
  HR_OFFICER: 'REVIEW_STAFF_MOVEMENT',
  HR_MANAGER: 'APPROVE_STAFF_MOVEMENT',
};
export interface Coverage {
  group: boolean;
  companies: number[];
}

const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );

/**
 * D20: HR authority needs the HR permission on the user's job role AND an active, explicit scope grant.
 * Returns null when either is missing. Group-wide coverage exists only through a deliberate NULL-company grant.
 */
export async function coverage(
  actor: MovementIdentity,
  authority: HrAuthority,
  transaction: Transaction,
): Promise<Coverage | null> {
  const options = { transaction, lock: transaction.LOCK.SHARE };
  const permitted = await JobRolePermissions.findOne({
    where: { jobRoleId: actor.employee.jobRoleId, permission: hrPermission[authority] },
    ...options,
  });
  if (!permitted) {
    return null;
  }
  const today = lagosToday();
  const rows = await MovementHrScope.findAll({
    where: {
      userId: actor.user.id,
      authority,
      active: true,
      startsOn: { [Op.lte]: today },
      [Op.or]: [{ endsOn: null }, { endsOn: { [Op.gte]: today } }],
    },
    ...options,
  });
  if (!rows.length) {
    return null;
  }
  return {
    group: rows.some((row) => row.get('companyId') == null),
    companies: [...new Set(rows.map((row) => Number(row.get('companyId'))).filter(Boolean))],
  };
}

export const covers = (scope: Coverage | null, companies: number[]) =>
  !!scope && (scope.group || companies.every((company) => scope.companies.includes(company)));

export interface ActorContext {
  actor: MovementIdentity;
  officer: Coverage | null;
  manager: Coverage | null;
  supervises: boolean;
  capable: boolean;
}

/** Resolves the caller's Staff Movement capabilities once per transaction. */
export async function actorContext(userId: number, transaction: Transaction): Promise<ActorContext | null> {
  const actor = await identity(userId, transaction);
  if (!actor) {
    return null;
  }
  const officer = await coverage(actor, 'HR_OFFICER', transaction);
  const manager = await coverage(actor, 'HR_MANAGER', transaction);
  const supervises = !!(await Employee.findOne({
    where: { supervisorId: actor.employee.id, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] } },
    attributes: ['id'],
    transaction,
  }));
  const initiated = !!(await MovementRequest.findOne({ where: { initiatedBy: userId }, attributes: ['id'], transaction }));
  const receiving =
    !initiated &&
    !!(await MovementRequestDetail.findOne({
      where: { receivingSupervisorId: actor.employee.id },
      attributes: ['id'],
      include: [
        {
          model: MovementRequest,
          as: 'request',
          attributes: [],
          required: true,
          where: { status: { [Op.notIn]: ['DRAFT', 'PENDING_HR_OFFICER_AUTHORIZATION', 'PENDING_HR_MANAGER_AUTHORIZATION'] } },
        },
      ],
      transaction,
    }));
  return { actor, officer, manager, supervises, capable: !!(officer || manager || supervises || initiated || receiving) };
}

/** D19: a submitted movement must not proceed while a full-snapshot employee amendment is pending. */
export async function assertNoPendingAmendment(employeeId: number, transaction: Transaction) {
  const pending = await EmployeeChangeRequest.findOne({
    where: { employeeId, status: 'PENDING_APPROVAL' },
    attributes: ['id'],
    transaction,
    lock: transaction.LOCK.SHARE,
  });
  if (pending) {
    throw ApiError.conflict(
      'This employee has a pending employee-record amendment. It must be approved or rejected before the movement can continue.',
    );
  }
  const openSuspension = await EmployeeSuspension.findOne({
    where: { employeeId, status: 'ACTIVE' },
    attributes: ['id'],
    transaction,
    lock: transaction.LOCK.SHARE,
  });
  if (openSuspension) {
    throw ApiError.conflict('The suspension must be closed before staff movement can continue.');
  }
}

/**
 * D19 (reverse direction): an employee-record amendment must not be raised or approved while the employee has a
 * submitted, unfinished Staff Movement request. Drafts do not block amendments.
 * Lock order matches Staff Movement (request rows, then the employee row) to avoid deadlocks with completion.
 */
export async function assertNoSubmittedMovement(
  employeeId: number,
  transaction: Transaction,
  /** Runs after the request read and before the employee lock (used to take SBU payroll locks in order). */
  beforeEmployeeLock?: () => Promise<void>,
) {
  const open = await MovementRequest.findOne({
    where: { employeeId, status: { [Op.notIn]: ['DRAFT', ...TERMINAL_STATES] } },
    attributes: ['id'],
    transaction,
    lock: transaction.LOCK.SHARE,
  });
  if (!open && beforeEmployeeLock) {
    await beforeEmployeeLock();
  }
  await Employee.findByPk(employeeId, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });
  if (open) {
    throw ApiError.conflict(
      'This employee has a Staff Movement request in progress. Employee-record amendments are blocked until it is completed or cancelled.',
    );
  }
}
