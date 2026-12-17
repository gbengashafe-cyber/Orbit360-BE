import { Op, Transaction } from 'sequelize';
import { Employee } from '../employee/employee.model';
import { JobRolePermissions } from '../permissions/permission.model';
import { User } from '../users/user.model';
import { MovementHrScope } from './staff-movement.models';
import { HrAuthority, hrPermission } from './staff-movement.scope';

/**
 * Revision 3 notification contract. Revision 5 dispatches these through NotificationService.notifyAfterCommit
 * (after the movement transaction commits, best effort, deduplicated by event:recordId:revision). Payloads carry ids only.
 * Every transition audit row records the event name in `changes.event`.
 */
export const MOVEMENT_EVENT_AUDIENCE = {
  SUBMITTED: ['HR_OFFICERS'],
  RESUBMITTED: ['HR_OFFICERS'],
  HR_OFFICER_AUTHORIZED: ['HR_MANAGERS'],
  HR_MANAGER_AUTHORIZED: ['RECEIVER'], // receiving supervisor acceptance required
  RETURNED: ['INITIATOR'],
  ACCEPTED: ['INITIATOR', 'HR_OFFICERS', 'HR_MANAGERS', 'RECEIVER'], // D12; receiver gets "resumption due"
  DECLINED: ['INITIATOR', 'HR_OFFICERS', 'HR_MANAGERS'],
  RESUMPTION_DATE_AUTHORIZED: ['RECEIVER', 'INITIATOR'],
  CANCELLED: ['INITIATOR', 'HR_OFFICERS', 'HR_MANAGERS', 'RECEIVER_IF_HANDED_OFF'],
  COMPLETED: ['EMPLOYEE', 'INITIATOR', 'RECEIVER', 'HR_OFFICERS', 'HR_MANAGERS'], // D9: the only employee notice
  PAYROLL_ELIGIBILITY_REASSIGNED: ['HR_OFFICERS', 'HR_MANAGERS'], // D26, cross-SBU only
  SUPERVISOR_APPROVALS_REASSIGNED: ['NEW_SUPERVISOR'], // D17, when pending leave or training approvals exist
  DISCARDED: [],
  LEGACY_WITHDRAWN: [],
  EDITED: [],
} as const;
export type MovementEvent = keyof typeof MOVEMENT_EVENT_AUDIENCE;

export interface EventContext {
  companies: number[]; // every SBU the request touches
  makerUserId: number;
  subjectEmployeeId: number;
  receiverEmployeeId: number | null;
  currentSupervisorEmployeeId: number | null;
  handedOff: boolean;
}

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );

export async function userForEmployee(employeeId: number | null, transaction: Transaction) {
  if (!employeeId) {
    return null;
  }
  const employee = await Employee.findByPk(employeeId, { attributes: ['email'], transaction });
  if (!employee) {
    return null;
  }
  const users = await User.findAll({
    where: { email: employee.email, status: 'ACTIVE' },
    attributes: ['id'],
    limit: 2,
    transaction,
  });
  return users.length === 1 ? users[0].id : null;
}

/** Active HR users whose permission and explicit scope (D20) cover every SBU of the request. */
export async function scopedHrUsers(authority: HrAuthority, companies: number[], transaction: Transaction) {
  const on = today();
  const rows = await MovementHrScope.findAll({
    where: { authority, active: true, startsOn: { [Op.lte]: on }, [Op.or]: [{ endsOn: null }, { endsOn: { [Op.gte]: on } }] },
    attributes: ['userId', 'companyId'],
    transaction,
  });
  const byUser = new Map<number, Set<number | null>>();
  for (const row of rows) {
    const set = byUser.get(Number(row.get('userId'))) ?? new Set();
    set.add(row.get('companyId') == null ? null : Number(row.get('companyId')));
    byUser.set(Number(row.get('userId')), set);
  }
  const covered = [...byUser].filter(([, set]) => set.has(null) || companies.every((c) => set.has(c))).map(([id]) => id);
  if (!covered.length) {
    return [];
  }
  const users = await User.findAll({
    where: { id: { [Op.in]: covered }, status: 'ACTIVE' },
    attributes: ['id', 'employeeId'],
    transaction,
  });
  const result: number[] = [];
  for (const user of users) {
    const employee = user.employeeId && (await Employee.findByPk(user.employeeId, { attributes: ['jobRoleId'], transaction }));
    if (
      employee &&
      (await JobRolePermissions.findOne({
        where: { jobRoleId: employee.jobRoleId, permission: hrPermission[authority] },
        transaction,
      }))
    ) {
      result.push(user.id);
    }
  }
  return result;
}

/** Resolves recipients for an event. Conflicted HR users and the subject are never internal recipients. */
export async function resolveRecipients(event: MovementEvent, ctx: EventContext, transaction: Transaction) {
  const subjectUser = await userForEmployee(ctx.subjectEmployeeId, transaction);
  const receiverUser = await userForEmployee(ctx.receiverEmployeeId, transaction);
  const conflicted = new Set([
    ctx.makerUserId,
    subjectUser,
    receiverUser,
    await userForEmployee(ctx.currentSupervisorEmployeeId, transaction),
  ]);
  const recipients = new Set<number>();
  for (const audience of MOVEMENT_EVENT_AUDIENCE[event] as readonly string[]) {
    if (audience === 'INITIATOR') {
      recipients.add(ctx.makerUserId);
    }
    if ((audience === 'RECEIVER' || (audience === 'RECEIVER_IF_HANDED_OFF' && ctx.handedOff)) && receiverUser) {
      recipients.add(receiverUser);
    }
    if (audience === 'EMPLOYEE' && subjectUser) {
      recipients.add(subjectUser);
    }
    if (audience === 'NEW_SUPERVISOR' && receiverUser) {
      recipients.add(receiverUser);
    }
    if (audience === 'HR_OFFICERS' || audience === 'HR_MANAGERS') {
      for (const id of await scopedHrUsers(
        audience === 'HR_OFFICERS' ? 'HR_OFFICER' : 'HR_MANAGER',
        ctx.companies,
        transaction,
      )) {
        if (!conflicted.has(id)) {
          recipients.add(id);
        }
      }
    }
  }
  if (event !== 'COMPLETED' && subjectUser) {
    recipients.delete(subjectUser);
  } // D9
  return [...recipients];
}
