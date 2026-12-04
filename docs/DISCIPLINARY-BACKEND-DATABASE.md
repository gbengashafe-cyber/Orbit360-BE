# Disciplinary Action backend database design

The initial backend increment is an additive Sequelize migration in [`20261201100000-create-disciplinary-workflow.cjs`](../migrations/20261201100000-create-disciplinary-workflow.cjs).

## Existing master data reused

Disciplinary records reference the existing `companies`, `departments`, `employees` and `users` tables. `employee_id` is the relationship to the employee record. The employee, branch and department values captured in a case are also retained as snapshots where the workflow needs historical display stability. The current backend has no branch master table, so `branch_snapshot` is stored until an approved branch entity is available. No duplicate employee, user, company, department, job-role, permission or branch master data was added.

## Workflow tables

| Table | Purpose |
| --- | --- |
| `disciplinary_cases` | Tenant-scoped case aggregate, employee relationship, initiation data, status and closure data. |
| `disciplinary_case_allegations` | Immutable allegation references and descriptions for a case. |
| `disciplinary_policy_violations` | Alleged policy names, clauses and descriptions linked to allegations. |
| `disciplinary_case_witnesses` | Case witnesses and employee/snapshot identity details. |
| `disciplinary_evidence_attachments` | Original and supplementary evidence metadata. File content remains in the application storage layer. |
| `disciplinary_investigation_reports` | Versioned investigation report headers and completion state. |
| `disciplinary_investigation_findings` | One finding per report and allegation, including outcome and justification. |
| `disciplinary_employee_responses` | Notification, opportunity-to-respond, defence and response details. |
| `disciplinary_investigation_witness_statements` | Versioned investigation interview records. |
| `disciplinary_dc_hearings` | Multiple hearing sessions, scheduling, venue, type and notice data. |
| `disciplinary_dc_committee_members` | Hearing membership with a unique employee per hearing. |
| `disciplinary_dc_hearing_proceedings` | Attendance, proceedings, adjournment and minutes records. |
| `disciplinary_dc_report_versions` | Immutable submitted report snapshots, hashes, versions and correction summaries. |
| `disciplinary_dc_decisions` | Decisions attached to a submitted report version, including custom `Others` descriptions and effective dates. |
| `disciplinary_approval_actions` | Append-only approve, decline and return actions with comments and correction instructions. |
| `disciplinary_sanction_implementation_records` | Responsible party, target/actual dates, implementation state, comments and resolution references. |
| `disciplinary_case_timeline_events` | Append-only workflow history with actor, time and structured payload. |
| `disciplinary_internal_hr_notes` | HR-only notes and optional attachment metadata. |
| `disciplinary_configuration` | Tenant-scoped categories, decisions, descriptions, roles and notification configuration. |
| `disciplinary_sla_configuration` | Tenant-scoped stage targets and calendar/working-day basis. |
| `disciplinary_case_reference_sequences` | Tenant/year counters used for serialized case-reference allocation. |

All workflow tables carry `created_by`, `created_at`, `updated_by`, `updated_at` and `record_version`. Approved report versions and approval actions are represented as append-only records. Ordinary workflow operations do not delete approved case data.

## Case-reference concurrency

The reference sequence is unique by `(company_id, reference_year)`. The service that creates a case must start a transaction, select that row `FOR UPDATE`, allocate `next_number`, increment it, and create the case with the resulting reference before commit. If the row does not exist, the service inserts it and retries after a duplicate-key race. The unique `(company_id, case_reference)` constraint remains the final guard against duplicate references.

## Transaction boundaries

The service layer must pass one Sequelize transaction through case creation, report submission, approval/return, implementation updates and closure. A submission transaction should write the report snapshot, decisions, approval task state and timeline event together. An approval transaction should write the approval action, case state, approved outcome or return state, timeline event and central Notification Center event together. Sanction implementation and closure must use the same transaction for their state, timeline and audit records.

## Monetary and historical data

The additive follow-up migration [`20261201100100-add-disciplinary-financial-fields.cjs`](../migrations/20261201100100-add-disciplinary-financial-fields.cjs) stores confirmed loss, exposure and recovered amounts as `DECIMAL(19,4)`, with a three-character currency field and assessment basis. Conditional initiation/report fields may remain in versioned JSON snapshots until server-side reporting needs dedicated columns. Report versions keep the submitted JSON snapshot and a hash, so later edits create a new version instead of changing the submitted record.

## Notification assessment

The workflow warrants central Notification Center events for case submission to the assigned HR Officer, report submission/resubmission to the authorised HR Manager, approval or decline to the HR Officer, return-for-edit to the assigned HR Officer, and implementation or closure updates where the product rules identify a recipient. These events must use the existing `NotificationService`, registered event schemas and after-commit dispatch. The disciplinary schema deliberately does not create a notification table or feature-specific notification service. Recipient selection, permission checks, tenant scope, privacy filtering and idempotency remain service-layer responsibilities.

## Rollback

The migration `down` removes only the new disciplinary tables, in child-before-parent order. It must only be used against a development or test database after confirming that no disciplinary data needs to be retained. It has not been run against the local database because the schema verification was intended to preserve the new development tables.

## Verification

The migration was applied directly to the configured local `orbit360_dev` database after the normal CLI chain stopped at an older unrelated payroll migration that expected an already-absent `approved_by` column. The new migration was then rerun successfully to verify idempotency. The local database contains 21 new disciplinary tables and the named tenant, reference, version, scope and workflow indexes. The backend TypeScript build passes.

The normal `sequelize-cli db:migrate` chain remains blocked by the pre-existing payroll migration mismatch. No production database was targeted.
