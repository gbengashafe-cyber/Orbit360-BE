import { Transaction } from 'sequelize';
import { logger } from '../../utils/logger';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { NotificationService } from '../notifications/notification.service';
import { scopedHrUsers } from '../staff-movement/staff-movement.events';

export async function scheduleEmployeeSbuReassignmentNotification(
  transaction: Transaction,
  input: {
    requestId: number;
    employeeName: string;
    previousCompanyId: number;
    newCompanyId: number;
    previousDepartmentId: number | null;
    newDepartmentId: number | null;
    effectiveDate: string;
    payrollPeriod: string;
  },
) {
  try {
    const [officers, managers, previousCompany, newCompany, previousDepartment, newDepartment] = await Promise.all([
      scopedHrUsers('HR_OFFICER', [input.previousCompanyId, input.newCompanyId], transaction),
      scopedHrUsers('HR_MANAGER', [input.previousCompanyId, input.newCompanyId], transaction),
      Company.findByPk(input.previousCompanyId, { attributes: ['name'], transaction }),
      Company.findByPk(input.newCompanyId, { attributes: ['name'], transaction }),
      input.previousDepartmentId ? Department.findByPk(input.previousDepartmentId, { attributes: ['name'], transaction }) : null,
      input.newDepartmentId ? Department.findByPk(input.newDepartmentId, { attributes: ['name'], transaction }) : null,
    ]);
    if (!previousCompany || !newCompany) {
      return;
    }
    for (const userId of [...new Set([...officers, ...managers])]) {
      NotificationService.notifyAfterCommit(transaction, 'EMPLOYEE_SBU_REASSIGNED', {
        recordId: input.requestId,
        userId,
        employeeName: input.employeeName,
        previousCompanyName: previousCompany.name,
        newCompanyName: newCompany.name,
        previousDepartmentName: previousDepartment?.name,
        newDepartmentName: newDepartment?.name,
        effectiveDate: input.effectiveDate,
        payrollPeriod: input.payrollPeriod,
      });
    }
  } catch (error) {
    logger.error(
      `[employee-management] SBU notification scheduling failed for request ${input.requestId} (${(error as Error)?.name ?? 'Error'})`,
    );
  }
}
