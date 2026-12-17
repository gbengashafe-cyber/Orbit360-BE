import { Model, Op, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { Employee } from '../employee/employee.model';
import { recordAssignmentChange } from '../employee/employee-assignment';
import { Leave } from '../leave/leave.model';
import { TrainingRequest } from '../training/training-request.model';
import { User } from '../users/user.model';
import { assertPayrollSafeTransfer, lockPayrollCompanies } from '../payroll/payroll-transfer.guard';
import { businessDate, resolveDestination, SupervisorForm } from './staff-movement.intake';
import { MovementAssignmentSnapshot, MovementAudit, MovementResumption } from './staff-movement.models';
import { assertNoPendingAmendment } from './staff-movement.scope';
import type { MovementEvent } from './staff-movement.events';

export interface CompletionCase {
  id: number;
  tx: Transaction;
  subject: number;
  rev: number;
  cycle: number;
  reference: string | null;
  expectedDate: string;
  form: SupervisorForm;
  detail: Model;
  decisions: Model[];
  actor: { userId: number; employeeId: number };
}
interface Snapshot {
  current: { companyId: number; departmentId: number; supervisorId: number | null };
  proposed: { companyId: number; departmentId: number; supervisorId: number; crossSbu: boolean };
}

const lagosDate = (value: unknown) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(value as string),
  );
const inCycle = (c: CompletionCase, stage: string, decision: string) =>
  c.decisions.filter(
    (d) => d.get('stageCode') === stage && d.get('decision') === decision && Number(d.get('approvalCycle')) === c.cycle,
  );

interface Readiness {
  confirmed?: boolean;
  payrollPeriod?: string;
  originCompanyId?: number;
  destinationCompanyId?: number;
}

/** Current-cycle HR Manager payroll readiness for a cross-SBU request (D24), or null. */
export function payrollReadiness(c: CompletionCase) {
  const [authorized] = inCycle(c, 'HR_MANAGER', 'AUTHORIZE').slice(-1);
  const readiness = (authorized?.get('evidence') as { payrollReadiness?: Readiness } | undefined)?.payrollReadiness;
  return readiness ? { ...readiness, decisionId: Number(authorized!.get('id')) } : null;
}

/**
 * Revision 3 completion (D5, D6, D11, D17–D19, D21–D26). Runs inside the caller's transaction after the request row is
 * locked; the caller then persists the COMPLETED transition. Throws without writing when any readiness check fails.
 */
export async function completeMovement(
  c: CompletionCase,
  input: { actualResumptionDate: string; lateReason?: string },
): Promise<{ events: MovementEvent[]; payrollPeriod: string | null }> {
  const { tx } = c;
  const actual = input.actualResumptionDate;
  const [snapshotRow] = await MovementAssignmentSnapshot.findAll({
    where: { requestId: c.id, kind: { [Op.like]: 'V%' } },
    order: [['id', 'DESC']],
    limit: 1,
    transaction: tx,
  });
  const snapshot = snapshotRow?.get('assignment') as Snapshot | undefined;
  if (!snapshot) {
    throw ApiError.conflict('The approved assignment snapshot is missing');
  }

  // Lock order: request (caller) → SBU rows (cross-SBU, shared with payroll generation) → employee → user → payroll reads.
  if (snapshot.proposed.companyId !== snapshot.current.companyId) {
    await lockPayrollCompanies([snapshot.current.companyId, snapshot.proposed.companyId], tx);
  }
  const subject = await Employee.findByPk(c.subject, { transaction: tx, lock: tx.LOCK.UPDATE });
  if (!subject || !['ACTIVE', 'ON_LEAVE'].includes(subject.status)) {
    throw ApiError.conflict('The employee is no longer eligible for movement');
  }
  const live = { companyId: subject.companyId, departmentId: subject.departmentId, supervisorId: subject.supervisorId ?? null };
  if (
    live.companyId !== snapshot.current.companyId ||
    live.departmentId !== snapshot.current.departmentId ||
    live.supervisorId !== (snapshot.current.supervisorId ?? null)
  ) {
    throw ApiError.conflict(
      "The employee's SBU, department or supervisor changed after approval. Cancel this movement and start a new one.",
    );
  }

  const destination = await resolveDestination(subject, Number(c.detail.get('currentSupervisorId')), c.form, tx, false);
  if (
    destination.company?.id !== snapshot.proposed.companyId ||
    destination.department?.id !== snapshot.proposed.departmentId ||
    destination.receiver?.id !== snapshot.proposed.supervisorId ||
    destination.receiver?.id !== c.actor.employeeId
  ) {
    throw ApiError.conflict('The approved destination no longer matches the request');
  }

  await assertNoPendingAmendment(subject.id, tx); // D19
  const reports = await Employee.count({
    where: { supervisorId: subject.id, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] } },
    transaction: tx,
  });
  if (reports) {
    throw ApiError.conflict(
      `This employee supervises ${reports} active employee(s). Reassign their direct reports through Employee Management before completing the movement.`,
    );
  } // D18

  // D5, D6: dates.
  const today = businessDate();
  const [accepted] = inCycle(c, 'RECEIVING_SUPERVISOR', 'ACCEPT').slice(-1);
  if (!accepted) {
    throw ApiError.conflict('Receiving supervisor acceptance is missing');
  }
  if (actual > today) {
    throw ApiError.badRequest('The actual resumption date cannot be in the future');
  }
  if (actual < lagosDate(accepted.get('createdAt'))) {
    throw ApiError.badRequest('The actual resumption date cannot be before the acceptance date');
  }
  let dateAuthorizationId: number | null = null;
  if (actual < c.expectedDate) {
    const [authorized] = inCycle(c, 'RESUMPTION_DATE', 'AUTHORIZE_RESUMPTION_DATE').slice(-1);
    const revised = (authorized?.get('evidence') as { revisedDate?: string } | undefined)?.revisedDate;
    if (revised !== actual) {
      throw ApiError.conflict(
        `Early resumption on ${actual} needs HR authorization of that revised date before it can be confirmed.`,
      );
    }
    dateAuthorizationId = Number(authorized!.get('id'));
  }
  if (actual > c.expectedDate && !input.lateReason) {
    throw ApiError.badRequest('Enter the reason for the late resumption');
  }

  // D22–D26: payroll-safe SBU change.
  const crossSbu = snapshot.proposed.companyId !== snapshot.current.companyId;
  let payrollPeriod: string | null = null;
  if (crossSbu) {
    const readiness = payrollReadiness(c);
    if (
      !readiness?.confirmed ||
      readiness.originCompanyId !== snapshot.current.companyId ||
      readiness.destinationCompanyId !== snapshot.proposed.companyId
    ) {
      throw ApiError.conflict('Destination payroll readiness has not been confirmed by the HR Manager for this approval');
    }
    payrollPeriod = String(readiness.payrollPeriod);
    await assertPayrollSafeTransfer(
      { employeeId: subject.id, fromCompanyId: live.companyId, toCompanyId: snapshot.proposed.companyId, period: payrollPeriod },
      tx,
    );
  }

  // Writes (D11). Only organizational fields change; identity, designation, salary, loans and leave are untouched.
  const users = await User.findAll({ where: { employeeId: subject.id }, transaction: tx, lock: tx.LOCK.UPDATE, limit: 2 });
  if (users.length > 1) {
    throw ApiError.conflict('The employee has more than one user account; resolve this before completion');
  }
  const next = {
    companyId: snapshot.proposed.companyId,
    departmentId: snapshot.proposed.departmentId,
    supervisorId: snapshot.proposed.supervisorId,
  };
  await subject.update(next, { transaction: tx });
  await recordAssignmentChange(
    {
      employeeId: subject.id,
      previous: live,
      next,
      effectiveDate: actual,
      payrollStartPeriod: payrollPeriod,
      source: 'STAFF_MOVEMENT',
      sourceId: c.id,
      sourceReference: c.reference,
      appliedByUserId: c.actor.userId,
    },
    tx,
  );
  await MovementResumption.create(
    {
      requestId: c.id,
      expectedDate: c.expectedDate,
      actualDate: actual,
      confirmedByUserId: c.actor.userId,
      confirmedByEmployeeId: c.actor.employeeId,
      confirmedAt: new Date(),
      lateReason: actual > c.expectedDate ? input.lateReason : null,
      dateAuthorizationId,
      payrollPeriod,
    },
    { transaction: tx },
  );
  await MovementAssignmentSnapshot.create(
    { requestId: c.id, kind: 'COMPLETED', assignment: { previous: live, next, actualResumptionDate: actual, payrollPeriod } },
    { transaction: tx },
  );
  await MovementAudit.create(
    {
      actorUserId: c.actor.userId,
      resource: 'employees',
      recordId: subject.id,
      action: 'STAFF_MOVEMENT_REASSIGNED',
      changes: { requestId: c.id, previous: live, next, userAccountSynced: !!users[0], payrollPeriod },
    },
    { transaction: tx },
  );

  // D17: pending supervisor approvals follow the live reporting line; detect them for the Revision 5 notice.
  const pending =
    (await Leave.count({ where: { employeeId: subject.id, status: 'PENDING_APPROVAL' }, transaction: tx })) +
    (await TrainingRequest.count({
      where: { employeeId: subject.id, status: 'PENDING_SUPERVISOR_APPROVAL' },
      transaction: tx,
    }));
  const events: MovementEvent[] = ['COMPLETED'];
  if (crossSbu) {
    events.push('PAYROLL_ELIGIBILITY_REASSIGNED');
  }
  if (pending) {
    events.push('SUPERVISOR_APPROVALS_REASSIGNED');
  }
  return { events, payrollPeriod };
}
