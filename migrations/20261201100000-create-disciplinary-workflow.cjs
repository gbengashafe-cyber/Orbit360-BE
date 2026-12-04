/* global module */
'use strict';

/*
 * Additive schema for the Disciplinary Action workflow.
 * The workflow uses existing employees, users, companies and departments.
 * No existing table is changed by this migration.
 */
const TABLES = [
  'disciplinary_case_allegations',
  'disciplinary_policy_violations',
  'disciplinary_case_witnesses',
  'disciplinary_evidence_attachments',
  'disciplinary_investigation_reports',
  'disciplinary_investigation_findings',
  'disciplinary_employee_responses',
  'disciplinary_investigation_witness_statements',
  'disciplinary_dc_hearings',
  'disciplinary_dc_committee_members',
  'disciplinary_dc_hearing_proceedings',
  'disciplinary_dc_report_versions',
  'disciplinary_dc_decisions',
  'disciplinary_approval_actions',
  'disciplinary_sanction_implementation_records',
  'disciplinary_case_timeline_events',
  'disciplinary_internal_hr_notes',
  'disciplinary_configuration',
  'disciplinary_sla_configuration',
  'disciplinary_case_reference_sequences',
  'disciplinary_cases',
];

// Existing Orbit360 master-data primary keys use INTEGER. Use the same type for
// all workflow keys so MySQL foreign-key compatibility is preserved.
const id = (Sequelize) => ({ type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false });
const fk = (Sequelize, table, allowNull = true) => ({
  type: Sequelize.INTEGER,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: allowNull ? 'SET NULL' : 'RESTRICT',
});
const common = (Sequelize) => ({
  created_by: fk(Sequelize, 'users', false),
  created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
  updated_by: fk(Sequelize, 'users'),
  updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
  record_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
});

const caseForeignKey = (Sequelize, allowNull = false) => fk(Sequelize, 'disciplinary_cases', allowNull);

async function tableExists(queryInterface, table) {
  return queryInterface.tableExists(table);
}

async function addIndexIfMissing(queryInterface, table, fields, name, options = {}) {
  const indexes = await queryInterface.showIndex(table);
  if (!indexes.some((index) => index.name === name)) await queryInterface.addIndex(table, fields, { name, ...options });
}

async function addForeignKeyIfMissing(queryInterface, table, fields, name, references, onDelete = 'RESTRICT') {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND CONSTRAINT_NAME = :name`,
    { replacements: { table, name } },
  );
  if (!rows.length) {
    await queryInterface.addConstraint(table, {
      fields,
      type: 'foreign key',
      name,
      references,
      onUpdate: 'CASCADE',
      onDelete,
    });
  }
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      if (!(await tableExists(queryInterface, 'disciplinary_cases'))) {
        await queryInterface.createTable(
          'disciplinary_cases',
          {
            id: id(Sequelize),
            company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
            department_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'departments', key: 'id' } },
            employee_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'employees', key: 'id' } },
            initiated_by_user_id: fk(Sequelize, 'users', false),
            assigned_hr_officer_user_id: fk(Sequelize, 'users'),
            case_reference: { type: Sequelize.STRING(40), allowNull: false },
            reference_year: { type: Sequelize.INTEGER, allowNull: false },
            status: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'DRAFT' },
            branch_snapshot: { type: Sequelize.STRING(150), allowNull: true },
            initiating_department_snapshot: { type: Sequelize.STRING(150), allowNull: true },
            employee_snapshot: { type: Sequelize.JSON, allowNull: false },
            incident_date: { type: Sequelize.DATEONLY, allowNull: true },
            incident_time: { type: Sequelize.TIME, allowNull: true },
            incident_location: { type: Sequelize.STRING(255), allowNull: true },
            incident_title: { type: Sequelize.STRING(255), allowNull: true },
            incident_description: { type: Sequelize.TEXT, allowNull: true },
            misconduct_category: { type: Sequelize.STRING(150), allowNull: true },
            misconduct_subcategory: { type: Sequelize.STRING(150), allowNull: true },
            preliminary_severity: { type: Sequelize.STRING(60), allowNull: true },
            discovered_date: { type: Sequelize.DATEONLY, allowNull: true },
            submitted_at: { type: Sequelize.DATE, allowNull: true },
            approved_at: { type: Sequelize.DATE, allowNull: true },
            closed_at: { type: Sequelize.DATE, allowNull: true },
            closed_by_user_id: fk(Sequelize, 'users'),
            closure_comments: { type: Sequelize.TEXT, allowNull: true },
            created_by: fk(Sequelize, 'users', false),
            created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
            updated_by: fk(Sequelize, 'users'),
            updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
            record_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          },
          { transaction, charset: 'utf8mb4', collate: 'utf8mb4_general_ci' },
        );
      }

      const childTables = {
        disciplinary_case_allegations: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          allegation_reference: { type: Sequelize.STRING(40), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: false },
          status: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'OPEN' },
          ...common(Sequelize),
        },
        disciplinary_policy_violations: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          allegation_id: fk(Sequelize, 'disciplinary_case_allegations'),
          policy_name: { type: Sequelize.STRING(255), allowNull: false },
          policy_reference: { type: Sequelize.STRING(100), allowNull: true },
          policy_clause: { type: Sequelize.STRING(255), allowNull: true },
          description: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_case_witnesses: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          employee_id: fk(Sequelize, 'employees'),
          witness_name: { type: Sequelize.STRING(255), allowNull: false },
          employee_id_snapshot: { type: Sequelize.STRING(100), allowNull: true },
          department_snapshot: { type: Sequelize.STRING(150), allowNull: true },
          designation_snapshot: { type: Sequelize.STRING(150), allowNull: true },
          contact_information: { type: Sequelize.TEXT, allowNull: true },
          statement_summary: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_evidence_attachments: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          uploaded_by_user_id: fk(Sequelize, 'users', false),
          file_name: { type: Sequelize.STRING(255), allowNull: false },
          mime_type: { type: Sequelize.STRING(150), allowNull: false },
          storage_key: { type: Sequelize.STRING(500), allowNull: false },
          file_size_bytes: { type: Sequelize.BIGINT, allowNull: false },
          evidence_category: { type: Sequelize.STRING(100), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          is_original_submission: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          ...common(Sequelize),
        },
        disciplinary_investigation_reports: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          version: { type: Sequelize.INTEGER, allowNull: false },
          status: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'DRAFT' },
          start_date: { type: Sequelize.DATEONLY, allowNull: true },
          completion_date: { type: Sequelize.DATEONLY, allowNull: true },
          lead_investigator_user_id: fk(Sequelize, 'users'),
          investigation_team: { type: Sequelize.JSON, allowNull: true },
          scope: { type: Sequelize.TEXT, allowNull: true },
          methodology: { type: Sequelize.TEXT, allowNull: true },
          summary: { type: Sequelize.TEXT, allowNull: true },
          employee_response_status: { type: Sequelize.STRING(30), allowNull: true },
          response_due_date: { type: Sequelize.DATEONLY, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_investigation_findings: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          report_id: fk(Sequelize, 'disciplinary_investigation_reports', false),
          allegation_id: fk(Sequelize, 'disciplinary_case_allegations', false),
          evidence_considered: { type: Sequelize.JSON, allowNull: true },
          employee_response: { type: Sequelize.TEXT, allowNull: true },
          established_facts: { type: Sequelize.TEXT, allowNull: true },
          disputed_facts: { type: Sequelize.TEXT, allowNull: true },
          findings: { type: Sequelize.TEXT, allowNull: true },
          outcome: { type: Sequelize.STRING(50), allowNull: false },
          justification: { type: Sequelize.TEXT, allowNull: false },
          ...common(Sequelize),
        },
        disciplinary_employee_responses: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          report_id: fk(Sequelize, 'disciplinary_investigation_reports'),
          notified_status: { type: Sequelize.STRING(30), allowNull: true },
          notified_at: { type: Sequelize.DATEONLY, allowNull: true },
          attended_status: { type: Sequelize.STRING(30), allowNull: true },
          opportunity_status: { type: Sequelize.STRING(30), allowNull: true },
          written_response: { type: Sequelize.TEXT, allowNull: true },
          verbal_defence: { type: Sequelize.TEXT, allowNull: true },
          explanation: { type: Sequelize.TEXT, allowNull: true },
          additional_comments: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_investigation_witness_statements: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          report_id: fk(Sequelize, 'disciplinary_investigation_reports', false),
          witness_id: fk(Sequelize, 'disciplinary_case_witnesses'),
          interview_date: { type: Sequelize.DATEONLY, allowNull: true },
          statement: { type: Sequelize.TEXT, allowNull: false },
          relevant_evidence: { type: Sequelize.TEXT, allowNull: true },
          investigator_observations: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_dc_hearings: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          hearing_reference: { type: Sequelize.STRING(60), allowNull: false },
          status: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'DRAFT' },
          hearing_date: { type: Sequelize.DATEONLY, allowNull: true },
          hearing_time: { type: Sequelize.TIME, allowNull: true },
          venue: { type: Sequelize.STRING(255), allowNull: true },
          hearing_type: { type: Sequelize.STRING(20), allowNull: true },
          virtual_link: { type: Sequelize.STRING(500), allowNull: true },
          expected_duration_minutes: { type: Sequelize.INTEGER, allowNull: true },
          purpose: { type: Sequelize.TEXT, allowNull: true },
          notice_json: { type: Sequelize.JSON, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_dc_committee_members: {
          id: id(Sequelize),
          hearing_id: fk(Sequelize, 'disciplinary_dc_hearings', false),
          employee_id: fk(Sequelize, 'employees', false),
          member_role: { type: Sequelize.STRING(40), allowNull: false },
          ...common(Sequelize),
        },
        disciplinary_dc_hearing_proceedings: {
          id: id(Sequelize),
          hearing_id: fk(Sequelize, 'disciplinary_dc_hearings', false),
          actual_hearing_date: { type: Sequelize.DATEONLY, allowNull: true },
          attendance: { type: Sequelize.TEXT, allowNull: true },
          employee_attendance_status: { type: Sequelize.STRING(30), allowNull: true },
          committee_attendance: { type: Sequelize.TEXT, allowNull: true },
          proceedings: { type: Sequelize.TEXT, allowNull: true },
          adjournment_reason: { type: Sequelize.TEXT, allowNull: true },
          next_hearing_date: { type: Sequelize.DATEONLY, allowNull: true },
          minutes: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_dc_report_versions: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          version: { type: Sequelize.INTEGER, allowNull: false },
          report_status: { type: Sequelize.STRING(40), allowNull: false },
          submitted_by_user_id: fk(Sequelize, 'users'),
          submitted_at: { type: Sequelize.DATE, allowNull: true },
          snapshot_json: { type: Sequelize.JSON, allowNull: false },
          snapshot_hash: { type: Sequelize.STRING(128), allowNull: false },
          correction_summary: { type: Sequelize.TEXT, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_dc_decisions: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          report_version_id: fk(Sequelize, 'disciplinary_dc_report_versions', false),
          allegation_id: fk(Sequelize, 'disciplinary_case_allegations'),
          decision_name: { type: Sequelize.STRING(150), allowNull: false },
          decision_code: { type: Sequelize.STRING(80), allowNull: true },
          description: { type: Sequelize.TEXT, allowNull: true },
          custom_description: { type: Sequelize.TEXT, allowNull: true },
          decision_fields_json: { type: Sequelize.JSON, allowNull: true },
          effective_date: { type: Sequelize.DATEONLY, allowNull: true },
          is_final_outcome: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          requires_implementation: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          ...common(Sequelize),
        },
        disciplinary_approval_actions: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          report_version_id: fk(Sequelize, 'disciplinary_dc_report_versions', false),
          approver_user_id: fk(Sequelize, 'users', false),
          action: { type: Sequelize.STRING(30), allowNull: false },
          comments: { type: Sequelize.TEXT, allowNull: true },
          correction_sections_json: { type: Sequelize.JSON, allowNull: true },
          correction_instructions: { type: Sequelize.TEXT, allowNull: true },
          action_at: { type: Sequelize.DATE, allowNull: false },
          ...common(Sequelize),
        },
        disciplinary_sanction_implementation_records: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          decision_id: fk(Sequelize, 'disciplinary_dc_decisions', false),
          responsible_user_id: fk(Sequelize, 'users'),
          responsible_department_id: fk(Sequelize, 'departments'),
          target_date: { type: Sequelize.DATEONLY, allowNull: true },
          actual_date: { type: Sequelize.DATEONLY, allowNull: true },
          status: { type: Sequelize.STRING(50), allowNull: false, defaultValue: 'NOT_STARTED' },
          comments: { type: Sequelize.TEXT, allowNull: true },
          resolution_reference: { type: Sequelize.STRING(150), allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_case_timeline_events: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          event_type: { type: Sequelize.STRING(60), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          actor_user_id: fk(Sequelize, 'users'),
          event_at: { type: Sequelize.DATE, allowNull: false },
          payload_json: { type: Sequelize.JSON, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_internal_hr_notes: {
          id: id(Sequelize),
          case_id: caseForeignKey(Sequelize),
          author_user_id: fk(Sequelize, 'users', false),
          note: { type: Sequelize.TEXT, allowNull: false },
          attachment_json: { type: Sequelize.JSON, allowNull: true },
          ...common(Sequelize),
        },
        disciplinary_configuration: {
          id: id(Sequelize),
          company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
          config_group: { type: Sequelize.STRING(80), allowNull: false },
          config_key: { type: Sequelize.STRING(120), allowNull: false },
          config_value_json: { type: Sequelize.JSON, allowNull: false },
          is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          display_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          ...common(Sequelize),
        },
        disciplinary_sla_configuration: {
          id: id(Sequelize),
          company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
          workflow_stage: { type: Sequelize.STRING(80), allowNull: false },
          target_days: { type: Sequelize.INTEGER, allowNull: false },
          day_basis: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'CALENDAR' },
          is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          ...common(Sequelize),
        },
        disciplinary_case_reference_sequences: {
          id: id(Sequelize),
          company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
          reference_year: { type: Sequelize.INTEGER, allowNull: false },
          next_number: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          ...common(Sequelize),
        },
      };

      for (const [table, definition] of Object.entries(childTables)) {
        if (!(await tableExists(queryInterface, table)))
          await queryInterface.createTable(table, definition, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_general_ci' });
      }

      await addForeignKeyIfMissing(queryInterface, 'disciplinary_cases', ['department_id'], 'disciplinary_cases_department_fk', {
        table: 'departments',
        field: 'id',
      });

      const indexes = [
        ['disciplinary_cases', ['company_id', 'case_reference'], 'disciplinary_cases_company_reference_unique', { unique: true }],
        ['disciplinary_cases', ['company_id', 'status', 'department_id'], 'disciplinary_cases_scope_status_idx'],
        ['disciplinary_cases', ['employee_id', 'created_at'], 'disciplinary_cases_employee_created_idx'],
        [
          'disciplinary_case_reference_sequences',
          ['company_id', 'reference_year'],
          'disciplinary_case_sequences_company_year_unique',
          { unique: true },
        ],
        [
          'disciplinary_case_allegations',
          ['case_id', 'allegation_reference'],
          'disciplinary_allegations_case_ref_unique',
          { unique: true },
        ],
        ['disciplinary_policy_violations', ['case_id'], 'disciplinary_policy_violations_case_idx'],
        ['disciplinary_evidence_attachments', ['case_id', 'is_original_submission'], 'disciplinary_evidence_case_original_idx'],
        [
          'disciplinary_investigation_reports',
          ['case_id', 'version'],
          'disciplinary_investigation_reports_case_version_unique',
          { unique: true },
        ],
        [
          'disciplinary_investigation_findings',
          ['report_id', 'allegation_id'],
          'disciplinary_findings_report_allegation_unique',
          { unique: true },
        ],
        [
          'disciplinary_dc_hearings',
          ['case_id', 'hearing_reference'],
          'disciplinary_hearings_case_reference_unique',
          { unique: true },
        ],
        [
          'disciplinary_dc_committee_members',
          ['hearing_id', 'employee_id'],
          'disciplinary_committee_member_unique',
          { unique: true },
        ],
        [
          'disciplinary_dc_report_versions',
          ['case_id', 'version'],
          'disciplinary_report_versions_case_version_unique',
          { unique: true },
        ],
        ['disciplinary_dc_report_versions', ['case_id', 'report_status'], 'disciplinary_report_versions_status_idx'],
        ['disciplinary_dc_decisions', ['report_version_id'], 'disciplinary_decisions_report_idx'],
        [
          'disciplinary_approval_actions',
          ['case_id', 'report_version_id', 'action_at'],
          'disciplinary_approval_actions_version_idx',
        ],
        ['disciplinary_sanction_implementation_records', ['case_id', 'status'], 'disciplinary_implementation_case_status_idx'],
        ['disciplinary_case_timeline_events', ['case_id', 'event_at', 'id'], 'disciplinary_timeline_case_event_idx'],
        [
          'disciplinary_configuration',
          ['company_id', 'config_group', 'config_key'],
          'disciplinary_configuration_key_unique',
          { unique: true },
        ],
        ['disciplinary_sla_configuration', ['company_id', 'workflow_stage'], 'disciplinary_sla_stage_unique', { unique: true }],
      ];
      for (const [table, fields, name, options] of indexes)
        if (await tableExists(queryInterface, table)) await addIndexIfMissing(queryInterface, table, fields, name, options);

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      for (const table of TABLES)
        if (await tableExists(queryInterface, table)) await queryInterface.dropTable(table, { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
