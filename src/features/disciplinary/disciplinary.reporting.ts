import { QueryTypes } from 'sequelize';
import { db } from '../../db';
import { calculateSla } from './disciplinary.sla';
import { DisciplinaryService, DisciplinaryUser } from './disciplinary.service';

const stage: Record<string, string> = {
  SUBMITTED: 'INITIAL_HR_REVIEW',
  UNDER_REVIEW: 'INITIAL_HR_REVIEW',
  UNDER_INVESTIGATION: 'INVESTIGATION_COMPLETION',
  DC_SCHEDULED: 'DC_HEARING_SCHEDULING',
  DC_HEARING_COMPLETED: 'REPORT_PREPARATION',
  REPORT_IN_DRAFT: 'REPORT_PREPARATION',
  PENDING_APPROVAL: 'HR_MANAGER_APPROVAL',
  RESUBMITTED: 'HR_MANAGER_APPROVAL',
  RETURNED_FOR_EDIT: 'RETURNED_REPORT_CORRECTION',
  PENDING_IMPLEMENTATION: 'SANCTION_IMPLEMENTATION',
};
const readable = (value: string) =>
  value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
interface Outcome {
  name: string;
  kind: string;
  finding: string;
  implementation: string;
}
interface CaseSummary {
  reference: string;
  employee: string;
  employeeId: string;
  submitted: string;
  closed: string | null;
  duration: number | null;
  department: string;
  branch: string;
  grade: string;
  category: string;
  severity: string;
  origin: string;
  status: string;
  declined: number;
  outcomes: Outcome[];
  findings: string[];
  stageStarted: Date;
}
export async function reportRows(user: DisciplinaryUser) {
  const scope = await DisciplinaryService.reportingScope(user);
  return db.transaction(async (transaction) => {
    const options = { replacements: scope, type: QueryTypes.SELECT as const, transaction, logging: false as const };
    const cases = await db.query<CaseSummary>(
      `SELECT c.case_reference AS reference, CONCAT_WS(' ',e.first_name,e.last_name) AS employee,
      e.staff_id AS employeeId, DATE_FORMAT(c.submitted_at,'%Y-%m-%d') AS submitted, DATE_FORMAT(c.closed_at,'%Y-%m-%d') AS closed,
      DATEDIFF(c.closed_at,c.submitted_at) AS duration,d.name AS department, COALESCE(c.branch_snapshot,'Unrecorded') AS branch,
      COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.employee_snapshot,'$.grade')),'Unrecorded') AS grade,
      COALESCE(c.misconduct_category,'Unrecorded') AS category,COALESCE(c.preliminary_severity,'Unrecorded') AS severity,
      COALESCE(c.initiating_department_snapshot,'Unrecorded') AS origin,c.status,
      (SELECT COUNT(*) FROM disciplinary_approval_actions a WHERE a.case_id=c.id AND a.action='DECLINED') AS declined,
      COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('kind',o.outcome_type,'name',o.decision_name,'finding',o.finding_outcome,'implementation',o.implementation_status)) FROM disciplinary_employee_outcomes o WHERE o.case_id=c.id AND o.company_id=c.company_id),JSON_ARRAY()) AS outcomes,
      COALESCE((SELECT JSON_ARRAYAGG(f.outcome) FROM disciplinary_investigation_findings f WHERE f.case_id=c.id AND f.report_id=(SELECT r.id FROM disciplinary_investigation_reports r WHERE r.case_id=c.id ORDER BY version DESC LIMIT 1)),JSON_ARRAY()) AS findings,
      COALESCE((SELECT MAX(t.event_at) FROM disciplinary_case_timeline_events t WHERE t.case_id=c.id AND t.event_type IN (CONCAT('CASE_',c.status),CONCAT('REPORT_',c.status),IF(c.status IN ('PENDING_APPROVAL','RESUBMITTED'),'REPORT_SUBMITTED_FOR_APPROVAL',''),IF(c.status='DC_SCHEDULED','DC_HEARING_SCHEDULED',''))),c.submitted_at) AS stageStarted
      FROM disciplinary_cases c JOIN employees e ON e.id=c.employee_id AND e.company_id=c.company_id JOIN departments d ON d.id=c.department_id AND d.company_id=c.company_id
      WHERE c.company_id=:companyId AND (c.assigned_hr_officer_user_id=:officer OR c.department_id=:managerDepartment) AND c.submitted_at IS NOT NULL ORDER BY c.submitted_at DESC,c.id DESC`,
      options,
    );
    const settings = await db.query<{ workflow_stage: string; target_days: number; day_basis: string }>(
      'SELECT workflow_stage,target_days,day_basis FROM disciplinary_sla_configuration WHERE company_id=:companyId AND is_active=1',
      options,
    );
    return cases.map(({ outcomes, findings, stageStarted, ...row }) => {
      const sanctions = outcomes.filter((o) => o.kind === 'SANCTION');
      const sla = settings.find((s) => s.workflow_stage === stage[row.status]);
      const decisions = outcomes.map((o) => o.name);
      return {
        ...row,
        employeeId: String(row.employeeId),
        finding: [...new Set(findings.length ? findings : outcomes.map((o) => o.finding))].join(', ') || 'Unrecorded',
        decisions,
        approved: decisions,
        sanctions: sanctions.length,
        established: sanctions.length > 0,
        exonerated: outcomes.length > 0 && outcomes.every((o) => o.kind === 'EXONERATED'),
        implementation: sanctions.map((o) => readable(o.implementation)),
        overdue: Boolean(sla && calculateSla(new Date(stageStarted), sla.target_days, sla.day_basis).status === 'OVERDUE'),
        manage: false,
      };
    });
  });
}
