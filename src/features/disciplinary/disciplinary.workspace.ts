import { Router } from 'express';
import { calculateSla } from './disciplinary.sla';
import { randomUUID } from 'node:crypto';
import { QueryTypes, Transaction } from 'sequelize';
import { z } from 'zod';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { actorCompany, getCase, DisciplinaryService, DisciplinaryUser } from './disciplinary.service';

export const workspace = Router();
const id = z.number().int().positive();
const name = z.string().trim().min(1).max(150);
const memo = z.string().trim().min(1).max(16384);
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw ApiError.validationError(result.error.issues.map((i) => i.path.join('.') + ': ' + i.message).join(', '));
  return result.data;
}
function permit(user: DisciplinaryUser, permission: string) {
  if (!user.permissions?.includes(permission)) throw ApiError.forbidden('Permission required for this operation.');
}
async function assigned(user: DisciplinaryUser, caseId: number, tx: Transaction) {
  permit(user, 'MANAGE_DISCIPLINARY');
  const { row } = await getCase(caseId, user, tx, true);
  if (row.assigned_hr_officer_user_id !== user.id) throw ApiError.notFound('Case not found.');
  if (
    !['UNDER_INVESTIGATION', 'DC_SCHEDULED', 'DC_HEARING_COMPLETED', 'REPORT_IN_DRAFT', 'RETURNED_FOR_EDIT'].includes(row.status)
  )
    throw ApiError.conflict('This stage does not allow changes.');
  return row;
}
const setting = z.strictObject({
  group: z.enum([
    'Misconduct Categories',
    'Misconduct Subcategories',
    'Severity Levels',
    'DC Decisions',
    'Decision Descriptions',
    'Evidence Categories',
    'Committee Roles',
    'Workflow and SLA Settings',
    'Notification Settings',
  ]),
  key: name.max(120),
  value: z.record(z.string(), z.json()),
  active: z.boolean(),
  order: z.number().int().nonnegative(),
});
workspace.get('/configuration', async (req, res) => {
  permit(req.user!, 'ADMINISTER_DISCIPLINARY');
  const actor = await actorCompany(req.user!);
  const data = await db.query(
    'SELECT config_group,config_key,config_value_json,is_active,display_order,record_version FROM disciplinary_configuration WHERE company_id=:company ORDER BY config_group,display_order,config_key',
    { replacements: { company: actor.company_id }, type: QueryTypes.SELECT, logging: false },
  );
  res.json(ApiResponse({ data }));
});
workspace.get('/configuration/options', async (req, res) => {
  const user = req.user!;
  if (!['MANAGE_DISCIPLINARY', 'INITIATE_DISCIPLINARY', 'ADMINISTER_DISCIPLINARY'].some((p) => user.permissions?.includes(p)))
    throw ApiError.forbidden('Disciplinary workflow permission required.');
  const actor = await actorCompany(user);
  const data = await db.query(
    "SELECT config_group,config_key,config_value_json FROM disciplinary_configuration WHERE company_id=:company AND is_active=1 AND config_group NOT IN ('Workflow and SLA Settings','Notification Settings') ORDER BY config_group,display_order,config_key",
    { replacements: { company: actor.company_id }, type: QueryTypes.SELECT, logging: false },
  );
  res.json(ApiResponse({ data }));
});
workspace.put('/configuration', async (req, res) => {
  const user = req.user!;
  permit(user, 'ADMINISTER_DISCIPLINARY');
  const input = parse(setting, req.body);
  const actor = await actorCompany(user);
  await db.transaction(async (transaction) => {
    const opts = {
      replacements: { company: actor.company_id, key: input.key, group: input.group },
      type: QueryTypes.SELECT as const,
      transaction,
      logging: false as const,
    };
    await db.query('SELECT id FROM companies WHERE id=:company FOR UPDATE', opts);
    if (input.group === 'DC Decisions') {
      const rule = parse(decisionRule, input.value);
      if (
        (rule.name === 'Others' || input.key.toUpperCase() === 'OTHERS') &&
        (!input.active || rule.name !== 'Others' || rule.descriptions.length)
      )
        throw ApiError.validationError('Others requires an active manual description option.');
      const existing = await db.query<{ config_key: string; config_value_json: { name: string } }>(
        'SELECT config_key,config_value_json FROM disciplinary_configuration WHERE company_id=:company AND config_group=:group AND is_active=1 FOR UPDATE',
        opts,
      );
      if (
        input.active &&
        existing.some((r) => r.config_key !== input.key && r.config_value_json.name.toLowerCase() === rule.name.toLowerCase())
      )
        throw ApiError.conflict('An active decision has that name.');
    }
    if (input.group === 'Workflow and SLA Settings') {
      const sla = parse(z.strictObject({ targetDays: id.max(3650), basis: z.enum(['CALENDAR', 'WORKING']) }), input.value);
      if (
        ![
          'INITIAL_HR_REVIEW',
          'INVESTIGATION_COMPLETION',
          'DC_HEARING_SCHEDULING',
          'REPORT_PREPARATION',
          'HR_MANAGER_APPROVAL',
          'RETURNED_REPORT_CORRECTION',
          'SANCTION_IMPLEMENTATION',
        ].includes(input.key)
      )
        throw ApiError.validationError('Unknown SLA stage.');
      await db.query(
        'INSERT INTO disciplinary_sla_configuration (company_id,workflow_stage,target_days,day_basis,is_active,created_by) VALUES (:company,:key,:days,:basis,:active,:uid) ON DUPLICATE KEY UPDATE target_days=:days,day_basis=:basis,is_active=:active,updated_at=NOW(),updated_by=:uid,record_version=record_version+1',
        {
          replacements: { ...opts.replacements, days: sla.targetDays, basis: sla.basis, active: input.active, uid: user.id },
          transaction,
        },
      );
    }
    await db.query(
      `INSERT INTO disciplinary_configuration (company_id,config_group,config_key,config_value_json,is_active,display_order,created_by)
    VALUES (:company,:group,:key,:value,:active,:order,:uid) ON DUPLICATE KEY UPDATE config_value_json=:value,is_active=:active,display_order=:order,updated_by=:uid,updated_at=NOW(),record_version=record_version+1`,
      {
        replacements: { ...input, company: actor.company_id, value: JSON.stringify(input.value), uid: user.id },
        logging: false,
        transaction,
      },
    );
  });
  res.json(ApiResponse({ data: { key: input.key } }));
});
const hearing = z.strictObject({
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  venue: name,
  purpose: memo,
  members: z
    .array(z.strictObject({ employeeId: id, role: z.enum(['Chairperson', 'Secretary', 'Committee Member', 'Observer']) }))
    .min(2)
    .max(50),
});
workspace.post('/:id/hearings', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id),
    input = parse(hearing, req.body);
  const members = input.members;
  if (
    new Set(members.map((m) => m.employeeId)).size !== members.length ||
    ['Secretary', 'Chairperson'].some((role) => members.filter((m) => m.role === role).length !== 1)
  )
    throw ApiError.validationError('Select distinct members, one chairperson and one secretary.');
  const data = await db.transaction(async (transaction) => {
    const row = await assigned(user, caseId, transaction);
    if (!['UNDER_INVESTIGATION', 'DC_SCHEDULED', 'DC_HEARING_COMPLETED'].includes(row.status))
      throw ApiError.conflict('Scheduling is unavailable at this stage.');
    const employees = await db.query('SELECT id FROM employees WHERE company_id=:company AND id IN (:ids)', {
      replacements: { company: row.company_id, ids: members.map((m) => m.employeeId) },
      type: QueryTypes.SELECT,
      transaction,
    });
    if (employees.length !== members.length)
      throw ApiError.validationError('Committee members must belong to the case organisation.');
    const reference = 'DC-' + randomUUID();
    const [hearingId] = await db.query(
      `INSERT INTO disciplinary_dc_hearings (case_id,hearing_reference,status,hearing_date,hearing_time,venue,purpose,created_by)
      VALUES (:caseId,:reference,'SCHEDULED',:date,:time,:venue,:purpose,:uid)`,
      {
        replacements: {
          caseId,
          reference,
          date: input.date,
          time: input.time,
          venue: input.venue,
          purpose: input.purpose,
          uid: user.id,
        },
        type: QueryTypes.INSERT,
        transaction,
        logging: false,
      },
    );
    for (const member of members)
      await db.query(
        'INSERT INTO disciplinary_dc_committee_members (hearing_id,employee_id,member_role,created_by) VALUES (:hearingId,:employeeId,:role,:uid)',
        { replacements: { hearingId, ...member, uid: user.id }, transaction },
      );
    await db.query(
      "UPDATE disciplinary_cases SET status='DC_SCHEDULED', updated_by=:uid,updated_at=NOW(),record_version=record_version+1 WHERE id=:caseId",
      { replacements: { caseId, uid: user.id }, transaction },
    );
    await DisciplinaryService.timeline(caseId, user.id, 'DC_HEARING_SCHEDULED', transaction, { hearingId });
    return { hearingId, reference, status: 'SCHEDULED' };
  });
  res.status(201).json(ApiResponse({ data }));
});
workspace.post('/:id/investigations', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id);
  const input = parse(
    z.strictObject({
      start: z.iso.date(),
      completion: z.iso.date(),
      scope: memo,
      methodology: memo,
      summary: memo,
      response: z
        .strictObject({
          notified: z.enum(['Yes', 'No', 'Pending', 'Not Applicable']),
          date: z.iso.date().optional(),
          attended: name,
          opportunity: z.enum(['Yes', 'No', 'Pending', 'Not Applicable']),
          written: memo.optional(),
          verbal: memo.optional(),
          explanation: memo.optional(),
        })
        .optional(),
      witnesses: z
        .array(
          z.strictObject({
            witnessId: id.optional(),
            interviewDate: z.iso.date(),
            statement: memo,
            relevantEvidence: memo.optional(),
            observations: memo.optional(),
          }),
        )
        .max(100)
        .optional(),
      findings: z
        .array(
          z.strictObject({
            allegationId: id,
            outcome: z.enum(['SUBSTANTIATED', 'PARTIALLY_SUBSTANTIATED', 'NOT_SUBSTANTIATED', 'INCONCLUSIVE']),
            finding: memo,
            justification: memo,
          }),
        )
        .min(1)
        .max(100),
    }),
    req.body,
  );
  if (input.start > input.completion) throw ApiError.validationError('Completion precedes investigation start.');
  const data = await db.transaction(async (transaction) => {
    await assigned(user, caseId, transaction);
    const allegations = await db.query<{ id: number }>('SELECT id FROM disciplinary_case_allegations WHERE case_id=:caseId', {
      replacements: { caseId },
      transaction,
      type: QueryTypes.SELECT,
    });
    const ids = new Set(input.findings.map((f) => f.allegationId));
    if (ids.size !== input.findings.length || ids.size !== allegations.length || allegations.some((a) => !ids.has(a.id)))
      throw ApiError.validationError('Record exactly one finding per case allegation.');
    const [latest] = await db.query<{ version: number }>(
      'SELECT COALESCE(MAX(version),0) version FROM disciplinary_investigation_reports WHERE case_id=:caseId',
      { replacements: { caseId }, transaction, type: QueryTypes.SELECT },
    );
    const version = Number(latest.version) + 1;
    const [reportId] = await db.query(
      `INSERT INTO disciplinary_investigation_reports (case_id,version,start_date,completion_date,scope,methodology,summary,lead_investigator_user_id,created_by) VALUES (:caseId,:version,:start,:completion,:scope,:methodology,:summary,:uid,:uid)`,
      {
        replacements: {
          caseId,
          version,
          start: input.start,
          completion: input.completion,
          scope: input.scope,
          methodology: input.methodology,
          summary: input.summary,
          uid: user.id,
        },
        transaction,
        type: QueryTypes.INSERT,
        logging: false,
      },
    );
    const response = input.response;
    if (response) {
      if (response.opportunity === 'No' && !response.explanation)
        throw ApiError.validationError('Explain why the employee had no opportunity to respond.');
      await db.query(
        'INSERT INTO disciplinary_employee_responses (case_id,report_id,notified_status,notified_at,attended_status,opportunity_status,written_response,verbal_defence,explanation,created_by) VALUES (:caseId,:reportId,:notified,:date,:attended,:opportunity,:written,:verbal,:explanation,:uid)',
        {
          replacements: {
            caseId,
            reportId,
            ...response,
            date: response.date ?? null,
            written: response.written ?? null,
            verbal: response.verbal ?? null,
            explanation: response.explanation ?? null,
            uid: user.id,
          },
          transaction,
          logging: false,
        },
      );
    }
    for (const witness of input.witnesses ?? []) {
      if (witness.witnessId) {
        const [linked] = await db.query('SELECT id FROM disciplinary_case_witnesses WHERE case_id=:caseId AND id=:id', {
          replacements: { caseId, id: witness.witnessId },
          type: QueryTypes.SELECT,
          transaction,
        });
        if (!linked) throw ApiError.validationError('Witness does not belong to this case.');
      }
      await db.query(
        'INSERT INTO disciplinary_investigation_witness_statements (case_id,report_id,witness_id,interview_date,statement,relevant_evidence,investigator_observations,created_by) VALUES (:caseId,:reportId,:witnessId,:date,:statement,:evidence,:observations,:uid)',
        {
          replacements: {
            caseId,
            reportId,
            witnessId: witness.witnessId ?? null,
            date: witness.interviewDate,
            statement: witness.statement,
            evidence: witness.relevantEvidence ?? null,
            observations: witness.observations ?? null,
            uid: user.id,
          },
          transaction,
          logging: false,
        },
      );
    }
    for (const f of input.findings)
      await db.query(
        'INSERT INTO disciplinary_investigation_findings (case_id,report_id,allegation_id,outcome,findings,justification,created_by) VALUES (:caseId,:reportId,:allegationId,:outcome,:finding,:justification,:uid)',
        { replacements: { caseId, reportId, ...f, uid: user.id }, transaction, logging: false },
      );
    await DisciplinaryService.timeline(caseId, user.id, 'INVESTIGATION_RECORDED', transaction, { reportId, version });
    return { reportId, version };
  });
  res.status(201).json(ApiResponse({ data }));
});

const hearingChange = z.strictObject({
  status: z.enum(['RESCHEDULED', 'IN_PROGRESS', 'ADJOURNED', 'COMPLETED', 'CANCELLED']),
  date: z.iso.date().optional(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  reason: memo.optional(),
  minutes: memo.optional(),
  attendance: memo.optional(),
});
const hearingTransitions: Record<string, string[]> = {
  SCHEDULED: ['RESCHEDULED', 'IN_PROGRESS', 'CANCELLED'],
  RESCHEDULED: ['RESCHEDULED', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['ADJOURNED', 'COMPLETED'],
  ADJOURNED: ['RESCHEDULED', 'IN_PROGRESS', 'CANCELLED'],
};
workspace.patch('/:id/hearings/:hearingId', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id),
    hearingId = Number(req.params.hearingId),
    change = parse(hearingChange, req.body);
  if (['ADJOURNED', 'CANCELLED', 'RESCHEDULED'].includes(change.status) && !change.reason)
    throw ApiError.validationError('Enter a reason for this hearing change.');
  if (change.status === 'RESCHEDULED' && (!change.date || !change.time))
    throw ApiError.validationError('Select the new hearing date and time.');
  if (change.status === 'COMPLETED' && (!change.minutes || !change.attendance || !change.date))
    throw ApiError.validationError('Record the actual hearing date, attendance and minutes.');
  await db.transaction(async (transaction) => {
    const row = await assigned(user, caseId, transaction);
    if (row.status !== 'DC_SCHEDULED') throw ApiError.conflict('No active hearing stage.');
    const params = { caseId, hearingId };
    const [previous] = await db.query<{ status: string; hearing_date: string; hearing_time: string }>(
      'SELECT status,hearing_date,hearing_time FROM disciplinary_dc_hearings WHERE case_id=:caseId AND id=:hearingId',
      { replacements: params, transaction, type: QueryTypes.SELECT },
    );
    if (!previous) throw ApiError.notFound('Hearing not found.');
    if (!hearingTransitions[previous.status]?.includes(change.status)) throw ApiError.conflict('Invalid hearing transition.');
    const replacements = {
      ...params,
      status: change.status,
      date: change.date ?? null,
      time: change.time ?? null,
      reason: change.reason ?? null,
      minutes: change.minutes ?? null,
      attendance: change.attendance ?? null,
      uid: user.id,
    };
    await db.query(
      "UPDATE disciplinary_dc_hearings SET status=:status,hearing_date=IF(:status = 'RESCHEDULED',:date,hearing_date),hearing_time=IF(:status = 'RESCHEDULED',:time,hearing_time),updated_at=NOW(),updated_by=:uid,record_version=record_version+1 WHERE id=:hearingId",
      { replacements, transaction },
    );
    await db.query(
      "INSERT INTO disciplinary_dc_hearing_proceedings (hearing_id,actual_hearing_date,attendance,proceedings,adjournment_reason,next_hearing_date,minutes,created_by) VALUES (:hearingId,IF(:status = 'COMPLETED',:date,NULL),:attendance,:reason,IF(:status = 'ADJOURNED',:reason,NULL),IF(:status IN ('RESCHEDULED','ADJOURNED'),:date,NULL),:minutes,:uid)",
      { replacements, transaction, logging: false },
    );
    if (['COMPLETED', 'CANCELLED'].includes(change.status)) {
      const [active] = await db.query<{ total: number }>(
        "SELECT COUNT(*) total FROM disciplinary_dc_hearings WHERE case_id=:caseId AND status NOT IN ('COMPLETED','CANCELLED')",
        { replacements, transaction, type: QueryTypes.SELECT },
      );
      if (!active.total)
        await db.query(
          "UPDATE disciplinary_cases SET status=IF(EXISTS(SELECT 1 FROM disciplinary_dc_hearings WHERE case_id=:caseId AND status='COMPLETED'),'DC_HEARING_COMPLETED','UNDER_INVESTIGATION'),updated_by=:uid,updated_at=NOW(),record_version=record_version+1 WHERE id=:caseId",
          { replacements, transaction },
        );
    }
    await DisciplinaryService.timeline(caseId, user.id, 'HEARING_' + change.status, transaction, {
      hearingId,
      previous,
      date: change.date,
      time: change.time,
    });
  });
  res.json(ApiResponse({ data: { hearingId, status: change.status } }));
});

const decisionInput = z.strictObject({
  allegationId: id,
  code: name.max(80),
  description: name.optional(),
  customDescription: memo.optional(),
  additionalInformation: memo.optional(),
  fields: z.record(name, name).optional(),
  effectiveDate: z.iso.date().optional(),
});
const decisionRule = z.object({
  name,
  descriptions: z.array(name).default([]),
  requiredFields: z.array(name).default([]),
  requiresImplementation: z.boolean(),
  isFinalOutcome: z.boolean(),
});
workspace.put('/:id/decisions', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id);
  const input = parse(
    z.strictObject({ recordVersion: z.number().int().nonnegative(), decisions: z.array(decisionInput).min(1).max(100) }),
    req.body,
  );
  const data = await db.transaction(async (transaction) => {
    const row = await assigned(user, caseId, transaction);
    if (!['REPORT_IN_DRAFT', 'RETURNED_FOR_EDIT', 'DC_HEARING_COMPLETED', 'UNDER_INVESTIGATION'].includes(row.status))
      throw ApiError.conflict('Complete hearings before recording decisions.');
    const options = {
      replacements: { caseId, company: row.company_id },
      transaction,
      type: QueryTypes.SELECT as const,
      logging: false as const,
    };
    const config = await db.query<{ config_key: string; config_value_json: unknown }>(
      "SELECT config_key,config_value_json FROM disciplinary_configuration WHERE company_id=:company AND config_group='DC Decisions' AND is_active=1",
      options,
    );
    const findings = await db.query<{ allegationId: number; outcome: string; report_id: number }>(
      'SELECT report_id,allegation_id AS allegationId,outcome FROM disciplinary_investigation_findings WHERE case_id=:caseId AND report_id=(SELECT id FROM disciplinary_investigation_reports WHERE case_id=:caseId ORDER BY version DESC LIMIT 1)',
      options,
    );
    const decisions = input.decisions.map((d) => {
      const rule = parse(decisionRule, config.find((r) => r.config_key === d.code)?.config_value_json);
      const finding = findings.find((f) => f.allegationId === d.allegationId);
      if (!finding) throw ApiError.validationError('Select an allegation with a recorded finding.');
      const outcomeRules: Record<string, string[]> = {
        'Further Investigation': ['INCONCLUSIVE', 'PARTIALLY_SUBSTANTIATED'],
        Exonerated: ['NOT_SUBSTANTIATED'],
      };
      const allowed = outcomeRules[rule.name] ?? ['SUBSTANTIATED', 'PARTIALLY_SUBSTANTIATED'];
      if (!allowed.includes(finding.outcome)) throw ApiError.validationError('The decision conflicts with the finding.');
      if (
        rule.name === 'Others'
          ? !d.customDescription || d.description
          : !rule.descriptions.includes(d.description ?? '') || d.customDescription
      )
        throw ApiError.validationError('Enter a valid description for the selected decision.');
      if (rule.requiredFields.some((field) => !d.fields?.[field]?.trim()))
        throw ApiError.validationError('Complete all configured decision fields.');
      return {
        ...d,
        decisionName: rule.name,
        requiresImplementation: rule.requiresImplementation,
        isFinalOutcome: rule.isFinalOutcome,
      };
    });
    if (
      decisions.some((d, index) =>
        decisions
          .slice(index + 1)
          .some(
            (other) =>
              (d.decisionName === 'Further Investigation') !== (other.decisionName === 'Further Investigation') ||
              (d.allegationId === other.allegationId &&
                (d.code === other.code ||
                  [d.decisionName, other.decisionName].includes('Exonerated') ||
                  (new Set([d.decisionName, other.decisionName]).has('Termination') &&
                    new Set([d.decisionName, other.decisionName]).has('Dismissal')))),
          ),
      )
    )
      throw ApiError.validationError('Conflicting or duplicate decisions.');
    const [latest] = await db.query<{ id: number; version: number; report_status: string; record_version: number }>(
      'SELECT id,version,report_status,record_version FROM disciplinary_dc_report_versions WHERE case_id=:caseId ORDER BY version DESC LIMIT 1 FOR UPDATE',
      options,
    );
    const draft = latest?.report_status === 'DRAFT' ? latest : null;
    if (input.recordVersion !== (draft?.record_version ?? 0))
      throw ApiError.conflict('Reload the working decisions before saving.');
    const replacements = {
      caseId,
      version: (latest?.version ?? 0) + 1,
      uid: user.id,
      snapshot: JSON.stringify({ decisions, findings, investigationId: findings[0].report_id }),
      draftId: draft?.id ?? null,
    };
    if (draft)
      await db.query(
        'UPDATE disciplinary_dc_report_versions SET snapshot_json=:snapshot,snapshot_hash=SHA2(:snapshot,256),updated_at=NOW(),updated_by=:uid,record_version=record_version+1 WHERE id=:draftId',
        { replacements, transaction, logging: false },
      );
    else
      await db.query(
        "INSERT INTO disciplinary_dc_report_versions (case_id,version,report_status,snapshot_json,snapshot_hash,created_by) VALUES (:caseId,:version,'DRAFT',:snapshot,SHA2(:snapshot,256),:uid)",
        { replacements, transaction, logging: false },
      );
    await db.query(
      "UPDATE disciplinary_cases SET status=IF(status='RETURNED_FOR_EDIT',status,'REPORT_IN_DRAFT'),updated_at=NOW(),updated_by=:uid,record_version=record_version+1 WHERE id=:caseId",
      { replacements, transaction },
    );
    await DisciplinaryService.timeline(caseId, user.id, 'DECISIONS_RECORDED', transaction);
    return { recordVersion: input.recordVersion + 1, decisions };
  });
  res.json(ApiResponse({ data }));
});

workspace.get('/approval-queue', async (req, res) => {
  const user = req.user!;
  permit(user, 'APPROVE_DISCIPLINARY');
  const actor = await actorCompany(user);
  const data = await db.query<{ submittedAt: Date; reviewedAt: Date | null; targetDays: number | null; dayBasis: string }>(
    `SELECT c.id AS caseId,c.case_reference AS reference,c.initiated_by_user_id AS initiatorId,
      c.misconduct_category AS category,c.status AS caseStatus,e.staff_id AS employeeId,
      CONCAT_WS(' ',e.first_name,e.last_name) AS employeeName,d.name AS department,
      v.id AS versionId,v.version,v.report_status AS reportStatus,v.submitted_at AS submittedAt,
      v.submitted_by_user_id AS submitterId,CONCAT_WS(' ',u.first_name,u.last_name) AS submittedBy,
      (SELECT GROUP_CONCAT(DISTINCT dc.decision_name ORDER BY dc.decision_name SEPARATOR ', ') FROM disciplinary_dc_decisions dc WHERE dc.report_version_id=v.id) AS decisions,
      a.action_at AS reviewedAt,s.target_days AS targetDays,s.day_basis AS dayBasis
      FROM disciplinary_cases c JOIN disciplinary_dc_report_versions v ON v.case_id=c.id
      JOIN employees e ON e.id=c.employee_id AND e.company_id=c.company_id
      JOIN users u ON u.id=v.submitted_by_user_id LEFT JOIN departments d ON d.id=c.department_id
      LEFT JOIN disciplinary_approval_actions a ON a.report_version_id=v.id
      LEFT JOIN disciplinary_sla_configuration s ON s.company_id=c.company_id AND s.workflow_stage='HR_MANAGER_APPROVAL' AND s.is_active=1
      WHERE c.company_id=:company AND v.submitted_at IS NOT NULL
      ORDER BY v.submitted_at DESC,v.id DESC`,
    {
      replacements: { company: actor.company_id },
      type: QueryTypes.SELECT,
      logging: false,
    },
  );
  res.json(
    ApiResponse({
      data: data.map((row) => ({
        ...row,
        overdue:
          row.targetDays && !row.reviewedAt
            ? calculateSla(new Date(row.submittedAt), row.targetDays, row.dayBasis).status === 'OVERDUE'
            : false,
      })),
    }),
  );
});

workspace.get('/:id/workspace', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id);
  const data = await db.transaction(async (transaction) => {
    const { row } = await getCase(caseId, user, transaction);
    const officer =
      user.permissions?.includes('MANAGE_DISCIPLINARY') &&
      (row.assigned_hr_officer_user_id === user.id || (!row.assigned_hr_officer_user_id && row.status === 'SUBMITTED'));
    const manager = user.permissions?.includes('APPROVE_DISCIPLINARY');
    if (!officer && !manager) throw ApiError.notFound('Case not found.');
    const options = { replacements: { caseId }, transaction, type: QueryTypes.SELECT as const, logging: false as const };
    const versions = await db.query(
      `SELECT id,version,report_status,snapshot_json,record_version FROM disciplinary_dc_report_versions WHERE case_id=:caseId AND (:officer OR report_status<>'DRAFT') ORDER BY version DESC`,
      { ...options, replacements: { caseId, officer: Boolean(officer) } },
    );
    const approvals = await db.query(
      'SELECT report_version_id,action,comments,correction_sections_json,correction_instructions,action_at,approver_user_id FROM disciplinary_approval_actions WHERE case_id=:caseId ORDER BY action_at,id',
      options,
    );
    if (!officer) return { versions, approvals };
    const allegations = await db.query('SELECT * FROM disciplinary_case_allegations WHERE case_id=:caseId ORDER BY id', options);
    const hearings = await db.query(
      'SELECT * FROM disciplinary_dc_hearings WHERE case_id=:caseId ORDER BY hearing_date,id',
      options,
    );
    const members = await db.query(
      'SELECT m.* FROM disciplinary_dc_committee_members m JOIN disciplinary_dc_hearings h ON h.id=m.hearing_id WHERE h.case_id=:caseId',
      options,
    );
    const proceedings = await db.query(
      'SELECT p.* FROM disciplinary_dc_hearing_proceedings p JOIN disciplinary_dc_hearings h ON h.id=p.hearing_id WHERE h.case_id=:caseId ORDER BY p.id',
      options,
    );
    const investigations = await db.query(
      'SELECT * FROM disciplinary_investigation_reports WHERE case_id=:caseId ORDER BY version DESC',
      options,
    );
    const findings = await db.query(
      'SELECT * FROM disciplinary_investigation_findings WHERE case_id=:caseId ORDER BY id',
      options,
    );
    return { allegations, hearings, members, proceedings, investigations, findings, versions, approvals };
  });
  res.json(ApiResponse({ data }));
});

workspace.get('/outcomes', async (req, res) => {
  const scope = await DisciplinaryService.reportingScope(req.user!);
  const data = await db.query(
    `SELECT o.id,o.case_id,o.case_reference,o.finding_outcome,o.decision_name,o.decision_description,o.custom_others_description,
    o.implementation_status,o.record_version,o.approval_date,o.effective_date,o.outcome_type,v.version,v.id AS version_id,
    c.status,c.misconduct_category,c.branch_snapshot,c.closed_at,c.closure_comments,
    (c.assigned_hr_officer_user_id=:officer) AS writable,e.staff_id,CONCAT_WS(' ',e.first_name,e.last_name) AS employee,d.name AS department,
    CONCAT_WS(' ',u.first_name,u.last_name) AS reviewer,i.target_date,i.actual_date,i.comments,i.resolution_reference,i.responsible_user_id
    FROM disciplinary_employee_outcomes o JOIN disciplinary_cases c ON c.id=o.case_id AND c.company_id=o.company_id
    JOIN disciplinary_dc_report_versions v ON v.id=o.report_version_id AND v.case_id=c.id AND v.report_status='APPROVED'
    JOIN employees e ON e.id=o.employee_id AND e.company_id=c.company_id JOIN departments d ON d.id=c.department_id
    JOIN users u ON u.id=o.approved_by_user_id
    LEFT JOIN disciplinary_sanction_implementation_records i ON i.id=(SELECT MAX(p.id) FROM disciplinary_sanction_implementation_records p WHERE p.case_id=c.id AND p.decision_id=o.decision_id)
    WHERE c.company_id=:companyId AND (c.assigned_hr_officer_user_id=:officer OR :managerCompany) ORDER BY o.approval_date DESC,o.id DESC`,
    { replacements: scope, type: QueryTypes.SELECT, logging: false },
  );
  const reviews = await db.query(
    `SELECT v.id AS version_id,v.version,c.id AS case_id,c.case_reference,a.action_at AS approval_date,
    c.status,c.misconduct_category,c.branch_snapshot,e.staff_id,CONCAT_WS(' ',e.first_name,e.last_name) AS employee,d.name AS department,
    CONCAT_WS(' ',u.first_name,u.last_name) AS reviewer,COALESCE(dc.decision_name,'No decision recorded') AS decision_name,dc.description AS decision_description,
    dc.custom_description AS custom_others_description,dc.id AS decision_id,IF(a.action='DECLINED','DECLINED','REFERRAL') AS outcome_type
    FROM disciplinary_approval_actions a JOIN disciplinary_cases c ON c.id=a.case_id JOIN disciplinary_dc_report_versions v ON v.id=a.report_version_id AND v.case_id=c.id
    LEFT JOIN disciplinary_dc_decisions dc ON dc.report_version_id=v.id AND dc.case_id=c.id JOIN users u ON u.id=a.approver_user_id
    JOIN employees e ON e.id=c.employee_id AND e.company_id=c.company_id JOIN departments d ON d.id=c.department_id
    WHERE c.company_id=:companyId AND (c.assigned_hr_officer_user_id=:officer OR :managerCompany)
    AND (a.action='DECLINED' OR (a.action='APPROVED' AND dc.decision_name='Further Investigation'))`,
    { replacements: scope, type: QueryTypes.SELECT, logging: false },
  );
  res.json(ApiResponse({ data: [...data, ...reviews] }));
});
workspace.post('/:id/close', async (req, res) => {
  const user = req.user!,
    caseId = Number(req.params.id),
    input = parse(z.strictObject({ date: z.iso.date(), comments: memo }), req.body);
  permit(user, 'MANAGE_DISCIPLINARY');
  await db.transaction(async (transaction) => {
    const { row } = await getCase(caseId, user, transaction, true);
    if (row.assigned_hr_officer_user_id !== user.id) throw ApiError.notFound('Case not found.');
    if (!row.approved_at || !['APPROVED', 'PENDING_IMPLEMENTATION'].includes(row.status))
      throw ApiError.conflict('Final approval is required.');
    if (input.date < new Date(row.approved_at).toISOString().slice(0, 10) || input.date > new Date().toISOString().slice(0, 10))
      throw ApiError.validationError('Select a closure date between approval and today.');
    const [outcomes] = await db.query<{ total: number; open: number }>(
      "SELECT COUNT(*) total,SUM(implementation_status NOT IN ('IMPLEMENTED','NOT_APPLICABLE','CANCELLED_THROUGH_AUTHORISED_PROCESS')) AS open FROM disciplinary_employee_outcomes WHERE case_id=:caseId AND company_id=:company",
      { replacements: { caseId, company: row.company_id }, transaction, type: QueryTypes.SELECT },
    );
    if (!outcomes.total || Number(outcomes.open) > 0)
      throw ApiError.conflict('Resolve all approved implementation actions first.');
    await db.query(
      "UPDATE disciplinary_cases SET status='CLOSED',closed_at=:date,closure_comments=:comments,closed_by_user_id=:uid,updated_at=NOW(),updated_by=:uid,record_version=record_version+1 WHERE id=:caseId",
      { replacements: { caseId, ...input, uid: user.id }, transaction, logging: false },
    );
    await DisciplinaryService.timeline(caseId, user.id, 'CASE_CLOSED', transaction);
  });
  res.json(ApiResponse({ data: { status: 'CLOSED' } }));
});
