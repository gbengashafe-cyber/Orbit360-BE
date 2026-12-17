import { Op } from 'sequelize';
import { JobRolePermissions } from '../permissions/permission.model';
import type { Permission } from '../permissions';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { User } from '../users/user.model';
import { filterUsersInHrScopeForEmployee } from '../../dashboard/hr-dashboard/hr-workflow-scope';

/**
 * A recipient as an event knows it. Employee-facing events usually know the employee record;
 * user accounts are resolved from the explicit users.employee_id relationship.
 *
 * Reviewer events use persisted assignment or action permissions, subject to employment and maker exclusions.
 */
export type RecipientRef = WorkflowRecipient | { kind: 'user'; userId: number } | { kind: 'employee'; employeeId: number };
export interface WorkflowRecipient {
  kind: 'workflow';
  permission?: Permission;
  supervisorOf?: number;
  assignedEmployeeId?: number;
  assignedUserId?: number;
  excludeEmployeeId?: number;
  excludeUserId?: number;
  requiresHrScope?: boolean;
  scopeEmployeeId?: number;
}
type UserRef = Extract<RecipientRef, { kind: 'user' }>;
type EmployeeRef = Extract<RecipientRef, { kind: 'employee' }>;

export type UnresolvedReason = 'user_not_found' | 'employee_not_found' | 'employee_has_no_user';
export interface UnresolvedRecipient {
  ref: RecipientRef;
  reason: UnresolvedReason;
}
export interface ResolvedRecipients {
  userIds: number[];
  unresolved: UnresolvedRecipient[];
}

// Logs carry ids only, never names or email addresses.
const describe = (ref: RecipientRef) => {
  if (ref.kind === 'user') {
    return `user ${ref.userId}`;
  }
  if (ref.kind === 'employee') {
    return `employee ${ref.employeeId}`;
  }
  return 'workflow reviewer';
};

/** Ids of existing, non-deleted users (users are paranoid, so soft-deleted accounts are excluded). */
const findExistingUserIds = async (refs: UserRef[]) => {
  if (!refs.length) {
    return new Set<number>();
  }
  const users = await User.findAll({
    where: { id: { [Op.in]: [...new Set(refs.map((ref) => ref.userId))] } },
    attributes: ['id'],
    logging: false,
  });
  return new Set(users.map((user) => user.id));
};

/** employeeId -> userId (or null when the employee exists but has no linked account). Missing employees are absent. */
const mapEmployeesToUsers = async (refs: EmployeeRef[]) => {
  const result = new Map<number, number | null>();
  if (refs.length) {
    const employees = await Employee.findAll({
      where: { id: { [Op.in]: [...new Set(refs.map((ref) => ref.employeeId))] } },
      attributes: ['id'],
      logging: false,
    });
    const employeeIds = employees.map((employee) => employee.id);
    const users = employeeIds.length
      ? await User.findAll({
          where: { employeeId: { [Op.in]: employeeIds } },
          attributes: ['id', 'employeeId'],
          logging: false,
        })
      : [];
    const userIdByEmployeeId = new Map(
      users.filter((user) => user.employeeId !== null).map((user) => [Number(user.employeeId), user.id]),
    );
    employees.forEach((employee) => result.set(employee.id, userIdByEmployeeId.get(employee.id) ?? null));
  }
  return result;
};

export class NotificationRecipients {
  /**
   * Resolves recipient references to existing user account ids.
   * Never guesses: anything that cannot be matched exactly is reported in `unresolved` and logged as a warning.
   * The result has no duplicate user ids, in the order the references were given.
   */
  static readonly resolve = async (refs: RecipientRef[], context = 'notification'): Promise<ResolvedRecipients> => {
    const [existingUserIds, employeeUsers] = await Promise.all([
      findExistingUserIds(refs.filter((ref): ref is UserRef => ref.kind === 'user')),
      mapEmployeesToUsers(refs.filter((ref): ref is EmployeeRef => ref.kind === 'employee')),
    ]);

    const userIds: number[] = [];
    const unresolved: UnresolvedRecipient[] = [];

    for (const ref of refs) {
      if (ref.kind === 'workflow') {
        const eligible = await this.resolveWorkflow(ref);
        for (const id of eligible) {
          if (!userIds.includes(id)) {
            userIds.push(id);
          }
        }
        continue;
      }
      const { userId, reason } = NotificationRecipients.lookup(ref, existingUserIds, employeeUsers);
      if (userId === null) {
        unresolved.push({ ref, reason: reason as UnresolvedReason });
      } else if (!userIds.includes(userId)) {
        userIds.push(userId);
      }
    }

    unresolved.forEach(({ ref, reason }) => logger.warn(`[${context}] Recipient skipped: ${describe(ref)} (${reason})`));

    return { userIds, unresolved };
  };

  private static async resolveWorkflow(ref: WorkflowRecipient): Promise<number[]> {
    if (!ref.permission && !ref.supervisorOf && !ref.assignedUserId && !ref.assignedEmployeeId) {
      return [];
    }
    let employeeId: number | undefined;
    if (ref.assignedEmployeeId) {
      employeeId = ref.assignedEmployeeId;
    }
    if (ref.supervisorOf) {
      const owner = await Employee.findByPk(ref.supervisorOf, { attributes: ['supervisorId'], logging: false });
      if (!owner?.supervisorId || owner.supervisorId === ref.supervisorOf) {
        return [];
      }
      employeeId = owner.supervisorId;
    }
    const roles = ref.permission
      ? await JobRolePermissions.findAll({
          where: { permission: ref.permission },
          attributes: ['jobRoleId'],
          logging: false,
        })
      : [];
    const candidates = await User.findAll({
      where: {
        status: 'ACTIVE',
        ...(employeeId && { employeeId }),
        ...(ref.assignedUserId && { id: ref.assignedUserId }),
      },
      attributes: ['id', 'employeeId'],
      logging: false,
    });
    if (!candidates.length || (employeeId && candidates.length !== 1)) {
      return [];
    }
    const candidateEmployeeIds = candidates.map((user) => user.employeeId).filter((id): id is number => typeof id === 'number');
    const employees = await Employee.findAll({
      where: { id: { [Op.in]: candidateEmployeeIds } },
      attributes: ['id', 'status', 'jobRoleId'],
      logging: false,
    });
    const eligibleUserIds = candidates
      .filter((user) => {
        const employee = employees.find((candidate) => candidate.id === user.employeeId);
        if (user.id === ref.excludeUserId) {
          return false;
        }
        if (!employee) {
          return false;
        }
        if (ref.permission && !roles.some((role) => role.jobRoleId === employee.jobRoleId)) {
          return false;
        }
        return ['ACTIVE', 'ON_LEAVE'].includes(employee.status) && employee.id !== ref.excludeEmployeeId;
      })
      .map((user) => user.id);
    if (!ref.requiresHrScope) {
      return eligibleUserIds;
    }
    if (!ref.scopeEmployeeId) {
      return [];
    }
    return filterUsersInHrScopeForEmployee(eligibleUserIds, ref.scopeEmployeeId);
  }

  private static lookup(
    ref: UserRef | EmployeeRef,
    existingUserIds: Set<number>,
    employeeUsers: Map<number, number | null>,
  ): { userId: number | null; reason?: UnresolvedReason } {
    if (ref.kind === 'user') {
      return existingUserIds.has(ref.userId) ? { userId: ref.userId } : { userId: null, reason: 'user_not_found' };
    }
    if (!employeeUsers.has(ref.employeeId)) {
      return { userId: null, reason: 'employee_not_found' };
    }

    const userId = employeeUsers.get(ref.employeeId) ?? null;
    return userId === null ? { userId: null, reason: 'employee_has_no_user' } : { userId };
  }
}
