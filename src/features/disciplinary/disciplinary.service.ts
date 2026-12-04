/* eslint-disable sonarjs/no-nested-conditional */
// Raw SQL is intentionally used here because this increment is the schema/API foundation;
// generated model associations will be introduced with the feature's repository layer.
/* eslint-disable @typescript-eslint/ban-ts-comment, sonarjs/sql-queries */
// @ts-nocheck
import { z } from 'zod';
import crypto from 'node:crypto';
import { QueryTypes, Transaction } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { NotificationService } from '../notifications/notification.service';
import { AuditLog } from '../../audit-log/audit-log.model';

export type DisciplinaryUser = { id: number; email: string; role?: string; permissions?: string[]; departmentId?: number };
export const CASE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'UNDER_INVESTIGATION',
  'DC_SCHEDULED',
  'DC_HEARING_COMPLETED',
  'REPORT_IN_DRAFT',
  'PENDING_APPROVAL',
  'RETURNED_FOR_EDIT',
  'RESUBMITTED',
  'DECLINED',
  'APPROVED',
  'PENDING_IMPLEMENTATION',
  'CLOSED',
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const VALID_CASE_TRANSITIONS: Record<string, string[]> = {
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['UNDER_INVESTIGATION'],
  UNDER_INVESTIGATION: ['DC_SCHEDULED', 'REPORT_IN_DRAFT'],
  DC_SCHEDULED: ['DC_HEARING_COMPLETED'],
  DC_HEARING_COMPLETED: ['REPORT_IN_DRAFT'],
  REPORT_IN_DRAFT: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['APPROVED', 'DECLINED', 'RETURNED_FOR_EDIT'],
  RETURNED_FOR_EDIT: ['RESUBMITTED'],
  RESUBMITTED: ['APPROVED', 'DECLINED', 'RETURNED_FOR_EDIT'],
  APPROVED: ['PENDING_IMPLEMENTATION', 'CLOSED'],
  PENDING_IMPLEMENTATION: ['CLOSED'],
};
export const isValidCaseTransition = (from: string, to: string) => (VALID_CASE_TRANSITIONS[from] ?? []).includes(to);

const permission = (user: DisciplinaryUser, name: string) => (user.permissions ?? []).some((p) => p.toUpperCase() === name);
const requirePermission = (user: DisciplinaryUser, name: string) => {
  if (!permission(user, name)) throw ApiError.forbidden('You are not authorized to perform this disciplinary action');
};
const badTransition = (from: string, to: string) =>
  ApiError.conflict(`Invalid disciplinary workflow transition from ${from} to ${to}`);
const json = (value: unknown) => JSON.stringify(value ?? {});
const audit = async (
  transaction: Transaction | undefined,
  user: DisciplinaryUser,
  caseId: number,
  action: string,
  fields: Record<string, unknown> = {},
) =>
  AuditLog.create(
    {
      entity: 'DisciplinaryCase',
      entityId: String(caseId),
      userId: user.id,
      action: action === 'CREATE' ? 'CREATE' : 'UPDATE',
      description: json({ eventReference: `${caseId}-${Date.now()}`, action, userId: user.id, ...fields }),
    },
    { transaction },
  );

export async function actorCompany(user: DisciplinaryUser, transaction?: Transaction) {
  const rows = (await db.query<{ id: number; company_id: number }>(
    'SELECT id, company_id FROM employees WHERE email = :email LIMIT 1',
    { replacements: { email: user.email }, type: QueryTypes.SELECT, transaction },
  )) as any[];
  const row: any = rows[0];
  if (!row) throw ApiError.badRequest('Authenticated user is not linked to an employee record');
  return row;
}

export async function getCase(id: number, user: DisciplinaryUser, transaction?: Transaction, lock = false) {
  const actor = await actorCompany(user, transaction);
  const rows = (await db.query<any>(
    `SELECT * FROM disciplinary_cases WHERE id = :id AND company_id = :companyId LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    { replacements: { id, companyId: actor.company_id }, type: QueryTypes.SELECT, transaction },
  )) as any[];
  const row: any = rows[0];
  if (!row) throw ApiError.notFound('Disciplinary case not found');
  return { actor, row };
}

const confidentialAccess = (user: DisciplinaryUser, row: any) =>
  (user.permissions?.includes('MANAGE_DISCIPLINARY') && row.assigned_hr_officer_user_id === user.id) ||
  (user.permissions?.includes('APPROVE_DISCIPLINARY') && row.department_id === user.departmentId && row.status !== 'DRAFT');
const canSee = (user: DisciplinaryUser, row: any) =>
  confidentialAccess(user, row) ||
  row.initiated_by_user_id === user.id ||
  (user.permissions?.includes('MANAGE_DISCIPLINARY') && !row.assigned_hr_officer_user_id && row.status === 'SUBMITTED');
function isReferral(decisions: any[]) {
  const referrals = decisions.filter((d: any) =>
    /^further[\s_]+investigation$/i.test(String(d.decisionName || d.decision || '').trim()),
  );
  if (referrals.length) {
    if (referrals.length !== decisions.length)
      throw ApiError.validationError('Separate final decisions from further investigation.');
    return true;
  }
  return false;
}
function classifyFindings(findings: any[]) {
  const outcome = (f: any) =>
    String(f.findingOutcome || f.outcome || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '_');
  return {
    established: findings.filter((f) => ['SUBSTANTIATED', 'PARTIALLY_SUBSTANTIATED'].includes(outcome(f))),
    exonerated: findings.length > 0 && findings.every((f) => outcome(f) === 'NOT_SUBSTANTIATED'),
  };
}
const implementationInput = z.strictObject({
  status: z.enum(['IN_PROGRESS', 'IMPLEMENTED', 'CANCELLED_THROUGH_AUTHORISED_PROCESS', 'NOT_APPLICABLE']),
  target: z.iso.date(),
  actual: z.iso.date().optional(),
  comment: z.string().trim().max(8192).optional(),
  authority: z.string().trim().max(150).optional(),
  recordVersion: z.number().int().positive(),
});
export class DisciplinaryService {
  static async implement(user: DisciplinaryUser, id: number, outcomeId: number, input: any) {
    if (!user.permissions?.includes('MANAGE_DISCIPLINARY')) throw ApiError.forbidden('HR case management permission required.');
    const data = implementationInput.safeParse(input);
    if (!data.success) throw ApiError.validationError('Enter a valid implementation status, target date and record version.');
    const { status, comment, actual, target, authority, recordVersion } = data.data;
    if (status === 'IMPLEMENTED' && (!actual || !comment))
      throw ApiError.validationError('Provide the actual date and completion comments.');
    if (actual && actual > new Date().toISOString().slice(0, 10))
      throw ApiError.validationError('Actual implementation cannot be in the future.');
    if (['NOT_APPLICABLE', 'CANCELLED_THROUGH_AUTHORISED_PROCESS'].includes(status) && !authority)
      throw ApiError.validationError('Provide the formal resolution reference.');
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (row.assigned_hr_officer_user_id !== user.id) throw ApiError.notFound('Disciplinary case not found');
      if (row.status !== 'PENDING_IMPLEMENTATION') throw ApiError.conflict('This case has no pending implementation.');
      const [outcome] = await db.query<any>(
        "SELECT implementation_status,decision_id,record_version FROM disciplinary_employee_outcomes WHERE id=:outcomeId AND case_id=:id AND company_id=:company AND outcome_type='SANCTION' FOR UPDATE",
        { replacements: { outcomeId, id, company: row.company_id }, type: QueryTypes.SELECT, transaction },
      );
      if (!outcome) throw ApiError.notFound('Approved sanction not found');
      if (
        outcome.record_version !== recordVersion ||
        !outcome.decision_id ||
        !['NOT_STARTED', 'IN_PROGRESS', 'OVERDUE'].includes(outcome.implementation_status)
      )
        throw ApiError.conflict('Invalid implementation transition.');
      await db.query(
        'UPDATE disciplinary_employee_outcomes SET implementation_status=:status, updated_by=:actor, updated_at=NOW(), record_version=record_version+1 WHERE id=:outcomeId',
        { replacements: { status: input.status, actor: user.id, outcomeId }, transaction },
      );
      await db.query(
        'INSERT INTO disciplinary_sanction_implementation_records (case_id,decision_id,responsible_user_id,target_date,actual_date,status,comments,resolution_reference,created_by) VALUES (:id,:decisionId,:uid,:target,:actual,:status,:comment,:authority,:uid)',
        {
          replacements: {
            id,
            decisionId: outcome.decision_id,
            uid: user.id,
            target,
            actual: actual ?? null,
            status,
            comment: comment ?? null,
            authority: authority ?? null,
          },
          transaction,
          logging: false,
        },
      );
      await audit(transaction, user, id, 'SANCTION_IMPLEMENTATION', {
        outcomeId,
        previousStatus: outcome.implementation_status,
        newStatus: input.status,
      });
      if (comment)
        await db.query(
          'INSERT INTO disciplinary_internal_hr_notes (case_id,author_user_id,note,created_by) VALUES (:id,:actor,:note,:actor)',
          { replacements: { id, actor: user.id, note: comment }, transaction, logging: false },
        );
      await this.timeline(id, user.id, 'SANCTION_IMPLEMENTATION', transaction, { outcomeId, status: input.status });
      return { outcomeId, implementationStatus: input.status };
    });
  }
  static async history(user: DisciplinaryUser, employeeId: number) {
    const scope = await this.reportingScope(user);
    return db.query(
      `SELECT o.id, o.case_id, o.case_reference, o.employee_id, o.outcome_type, o.decision_name, o.decision_description,
        o.custom_others_description, o.effective_date, o.approval_date, o.implementation_status, o.approved_report_reference
       FROM disciplinary_employee_outcomes o JOIN disciplinary_cases c ON c.id=o.case_id AND c.company_id=o.company_id
       JOIN disciplinary_dc_report_versions v ON v.id=o.report_version_id AND v.case_id=c.id AND v.report_status='APPROVED'
       WHERE c.company_id=:companyId AND o.employee_id=:employeeId AND c.employee_id=o.employee_id
       AND (c.assigned_hr_officer_user_id=:officer OR c.department_id=:managerDepartment)
       ORDER BY o.approval_date DESC, o.id DESC`,
      { replacements: { ...scope, employeeId }, type: QueryTypes.SELECT, logging: false },
    );
  }

  static async reportingScope(user: DisciplinaryUser) {
    const permissions = user.permissions ?? [];
    const officer = permissions.includes('MANAGE_DISCIPLINARY') ? user.id : null;
    const managerDepartment = permissions.includes('APPROVE_DISCIPLINARY') ? (user.departmentId ?? null) : null;
    if (!officer && !managerDepartment) throw ApiError.forbidden('Disciplinary reporting permission required.');
    return { companyId: (await actorCompany(user)).company_id, officer, managerDepartment };
  }
  static async createApprovedOutcomes(transaction: Transaction, row: any, version: any, user: DisciplinaryUser) {
    const snapshot = typeof version.snapshot_json === 'string' ? JSON.parse(version.snapshot_json) : version.snapshot_json || {};
    const decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions : [];
    const findings = Array.isArray(snapshot.findings) ? snapshot.findings : [];
    if (isReferral(decisions)) return 'UNDER_INVESTIGATION';
    const { established, exonerated } = classifyFindings(findings);
    const approvedReference = `${row.case_reference}-V${version.version}`;
    const insertOutcome = async (decisionName: string | null, decision: any, outcomeType: string, findingOutcome: string) => {
      await db.query(
        `INSERT INTO disciplinary_employee_outcomes (company_id,case_id,report_version_id,decision_id,employee_id,case_reference,misconduct_category,finding_outcome,decision_name,decision_description,custom_others_description,additional_information,outcome_type,approval_date,approved_by_user_id,effective_date,implementation_status,approved_report_reference,created_by,updated_by,created_at,updated_at,record_version)
        VALUES (:companyId,:caseId,:versionId,:decisionId,:employeeId,:caseReference,:category,:findingOutcome,:decisionName,:description,:customDescription,:additionalInformation,:outcomeType,NOW(),:approvedBy,:effectiveDate,:implementationStatus,:approvedReference,:approvedBy,:approvedBy,NOW(),NOW(),1)
        ON DUPLICATE KEY UPDATE id=id`,
        {
          replacements: {
            companyId: row.company_id,
            caseId: row.id,
            versionId: version.id,
            decisionId: decision?.id ?? null,
            employeeId: row.employee_id,
            caseReference: row.case_reference,
            category: row.misconduct_category ?? null,
            findingOutcome,
            decisionName,
            description: decision?.description ?? null,
            customDescription: decision?.customDescription ?? null,
            additionalInformation: decision?.additionalInformation ?? null,
            outcomeType,
            approvedBy: user.id,
            effectiveDate: decision?.effectiveDate ?? null,
            implementationStatus: decision?.requiresImplementation ? 'NOT_STARTED' : 'NOT_APPLICABLE',
            approvedReference,
          },
          transaction,
        },
      );
    };
    const finalDecisions = decisions.filter((decision: any) => {
      const name = String(decision.decisionName || decision.decision || '').trim();
      if (!name) throw ApiError.validationError('A decision name is required.');
      if (/^exonerat(?:ed|ion)$/i.test(name)) {
        if (!exonerated) throw ApiError.validationError('Exoneration requires unsubstantiated findings.');
        return false;
      }
      return true;
    });
    let created = 0;
    for (const decision of finalDecisions) {
      const name = String(decision.decisionName || decision.decision || '').trim();
      const finding = established.find((item: any) => decision.allegationId && item.allegationId === decision.allegationId);
      if (!finding) throw ApiError.validationError('Each sanction requires an established finding for the same allegation.');
      await insertOutcome(name, decision, 'SANCTION', finding.findingOutcome || finding.outcome);
      created += 1;
    }
    if (created === 0 && exonerated) {
      await insertOutcome('EXONERATED', null, 'EXONERATED', 'NOT_SUBSTANTIATED');
      created = 1;
    }
    if (!created) throw ApiError.validationError('A final report needs an approved outcome.');
    return decisions.some((d: any) => d.requiresImplementation === true) ? 'PENDING_IMPLEMENTATION' : 'APPROVED';
  }
  static async createCase(user: DisciplinaryUser, input: any, submit = false) {
    requirePermission(user, 'INITIATE_DISCIPLINARY');
    const created = await db.transaction(async (transaction) => {
      const actor = await actorCompany(user, transaction);
      const [employee] = await db.query<any>(
        'SELECT id, company_id, department_id, staff_id, first_name, last_name, email, job_role_id FROM employees WHERE id = :employeeId AND company_id = :companyId LIMIT 1',
        { replacements: { employeeId: input.employeeId, companyId: actor.company_id }, type: QueryTypes.SELECT, transaction },
      );
      if (!employee) throw ApiError.validationError('Selected employee is not in your organisation');
      const year = new Date().getFullYear();
      const sequenceParams = { companyId: actor.company_id, year, uid: user.id };
      await db.query(
        `INSERT INTO disciplinary_case_reference_sequences (company_id,reference_year,next_number,created_by)
         VALUES (:companyId,:year,2,:uid) ON DUPLICATE KEY UPDATE next_number=next_number+1,updated_by=:uid,updated_at=NOW(),record_version=record_version+1`,
        { replacements: sequenceParams, transaction },
      );
      const [sequence] = await db.query(
        'SELECT next_number-1 AS allocated FROM disciplinary_case_reference_sequences WHERE company_id=:companyId AND reference_year=:year FOR UPDATE',
        { replacements: sequenceParams, type: QueryTypes.SELECT, transaction },
      );
      const next = sequence.allocated;
      const reference = `DISC-${year}-${String(next).padStart(6, '0')}`;
      const status: CaseStatus = submit ? 'SUBMITTED' : 'DRAFT';
      const [result] = (await db.query<any>(
        'INSERT INTO disciplinary_cases (company_id, department_id, employee_id, initiated_by_user_id, case_reference, reference_year, status, branch_snapshot, initiating_department_snapshot, employee_snapshot, incident_date, incident_time, incident_location, incident_title, incident_description, misconduct_category, misconduct_subcategory, preliminary_severity, discovered_date, submitted_at, created_by, updated_by, created_at, updated_at, record_version) VALUES (:companyId,:departmentId,:employeeId,:userId,:reference,:year,:status,:branch,:departmentSnapshot,:employeeSnapshot,:incidentDate,:incidentTime,:incidentLocation,:incidentTitle,:incidentDescription,:category,:subcategory,:severity,:discoveredDate,:submittedAt,:userId,:userId,NOW(),NOW(),1)',
        {
          replacements: {
            companyId: actor.company_id,
            departmentId: employee.department_id,
            employeeId: employee.id,
            userId: user.id,
            reference,
            year,
            status,
            branch: input.branch ?? null,
            departmentSnapshot: input.initiatingDepartment ?? null,
            employeeSnapshot: json(employee),
            incidentDate: input.incidentDate ?? null,
            incidentTime: input.incidentTime ?? null,
            incidentLocation: input.incidentLocation ?? null,
            incidentTitle: input.incidentTitle ?? null,
            incidentDescription: input.incidentDescription ?? null,
            category: input.misconductCategory ?? null,
            subcategory: input.misconductSubcategory ?? null,
            severity: input.severity ?? null,
            discoveredDate: input.discoveredDate ?? null,
            submittedAt: submit ? new Date() : null,
          },
          type: QueryTypes.INSERT,
          transaction,
        },
      )) as any;
      const id = result;
      await this.timeline(id, user.id, submit ? 'CASE_SUBMITTED' : 'CASE_CREATED', transaction);
      await audit(transaction, user, id, submit ? 'CASE_SUBMITTED' : 'CASE_CREATED', { newStatus: status, recordVersion: 1 });
      if (submit)
        NotificationService.notifyAfterCommit(
          transaction,
          'DISCIPLINARY_CASE_SUBMITTED' as any,
          {
            companyId: actor.company_id,
            recordId: id,
            caseReference: reference,
            assignedUserId: null,
            actorUserId: user.id,
            occurredAt: new Date(),
          } as any,
        );
      return (await getCase(id, user, transaction)).row;
    });
    return created;
  }

  static async updateDraft(user: DisciplinaryUser, id: number, input: any) {
    requirePermission(user, 'INITIATE_DISCIPLINARY');
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (row.initiated_by_user_id !== user.id || row.status !== 'DRAFT')
        throw ApiError.conflict('Only your draft cases can be edited');
      const allowed: Record<string, string> = {
        incidentDate: 'incident_date',
        incidentTime: 'incident_time',
        incidentLocation: 'incident_location',
        incidentTitle: 'incident_title',
        incidentDescription: 'incident_description',
        misconductCategory: 'misconduct_category',
        misconductSubcategory: 'misconduct_subcategory',
        severity: 'preliminary_severity',
        discoveredDate: 'discovered_date',
      };
      const fields = Object.entries(allowed).filter(([key]) => input[key] !== undefined);
      if (!fields.length) return row;
      const set = fields.map(([, column]) => `\`${column}\` = :${column}`).join(', ');
      const replacements = Object.fromEntries(fields.map(([key, column]) => [column, input[key]]));
      await db.query(
        `UPDATE disciplinary_cases SET ${set}, updated_by = :userId, updated_at = NOW(), record_version = record_version + 1 WHERE id = :id AND status = 'DRAFT'`,
        { replacements: { ...replacements, userId: user.id, id }, transaction, logging: false },
      );
      await audit(transaction, user, id, 'DRAFT_UPDATED', { previousStatus: 'DRAFT', newStatus: 'DRAFT' });
      return (await getCase(id, user, transaction)).row;
    });
  }

  static async submitCase(user: DisciplinaryUser, id: number) {
    requirePermission(user, 'INITIATE_DISCIPLINARY');
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (row.initiated_by_user_id !== user.id || row.status !== 'DRAFT') throw badTransition(row.status, 'SUBMITTED');
      for (const field of [
        'employee_id',
        'incident_date',
        'incident_location',
        'incident_title',
        'incident_description',
        'misconduct_category',
        'misconduct_subcategory',
        'preliminary_severity',
      ])
        if (!String(row[field] ?? '').trim()) throw ApiError.validationError(`Missing mandatory field: ${field}`);
      await db.query(
        "UPDATE disciplinary_cases SET status='SUBMITTED', submitted_at=NOW(), updated_by=:userId, updated_at=NOW(), record_version=record_version+1 WHERE id=:id AND status='DRAFT'",
        { replacements: { id, userId: user.id }, transaction },
      );
      await db.query(
        "INSERT INTO disciplinary_case_allegations (case_id,allegation_reference,description,created_by) SELECT :id,'ALG-1',:description,:uid FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM disciplinary_case_allegations WHERE case_id=:id)",
        { replacements: { id, description: row.incident_description, uid: user.id }, transaction, logging: false },
      );
      await this.timeline(id, user.id, 'CASE_SUBMITTED', transaction);
      await audit(transaction, user, id, 'CASE_SUBMITTED', {
        previousStatus: row.status,
        newStatus: 'SUBMITTED',
        recordVersion: row.record_version + 1,
      });
      NotificationService.notifyAfterCommit(
        transaction,
        'DISCIPLINARY_CASE_SUBMITTED' as any,
        {
          recordId: id,
          companyId: row.company_id,
          departmentId: row.department_id,
          caseReference: row.case_reference,
          assignedUserId: row.assigned_hr_officer_user_id,
          actorUserId: user.id,
          occurredAt: new Date(),
        } as any,
      );
      return (await getCase(id, user, transaction)).row;
    });
  }

  static async list(user: DisciplinaryUser, query: any) {
    const actor = await actorCompany(user);
    const params: any = {
      companyId: actor.company_id,
      limit: Math.min(Number(query.rows) || 25, 100),
      offset: ((Number(query.page) || 1) - 1) * (Number(query.rows) || 25),
    };
    const conditions = ['company_id = :companyId'];
    const recordScope = ['initiated_by_user_id=:userId'];
    params.userId = user.id;
    if (user.permissions?.includes('MANAGE_DISCIPLINARY'))
      recordScope.push("(assigned_hr_officer_user_id=:userId OR (assigned_hr_officer_user_id IS NULL AND status='SUBMITTED'))");
    if (user.permissions?.includes('APPROVE_DISCIPLINARY')) {
      params.department = user.departmentId ?? null;
      recordScope.push("(department_id=:department AND status<>'DRAFT')");
    }
    conditions.push('(' + recordScope.join(' OR ') + ')');
    if (query.status) {
      conditions.push('status=:status');
      params.status = query.status;
    }
    if (query.search) {
      conditions.push('(case_reference LIKE :search OR incident_title LIKE :search OR misconduct_category LIKE :search)');
      params.search = `%${query.search}%`;
    }
    const rows = await db.query<any>(
      `SELECT * FROM disciplinary_cases WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT :limit OFFSET :offset`,
      { replacements: params, type: QueryTypes.SELECT },
    );
    const [count] = await db.query<any>(`SELECT COUNT(*) total FROM disciplinary_cases WHERE ${conditions.join(' AND ')}`, {
      replacements: params,
      type: QueryTypes.SELECT,
    });
    return {
      data: rows,
      pagination: {
        total: count.total,
        page: Number(query.page) || 1,
        rows: params.limit,
        pages: Math.ceil(count.total / params.limit),
      },
    };
  }

  static async detail(user: DisciplinaryUser, id: number) {
    const { row } = await getCase(id, user);
    if (!canSee(user, row)) throw ApiError.notFound('Disciplinary case not found');
    const allegations = await db.query<any>('SELECT * FROM disciplinary_case_allegations WHERE case_id=:id ORDER BY id', {
      replacements: { id },
      type: QueryTypes.SELECT,
    });
    const evidence = await db.query<any>(
      'SELECT id,file_name,mime_type,file_size_bytes,evidence_category,description,is_original_submission,created_at FROM disciplinary_evidence_attachments WHERE case_id=:id ORDER BY id',
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    const timeline = await db.query<any>(
      'SELECT event_type,description,event_at,payload_json FROM disciplinary_case_timeline_events WHERE case_id=:id ORDER BY event_at,id',
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    const versions = await db.query<any>(
      'SELECT id,version,report_status,submitted_by_user_id,submitted_at,correction_summary,snapshot_hash FROM disciplinary_dc_report_versions WHERE case_id=:id ORDER BY version DESC',
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    const confidential = confidentialAccess(user, row);
    return {
      ...row,
      allegations,
      evidence: confidential ? evidence : evidence.filter((e) => e.is_original_submission),
      timeline: confidential ? timeline : timeline.map(({ event_type, event_at }) => ({ event_type, event_at })),
      reportVersions: confidential ? versions : [],
    };
  }

  static async transition(
    user: DisciplinaryUser,
    id: number,
    target: CaseStatus,
    permissionName = 'MANAGE_DISCIPLINARY',
    payload: any = {},
  ) {
    requirePermission(user, permissionName);
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (
        !['UNDER_REVIEW', 'UNDER_INVESTIGATION', 'REPORT_IN_DRAFT'].includes(target) ||
        !isValidCaseTransition(row.status, target)
      )
        throw badTransition(row.status, target);
      if (row.assigned_hr_officer_user_id !== user.id && !(target === 'UNDER_REVIEW' && !row.assigned_hr_officer_user_id))
        throw ApiError.notFound('Case not found');
      if (target === 'DECLINED' && !payload.reason) throw ApiError.validationError('A decline reason is required');
      if (target === 'RETURNED_FOR_EDIT' && !payload.instructions)
        throw ApiError.validationError('Correction instructions are required');
      await db.query(
        'UPDATE disciplinary_cases SET status=:target, assigned_hr_officer_user_id=COALESCE(assigned_hr_officer_user_id,:userId), updated_by=:userId, updated_at=NOW(), record_version=record_version+1 WHERE id=:id AND status=:current',
        { replacements: { target, userId: user.id, id, current: row.status }, transaction },
      );
      await this.timeline(id, user.id, `CASE_${target}`, transaction, payload);
      await audit(transaction, user, id, `CASE_${target}`, {
        previousStatus: row.status,
        newStatus: target,
        reason: payload.reason || payload.instructions || null,
        recordVersion: row.record_version + 1,
      });
      return (await getCase(id, user, transaction)).row;
    });
  }

  static async submitReport(user: DisciplinaryUser, id: number, snapshot: any) {
    requirePermission(user, 'MANAGE_DISCIPLINARY');
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (row.assigned_hr_officer_user_id !== user.id) throw ApiError.notFound('Case not found');
      if (!['REPORT_IN_DRAFT', 'RETURNED_FOR_EDIT'].includes(row.status)) throw badTransition(row.status, 'PENDING_APPROVAL');
      const options = { replacements: { id }, type: QueryTypes.SELECT, transaction, logging: false };
      const [draft] = await db.query(
        "SELECT id,version,snapshot_json,record_version FROM disciplinary_dc_report_versions WHERE case_id=:id AND report_status='DRAFT' ORDER BY version DESC LIMIT 1 FOR UPDATE",
        options,
      );
      if (!draft || draft.record_version !== snapshot?.recordVersion)
        throw ApiError.conflict('Review the latest saved working decisions before submitting.');
      const [investigation] = await db.query(
        'SELECT * FROM disciplinary_investigation_reports WHERE case_id=:id ORDER BY version DESC LIMIT 1',
        options,
      );
      const stored = draft.snapshot_json;
      if (!investigation || stored.investigationId !== investigation.id)
        throw ApiError.conflict('Review the decisions against the latest investigation.');
      const findings = await db.query(
        'SELECT f.*,f.allegation_id AS allegationId FROM disciplinary_investigation_findings f WHERE report_id=:reportId AND case_id=:id',
        { ...options, replacements: { id, reportId: investigation.id } },
      );
      const decisions = [];
      for (const d of stored.decisions) {
        const [decisionId] = await db.query(
          `INSERT INTO disciplinary_dc_decisions (case_id,report_version_id,allegation_id,decision_name,decision_code,description,custom_description,decision_fields_json,effective_date,is_final_outcome,requires_implementation,created_by)
        VALUES (:id,:versionId,:allegationId,:name,:code,:description,:custom,:fields,:effective,:final,:implementation,:uid)`,
          {
            transaction,
            type: QueryTypes.INSERT,
            logging: false,
            replacements: {
              id,
              versionId: draft.id,
              allegationId: d.allegationId,
              name: d.decisionName,
              code: d.code,
              description: d.description ?? null,
              custom: d.customDescription ?? null,
              fields: json(d.fields),
              effective: d.effectiveDate ?? null,
              final: d.isFinalOutcome,
              implementation: d.requiresImplementation,
              uid: user.id,
            },
          },
        );
        decisions.push({ ...d, id: decisionId });
      }
      const allegations = await db.query('SELECT * FROM disciplinary_case_allegations WHERE case_id=:id', options);
      const hearings = await db.query('SELECT * FROM disciplinary_dc_hearings WHERE case_id=:id ORDER BY id', options);
      const witnesses = await db.query(
        'SELECT * FROM disciplinary_investigation_witness_statements WHERE case_id=:id AND report_id=:reportId',
        { ...options, replacements: { id, reportId: investigation.id } },
      );
      const defence = await db.query('SELECT * FROM disciplinary_employee_responses WHERE case_id=:id AND report_id=:reportId', {
        ...options,
        replacements: { id, reportId: investigation.id },
      });
      const members = await db.query(
        'SELECT m.* FROM disciplinary_dc_committee_members m JOIN disciplinary_dc_hearings h ON h.id=m.hearing_id WHERE h.case_id=:id',
        options,
      );
      const proceedings = await db.query(
        'SELECT p.* FROM disciplinary_dc_hearing_proceedings p JOIN disciplinary_dc_hearings h ON h.id=p.hearing_id WHERE h.case_id=:id ORDER BY p.id',
        options,
      );
      const evidence = await db.query(
        'SELECT id,file_name,evidence_category,is_original_submission,description FROM disciplinary_evidence_attachments WHERE case_id=:id',
        options,
      );
      const body = json({
        caseReference: row.case_reference,
        employee: row.employee_snapshot,
        allegations,
        investigation,
        findings,
        decisions,
        hearings,
        members,
        proceedings,
        witnesses,
        defence,
        evidence,
      });
      const hash = crypto.createHash('sha256').update(body).digest('hex');
      const status = row.status === 'RETURNED_FOR_EDIT' ? 'RESUBMITTED' : 'PENDING_APPROVAL';
      const version = draft.version;
      if (status === 'RESUBMITTED' && !snapshot.correctionSummary?.trim())
        throw ApiError.validationError('Summarise the corrections before resubmission.');
      const replacements = {
        id,
        uid: user.id,
        status,
        versionId: draft.id,
        body,
        hash,
        summary: snapshot.correctionSummary ?? null,
      };
      await db.query(
        "UPDATE disciplinary_dc_report_versions SET report_status='SUBMITTED',submitted_by_user_id=:uid,submitted_at=NOW(),snapshot_json=:body,snapshot_hash=:hash,correction_summary=:summary,record_version=record_version+1,updated_by=:uid,updated_at=NOW() WHERE id=:versionId",
        { transaction, replacements, logging: false },
      );
      await db.query(
        'UPDATE disciplinary_cases SET status=:status,updated_by=:uid,updated_at=NOW(),record_version=record_version+1 WHERE id=:id',
        { transaction, replacements },
      );
      await this.timeline(id, user.id, 'REPORT_SUBMITTED_FOR_APPROVAL', transaction, { version });
      await audit(transaction, user, id, 'REPORT_SUBMITTED', {
        previousStatus: row.status,
        newStatus: status,
        reportVersion: version,
      });
      NotificationService.notifyAfterCommit(
        transaction,
        (status === 'RESUBMITTED' ? 'DISCIPLINARY_REPORT_RESUBMITTED' : 'DISCIPLINARY_REPORT_SUBMITTED') as any,
        {
          recordId: id,
          occurrence: draft.id,
          companyId: row.company_id,
          departmentId: row.department_id,
          caseReference: row.case_reference,
          assignedUserId: null,
          actorUserId: user.id,
          occurredAt: new Date(),
        } as any,
      );
      return { caseId: id, version, reportVersionId: draft.id, status, snapshotHash: hash };
    });
  }

  static async approval(user: DisciplinaryUser, id: number, action: 'APPROVED' | 'DECLINED' | 'RETURNED_FOR_EDIT', input: any) {
    requirePermission(user, 'APPROVE_DISCIPLINARY');
    if (!['APPROVED', 'DECLINED', 'RETURNED_FOR_EDIT'].includes(action)) throw ApiError.validationError('Unknown review action.');
    if (!Number.isSafeInteger(input.reportVersionId) || input.reportVersionId < 1)
      throw ApiError.validationError('Select the submitted report version you reviewed.');
    if (action === 'DECLINED' && (typeof input.reason !== 'string' || !input.reason.trim()))
      throw ApiError.validationError('A decline reason is required');
    if (action === 'RETURNED_FOR_EDIT' && (typeof input.instructions !== 'string' || !input.instructions.trim()))
      throw ApiError.validationError('Correction instructions are required');
    if (
      action === 'RETURNED_FOR_EDIT' &&
      (!Array.isArray(input.sections) ||
        !input.sections.length ||
        input.sections.some((section: unknown) => typeof section !== 'string' || !section.trim()))
    )
      throw ApiError.validationError('Select the report sections requiring correction.');
    return db.transaction(async (transaction) => {
      const { row } = await getCase(id, user, transaction, true);
      if (row.department_id !== user.departmentId || !user.permissions?.includes('APPROVE_DISCIPLINARY'))
        throw ApiError.notFound('Disciplinary case not found');
      if (!['PENDING_APPROVAL', 'RESUBMITTED'].includes(row.status)) throw badTransition(row.status, action);
      if (row.initiated_by_user_id === user.id) throw ApiError.forbidden('A report cannot be approved by its initiator');
      const [version] = await db.query<any>(
        "SELECT * FROM disciplinary_dc_report_versions WHERE case_id=:id AND report_status='SUBMITTED' ORDER BY version DESC LIMIT 1",
        { replacements: { id }, type: QueryTypes.SELECT, transaction },
      );
      if (!version) throw ApiError.conflict('No submitted report version is available');
      if (version.id !== input.reportVersionId) throw ApiError.conflict('The report has changed. Review the current submission.');
      if (version.submitted_by_user_id === user.id) throw ApiError.forbidden('Another manager must review your submission.');
      await db.query(
        'INSERT INTO disciplinary_approval_actions (case_id,report_version_id,approver_user_id,action,comments,correction_sections_json,correction_instructions,action_at,created_by,updated_by,created_at,updated_at,record_version) VALUES (:id,:versionId,:userId,:action,:comments,:sections,:instructions,NOW(),:userId,:userId,NOW(),NOW(),1)',
        {
          replacements: {
            id,
            versionId: version.id,
            userId: user.id,
            action,
            comments: input.comments ?? input.reason ?? null,
            instructions: input.instructions ?? null,
            sections: action === 'RETURNED_FOR_EDIT' ? JSON.stringify(input.sections) : null,
          },
          transaction,
        },
      );
      await db.query(
        "UPDATE disciplinary_dc_report_versions SET report_status=:action, updated_by=:userId, updated_at=NOW(), record_version=record_version+1 WHERE id=:versionId AND report_status='SUBMITTED'",
        { replacements: { action, userId: user.id, versionId: version.id }, transaction },
      );
      const status = action === 'APPROVED' ? await this.createApprovedOutcomes(transaction, row, version, user) : action;
      await db.query(
        "UPDATE disciplinary_cases SET status=:status, approved_at=IF(:status IN ('APPROVED','PENDING_IMPLEMENTATION'),NOW(),approved_at), updated_by=:userId, updated_at=NOW(), record_version=record_version+1 WHERE id=:id AND status IN ('PENDING_APPROVAL','RESUBMITTED')",
        { replacements: { status, userId: user.id, id }, transaction },
      );
      await this.timeline(id, user.id, `REPORT_${action}`, transaction, {
        version: version.version,
        comments: input.comments,
        reason: input.reason,
        instructions: input.instructions,
      });
      const event =
        action === 'APPROVED'
          ? 'DISCIPLINARY_REPORT_APPROVED'
          : action === 'DECLINED'
            ? 'DISCIPLINARY_REPORT_DECLINED'
            : 'DISCIPLINARY_REPORT_RETURNED';
      NotificationService.notifyAfterCommit(
        transaction,
        event as any,
        {
          recordId: id,
          occurrence: version.id,
          companyId: row.company_id,
          departmentId: row.department_id,
          caseReference: row.case_reference,
          assignedUserId: row.assigned_hr_officer_user_id,
          actorUserId: user.id,
          occurredAt: new Date(),
        } as any,
      );
      return (await getCase(id, user, transaction)).row;
    });
  }

  static async timeline(caseId: number, userId: number, event: string, transaction: Transaction, payload?: any) {
    await db.query(
      'INSERT INTO disciplinary_case_timeline_events (case_id,event_type,description,actor_user_id,event_at,payload_json,created_by,updated_by,created_at,updated_at,record_version) VALUES (:caseId,:event,:event,:userId,NOW(),:payload,:userId,:userId,NOW(),NOW(),1)',
      { replacements: { caseId, event, userId, payload: payload ? json(payload) : null }, transaction },
    );
  }
}
