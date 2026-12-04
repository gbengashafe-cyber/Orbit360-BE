import { QueryTypes } from 'sequelize';
import { db } from '../../db';
import { AuditLog } from '../../audit-log/audit-log.model';
import { NotificationService } from '../notifications/notification.service';
import { DisciplinaryUser } from './disciplinary.service';

/* eslint-disable sonarjs/no-nested-conditional */
export type SlaStatus = 'WITHIN_TARGET' | 'APPROACHING_DEADLINE' | 'OVERDUE' | 'COMPLETED';
const addDays = (date: Date, days: number, basis: string) => {
  const result = new Date(date);
  let remaining = days;
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    if (basis !== 'WORKING' || ![0, 6].includes(result.getDay())) remaining -= 1;
  }
  return result;
};
export const calculateSla = (
  startedAt: Date,
  targetDays: number,
  basis: string,
  completedAt?: Date | null,
  asOf = new Date(),
) => {
  const deadline = addDays(startedAt, targetDays, basis);
  const now = completedAt || asOf;
  const elapsed = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 86400000));
  const remaining = Math.ceil((deadline.getTime() - now.getTime()) / 86400000);
  const status: SlaStatus = completedAt
    ? 'COMPLETED'
    : now > deadline
      ? 'OVERDUE'
      : remaining <= 2
        ? 'APPROACHING_DEADLINE'
        : 'WITHIN_TARGET';
  return {
    deadline,
    daysElapsed: elapsed,
    daysRemaining: Math.max(0, remaining),
    overdueDuration: Math.max(0, -remaining),
    status,
  };
};

export class DisciplinarySlaService {
  static async getCaseSla(user: DisciplinaryUser, caseId: number) {
    const [rows] = await db.query<any>(
      "SELECT c.*, s.workflow_stage,s.target_days,s.day_basis FROM disciplinary_cases c LEFT JOIN disciplinary_sla_configuration s ON s.company_id=c.company_id AND s.workflow_stage=CASE WHEN c.status='SUBMITTED' THEN 'INITIAL_HR_REVIEW' WHEN c.status IN ('UNDER_INVESTIGATION','DC_SCHEDULED') THEN 'INVESTIGATION_COMPLETION' WHEN c.status IN ('REPORT_IN_DRAFT','RETURNED_FOR_EDIT') THEN 'REPORT_PREPARATION' WHEN c.status IN ('PENDING_APPROVAL','RESUBMITTED') THEN 'HR_MANAGER_APPROVAL' WHEN c.status='PENDING_IMPLEMENTATION' THEN 'SANCTION_IMPLEMENTATION' END WHERE c.id=:caseId AND c.company_id=(SELECT company_id FROM employees WHERE email=:email) LIMIT 1",
      { replacements: { caseId, email: user.email }, type: QueryTypes.SELECT },
    );
    if (!rows) return null;
    const start = rows.submitted_at || rows.created_at;
    const sla = rows.target_days ? calculateSla(new Date(start), rows.target_days, rows.day_basis) : null;
    return sla
      ? {
          caseReference: rows.case_reference,
          responsibleUserId: rows.assigned_hr_officer_user_id,
          workflowStage: rows.workflow_stage,
          targetDays: rows.target_days,
          dayBasis: rows.day_basis,
          ...sla,
        }
      : null;
  }

  static async recordDeniedAccess(user: DisciplinaryUser, caseId: number, reason: string) {
    await AuditLog.create({
      entity: 'DisciplinaryCase',
      entityId: String(caseId),
      userId: user.id,
      action: 'UPDATE',
      description: JSON.stringify({
        eventReference: `DENIED-${Date.now()}`,
        action: 'DENIED_SENSITIVE_ACCESS',
        userId: user.id,
        reason: reason.slice(0, 200),
      }),
    });
  }

  static async checkOverdueCases() {
    const rows = await db.query<any>(
      "SELECT c.id,c.company_id,c.case_reference,c.assigned_hr_officer_user_id,c.submitted_at,c.created_at,s.target_days,s.day_basis FROM disciplinary_cases c JOIN disciplinary_sla_configuration s ON s.company_id=c.company_id AND s.workflow_stage='INITIAL_HR_REVIEW' AND s.is_active=1 WHERE c.status='SUBMITTED'",
      { type: QueryTypes.SELECT },
    );
    for (const row of rows) {
      const sla = calculateSla(new Date(row.submitted_at || row.created_at), row.target_days, row.day_basis);
      if (sla.status === 'OVERDUE' && row.assigned_hr_officer_user_id)
        await NotificationService.notify(
          'DISCIPLINARY_CASE_OVERDUE' as any,
          {
            companyId: row.company_id,
            recordId: row.id,
            caseReference: row.case_reference,
            assignedUserId: row.assigned_hr_officer_user_id,
            occurredAt: new Date(),
          } as any,
        );
    }
  }
}
