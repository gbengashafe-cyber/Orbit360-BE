import { Op, Transaction } from 'sequelize';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { User } from '../users/user.model';
import { JobRolePermissions } from '../permissions/permission.model';
import { MovementIdentity } from './staff-movement.authority';

export const id = z.number().int().positive();
export const note = z.string().trim().min(1).max(4000);

/** Revision 2 supervisor-led transfer form. Every field is optional in a draft and validated again on submission. */
export const supervisorFormSchema = z.strictObject({
  destinationCompanyId: id.optional(),
  destinationDepartmentId: id.optional(),
  receivingSupervisorId: id.optional(),
  expectedResumptionDate: z.iso.date().optional(),
  reason: note.optional(),
  additionalInformation: note.optional(),
});
export type SupervisorForm = z.infer<typeof supervisorFormSchema>;

export const createSchema = z.strictObject({
  employeeId: id,
  // Only SUPERVISOR_TRANSFER is accepted. Other values are reported as superseded paths, not as malformed input.
  path: z.string().max(40).optional(),
  savedStep: z.number().int().min(0).max(3).optional(),
  form: supervisorFormSchema.default({}),
});

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const valid = schema.safeParse(value);
  if (!valid.success) {
    throw ApiError.badRequest(
      'Invalid movement input: ' + valid.error.issues.map((issue) => issue.path.join('.') || 'body').join(', '),
    );
  }
  return valid.data;
}

export const businessDate = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );

const ELIGIBLE = ['ACTIVE', 'ON_LEAVE'];
export const fullName = (e: { firstName?: string | null; lastName?: string | null }) =>
  [e.firstName, e.lastName].filter(Boolean).join(' ');

/**
 * D1: the actor must be the subject's current supervisor, read live from employees.supervisor_id.
 * Locks the subject row; `eligibility` also requires the subject to be in active employment.
 */
export async function requireCurrentSupervisor(
  actor: MovementIdentity,
  subjectId: number,
  transaction: Transaction,
  { eligibility = false, write = true } = {},
) {
  const subject = await Employee.findByPk(subjectId, {
    transaction,
    lock: write ? transaction.LOCK.UPDATE : transaction.LOCK.SHARE,
  });
  if (!subject || subject.id === actor.employee.id || subject.supervisorId !== actor.employee.id) {
    throw ApiError.forbidden("Only the employee's current supervisor can manage this movement");
  }
  if (eligibility && !ELIGIBLE.includes(subject.status)) {
    throw ApiError.conflict('This employee is not currently eligible for movement');
  }
  return subject;
}

export const SUPERVISORY_PERMISSION = 'SUPERVISE_EMPLOYEES';

/**
 * D21: authoritative supervisory eligibility. The employee must be ACTIVE with exactly one ACTIVE account, and either
 * that account's job role holds SUPERVISE_EMPLOYEES (supports newly appointed supervisors) or the employee already
 * supervises at least one active employee through an approved reporting line. A login alone is never sufficient.
 */
export async function supervisoryEligibility(employee: Employee, transaction: Transaction) {
  if (employee.status !== 'ACTIVE') {
    return { eligible: false, reason: 'not active' } as const;
  }
  const users = await User.findAll({
    where: { employeeId: employee.id, status: 'ACTIVE' },
    attributes: ['id'],
    limit: 2,
    transaction,
  });
  if (users.length !== 1) {
    return { eligible: false, reason: 'account' } as const;
  }
  const permitted = await JobRolePermissions.findOne({
    where: { jobRoleId: employee.jobRoleId, permission: SUPERVISORY_PERMISSION },
    attributes: ['id'],
    transaction,
  });
  if (permitted) {
    return { eligible: true, user: users[0] } as const;
  }
  const report = await Employee.findOne({
    where: { supervisorId: employee.id, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] } },
    attributes: ['id'],
    transaction,
  });
  return report ? ({ eligible: true, user: users[0] } as const) : ({ eligible: false, reason: 'authority' } as const);
}

/** True when `subjectId` appears in the reporting chain above `employeeId`. */
async function reportsTo(employeeId: number, subjectId: number, transaction: Transaction) {
  const seen = new Set<number>();
  let next = (await Employee.findByPk(employeeId, { attributes: ['supervisorId'], transaction }))?.supervisorId ?? null;
  while (next != null && !seen.has(next) && seen.size < 200) {
    if (next === subjectId) {
      return true;
    }
    seen.add(next);
    next = (await Employee.findByPk(next, { attributes: ['supervisorId'], transaction }))?.supervisorId ?? null;
  }
  return false;
}

/**
 * Validates the destination SBU, department and receiving supervisor against authoritative records.
 * Draft saves validate only what is supplied; `complete` requires everything needed for submission.
 */
export async function resolveDestination(
  subject: Employee,
  initiatorEmployeeId: number,
  form: SupervisorForm,
  transaction: Transaction,
  complete: boolean,
) {
  const options = { transaction, lock: transaction.LOCK.SHARE };
  let company: Company | null = null;
  let department: Department | null = null;
  let receiver: Employee | null = null;
  if (form.destinationCompanyId) {
    company = await Company.findByPk(form.destinationCompanyId, options);
    if (!company) {
      throw ApiError.badRequest('Select an existing destination SBU');
    }
  }
  if (form.destinationDepartmentId) {
    if (!company) {
      throw ApiError.badRequest('Select the destination SBU before the department');
    }
    department = await Department.findOne({ where: { id: form.destinationDepartmentId, companyId: company.id }, ...options });
    if (!department) {
      throw ApiError.badRequest('The destination department does not belong to the selected SBU');
    }
    if (department.id === subject.departmentId) {
      throw ApiError.badRequest("Choose a department different from the employee's current department");
    }
  }
  if (form.receivingSupervisorId) {
    if (!company || !department) {
      throw ApiError.badRequest('Select the destination department before the receiving supervisor');
    }
    receiver = await Employee.findByPk(form.receivingSupervisorId, options);
    if (receiver?.id === subject.id) {
      throw ApiError.badRequest('The employee cannot report to themselves');
    }
    if (receiver?.id === initiatorEmployeeId) {
      throw ApiError.badRequest('The initiating supervisor cannot also be the receiving supervisor');
    }
    if (
      !receiver ||
      receiver.status !== 'ACTIVE' ||
      receiver.companyId !== company.id ||
      receiver.departmentId !== department.id
    ) {
      throw ApiError.badRequest('Select an active receiving supervisor in the destination department');
    }
    const eligibility = await supervisoryEligibility(receiver, transaction);
    if (!eligibility.eligible) {
      throw ApiError.badRequest(
        eligibility.reason === 'account'
          ? 'The receiving supervisor needs one active Orbit360 account'
          : 'The selected employee is not authorized to supervise staff. Choose an eligible receiving supervisor.',
      );
    }
    if (await reportsTo(receiver.id, subject.id, transaction)) {
      throw ApiError.badRequest('This would create a circular reporting line');
    }
  }
  if (complete) {
    if (!company || !department || !receiver) {
      throw ApiError.badRequest('Choose the destination SBU, department and receiving supervisor before submitting');
    }
    if (!form.expectedResumptionDate || form.expectedResumptionDate < businessDate()) {
      throw ApiError.badRequest('Enter an expected resumption date from today onward');
    }
    if (!form.reason) {
      throw ApiError.badRequest('Enter the reason for the movement');
    }
  }
  return { company, department, receiver };
}
export type Destination = Awaited<ReturnType<typeof resolveDestination>>;

/** Authoritative source and destination snapshots captured at submission. */
export async function describeAssignment(
  subject: Employee,
  initiator: Employee,
  destination: Destination,
  transaction: Transaction,
) {
  const [company, department] = await Promise.all([
    Company.findByPk(subject.companyId, { transaction }),
    Department.findByPk(subject.departmentId!, { transaction }),
  ]);
  const current = {
    employeeId: subject.id,
    staffId: subject.staffId,
    employeeName: fullName(subject),
    status: subject.status,
    designationId: subject.jobRoleId,
    companyId: subject.companyId,
    companyName: company?.name ?? null,
    departmentId: subject.departmentId,
    departmentName: department?.name ?? null,
    supervisorId: subject.supervisorId ?? null,
    supervisorName: fullName(initiator),
  };
  const proposed = {
    companyId: destination.company!.id,
    companyName: destination.company!.name,
    departmentId: destination.department!.id,
    departmentName: destination.department!.name,
    supervisorId: destination.receiver!.id,
    supervisorName: fullName(destination.receiver!),
    crossSbu: destination.company!.id !== subject.companyId,
  };
  return { current, proposed };
}
