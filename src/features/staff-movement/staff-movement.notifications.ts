import { Transaction } from 'sequelize';
import { logger } from '../../utils/logger';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { EventContext, MovementEvent, resolveRecipients, userForEmployee } from './staff-movement.events';

export type NotifiableMovementEvent = Exclude<MovementEvent, 'DISCARDED' | 'LEGACY_WITHDRAWN' | 'EDITED'>;
export const isNotifiableMovementEvent = (event: MovementEvent): event is NotifiableMovementEvent =>
  !['DISCARDED', 'LEGACY_WITHDRAWN', 'EDITED'].includes(event);

export interface MovementNotificationInput {
  recordId: number;
  occurrence: number;
  context: EventContext;
  effectiveDate?: string | null;
  payrollPeriod?: string | null;
  previousDepartmentId?: number | null;
  newDepartmentId?: number | null;
}

/**
 * Resolves the approved Revision 5 audience inside the business transaction, then registers best-effort delivery.
 * Resolution failures are notification failures: they are logged and never roll back the committed movement.
 */
export async function scheduleMovementNotifications(
  transaction: Transaction,
  events: NotifiableMovementEvent[],
  input: MovementNotificationInput,
) {
  try {
    const subject = await Employee.findByPk(input.context.subjectEmployeeId, {
      attributes: ['id', 'firstName', 'lastName'],
      transaction,
    });
    const [previousCompany, newCompany, previousDepartment, newDepartment, employeeUserId] = await Promise.all([
      Company.findByPk(input.context.companies[0], { attributes: ['name'], transaction }),
      Company.findByPk(input.context.companies[input.context.companies.length - 1], { attributes: ['name'], transaction }),
      input.previousDepartmentId ? Department.findByPk(input.previousDepartmentId, { attributes: ['name'], transaction }) : null,
      input.newDepartmentId ? Department.findByPk(input.newDepartmentId, { attributes: ['name'], transaction }) : null,
      userForEmployee(input.context.subjectEmployeeId, transaction),
    ]);

    for (const eventType of events) {
      const recipients = await resolveRecipients(eventType, input.context, transaction);
      for (const userId of recipients) {
        NotificationService.notifyAfterCommit(transaction, eventType, {
          recordId: input.recordId,
          occurrence: input.occurrence,
          userId,
          employeeId: input.context.subjectEmployeeId,
          employeeName: subject ? `${subject.firstName} ${subject.lastName}`.trim() : undefined,
          previousCompanyName: previousCompany?.name,
          newCompanyName: newCompany?.name,
          previousDepartmentName: previousDepartment?.name,
          newDepartmentName: newDepartment?.name,
          effectiveDate: input.effectiveDate ?? undefined,
          payrollPeriod: input.payrollPeriod ?? undefined,
          employeeRecipient: eventType === 'COMPLETED' && userId === employeeUserId,
        });
      }
    }
  } catch (error) {
    logger.error(
      `[staff-movement] notification scheduling failed for request ${input.recordId} (${(error as Error)?.name ?? 'Error'})`,
    );
  }
}
