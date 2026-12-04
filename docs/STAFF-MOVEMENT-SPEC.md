# Staff Movement technical specification

Status: Revisions 1–6 are implemented, development-verified and accepted by the product owner on 4 Dec 2026. Production-readiness prerequisites remain separate. See the [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) and [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

> **Final approved workflow (accepted 4 Dec 2026).** Current supervisor initiation for an existing direct report → HR Officer authorization → HR Manager authorization → receiving-supervisor acceptance → receiving-supervisor resumption confirmation → atomic reassignment and completion notifications. The original Phases 1–3 design remains historical where it conflicts with the revised decisions. Final acceptance reused the existing verification record and did not repeat every scenario.

## Confirmed revised requirements (supersede conflicting sections)

**Revised workflow:**
1. The current supervisor initiates for a member of their own team (`employees.supervisor_id`). Drafts are allowed.
2. An HR Officer authorizes.
3. An HR Manager authorizes. This step cannot be bypassed.
4. The receiving supervisor accepts. The status becomes **Awaiting Resumption**, and the employee record is not changed.
5. The receiving supervisor confirms resumption. The system records the actual date, the confirmer and a timestamp.
6. In one transaction, the system updates the department and reporting supervisor, plus other fields only if they are explicitly approved, and preserves history.
7. The request becomes **Completed**.
8. HR and the employee are notified.

**Restrictions:**
- The employee receives no stage notifications or confidential comments.
- Ordinary employees cannot initiate, authorize, accept or confirm.

| Original element | Status |
| --- | --- |
| Five initiation paths, including `EMPLOYEE_VOLUNTARY`, HR_PLANNING and EXECUTIVE_DIRECTED, and HOD-based initiation (original D1) | **Superseded** by supervisor initiation |
| Mandatory configurable stages HR preliminary → current HOD → receiving HOD → HR recommendation → Head of HR, plus executive/financial (original D2) | **Superseded** by the fixed chain HR Officer → HR Manager → receiving supervisor; configuration to be frozen (revision decision D-13) |
| APPROVED → SCHEDULED → COMPLETED by effective-date processing (original D7) | **Superseded** by Awaiting Resumption → confirmed resumption → Completed |
| Outcome notifications to the subject employee at every terminal state | **Superseded:** the employee is notified at completion only |
| Original D1–D9 (Phases 1–3) | Superseded where they conflict with the revised decisions below. Retained: no fabricated organization data (original D4), Recruitment owns requisitions (original D6), central Notification Center (original D8), single role-appropriate entry (original D9). Original D3 cancellation and reversal is replaced by revised D4, D7 and D8. Original D5 letters are deferred (revised D16). |
| Persistence, active-slot constraint, revision concurrency, audit, snapshots, reference format | **Retained and reused** |

### Approved revised decisions D1–D26 (D1–D20 on 29 Nov 2026, D21–D26 on 30 Nov 2026)

These carry the same numbers as the [revision plan §12](STAFF-MOVEMENT-REVISION-PLAN.md) and are distinct from the original Phase 1 D1–D9 below.

| ID | Approved decision |
|---|---|
| D1 | Only the employee's current supervisor can initiate. HR cannot initiate on their behalf. |
| D2 | A receiving supervisor decline returns the request to the initiating supervisor with a mandatory reason. |
| D3 | Corrected and resubmitted requests restart from HR Officer authorization. |
| D4 | The initiating supervisor can cancel before HR Officer authorization; afterwards only the HR Manager can cancel, before completion. |
| D5 | Expected resumption date, actual resumption date and confirmation timestamp are stored separately. |
| D6 | Early resumption requires HR authorization of the revised date; late resumption requires a recorded reason. |
| D7 | If the employee fails to resume, the HR Manager can cancel with a mandatory reason. |
| D8 | Completed movements are reversed through a new authorized Staff Movement request. |
| D9 | Employees receive only the final completion notification and see their updated profile; no Staff Movement module or workflow visibility. |
| D10 | Same-SBU and cross-SBU movements are supported. |
| D11 | Completion updates department, reporting supervisor and the corresponding employee and user-account associations; cross-SBU completion also updates the authoritative SBU/company association where required. |
| D12 | The initiating supervisor and authorized HR are notified when the receiving supervisor accepts. |
| D13 | Legacy configurable approval workflows are frozen and hidden; the mandatory sequential chain applies. |
| D14 | Legacy employee-created drafts are preserved read-only; authorized HR can withdraw them with an audited reason. |
| D15 | One active Staff Movement request per employee. |
| D16 | Movement letters are deferred. |
| D17 | Pending supervisor-level approvals transfer to the new supervisor, who receives appropriate notifications. |
| D18 | Employees with active direct reports cannot complete Staff Movement until their reports are reassigned through an authorized process. |
| D19 | Conflicting employee-record amendments and Staff Movement operations are blocked in both directions. |
| D20 | Group HR access uses explicit permission-based organizational scope, not the HR user's own SBU or role title. |
| D21 | Only employees with authoritative supervisory eligibility can be receiving supervisors; a login alone is not enough. The mechanism must support newly appointed supervisors without direct reports. |
| D22 | Cross-SBU movements may be initiated and authorized at any time; completion must occur at a payroll-safe effective date. No mid-period split or proration. |
| D23 | SBUs are sister companies in one group, each with its own employees. Cross-SBU movement is an internal transfer, not termination and rehire. Identical statutory or legal-employer arrangements are not assumed. |
| D24 | The HR Manager explicitly confirms destination payroll readiness (audited) before a cross-SBU movement can complete; readiness is revalidated at completion. |
| D25 | Each SBU generates and manages payroll independently; one SBU's generation never depends on another's. Historical payroll keeps its original SBU. Group access stays permission-based. |
| D26 | Payroll eligibility follows the authoritative employee SBU automatically after any authorized SBU change (Staff Movement or Employee Management), with no manual membership lists, preserved history, salary, loans and deductions, no duplicate or missed pay, and HR notified (delivery in Rev 5). |

Revision 2 (backend initiation and HR authorization) is recorded in [STAFF-MOVEMENT-REVISION-2.md](STAFF-MOVEMENT-REVISION-2.md). Revision 3 (acceptance, resumption, completion and payroll safety) is recorded in [STAFF-MOVEMENT-REVISION-3.md](STAFF-MOVEMENT-REVISION-3.md); the Codex handover is [STAFF-MOVEMENT-CODEX-HANDOVER.md](STAFF-MOVEMENT-CODEX-HANDOVER.md).

## Current implementation

The local foundation contains the eight approved categories, organization references, positions, effective-dated headcounts, workflow versions and stages, requests, assignment snapshots and decisions. Headcount validation remains manual because employees lack authoritative position links. The existing Staff Movement notification category supports preferences. Phase 1 configuration changes do not dispatch employee notifications.

### Configuration and authority

The configuration router is mounted under `/api/v1/staff-movement/configuration`. Every operation authenticates the account and checks the current job-role permission `MANAGE_STAFF_MOVEMENT_CONFIGURATION`, active account and unique eligible employee mapping in its transaction. New workflows belong to the manager's company. Department and company records are scoped on reads and writes. Global reference category changes and maintenance of legacy shared workflows require an administrator who also holds the permission. No grants are seeded.

Managers can maintain reference data, positions and headcount periods, create, publish and retire workflow versions, and list, create or revoke HOD assignments, approver assignments and delegations. HOD scope follows the assigned department. HR, Head of HR, executive and financial assignments can cover a department or its company. An explicit department and fixed date range narrow each delegation. It binds to a specific principal assignment. Prior unbound delegations require reissue after eligibility review. Assignment replacement cannot revive an old delegation. Application writes serialize conflicting assignment periods on the department or company. Acting authority is rechecked against the persisted stage, employee/account eligibility, source assignment, current permission and Lagos business date. HOD and HR use review permission. Head of HR, executive and financial authorities use approval permission. Maker and subject exclusions apply to both principal and acting delegate.

### Persistence boundaries

Configuration writes, including implicit retirement during publication, append an event to `sm_audit_events` in the same transaction. Events identify the actor, action, resource, record, time and relevant changed fields. Settings content is excluded from the change log. The router has no audit mutation operation. Sequelize guards reject normal updates, upserts and deletes of protected history. Database administrators with direct SQL access remain outside this application boundary.

Published versions retain settings and ordered stages. Configuration changes create a new version under a workflow lock. Requests pin the original version, including after retirement. Stage additions require a locked, unreferenced draft. Versions, stages and snapshots are protected against ordinary model mutations.

The internal transition service locks the request, checks its revision and allowed edge, and writes the new revision and audit atomically. Draft withdrawal requires the eligible maker. Review return, rejection and clarification require an allowed source state, the pinned stage and its stored departmental snapshot. Edges requiring submission, positive approval, additional-stage selection, contextual resumption or implementation evidence remain closed pending their workflow phase. The API exposes configuration only.

### Active-request constraint and migration recovery

InnoDB enforces one active request per employee through the unique index `sm_request_employee_active_slot_uq (employee_id, active_slot)`. The virtual `TINYINT` column derives from the persisted status. COMPLETED, REJECTED, WITHDRAWN and CANCELLED produce NULL, permitting multiple terminal records. Every other state produces 1, including draft, returned, clarification and implementation failure. Inserts and status updates maintain the index inside the writer's transaction. Request and transition code continue to write their existing fields.

Local MySQL Community Server 26.10.0 rejected the original BEFORE triggers under its binary-logging policy. This left an ordinary nullable helper and unique index without a reliable writer. The revised migration uses ordinary schema privileges. It requires InnoDB, indexed virtual generated columns, and the MySQL 8-era information_schema metadata used for validation (including index visibility and view-table dependencies). Local 26.10.0 was exercised; verify other server releases and database variants on an isolated copy before deployment.

**Recovery for an unrecorded migration.** Confirm target and journal, pause request writes, capture the table definition and data, and inspect triggers, dependent objects and duplicates grouped by employee across nonterminal rows. Unexpected definitions, dependencies and conflicting records require review. Run `sequelize-cli db:migrate --env development --name 20261126161000-staff-movement-active-request-constraint.cjs` against the approved local target. The migration verifies the generated expression and unique index before dropping the known partial index and column. It recognizes clean, partial and interrupted installations. After interruption, recheck metadata and rerun by name. Automatic down is blocked because removing the index would remove the guarantee; any reversal requires stopped writers and a reviewed replacement or restore.

**Already-applied trigger version.** Sequelize skips a recorded filename. Use a separate reviewed forward migration in that environment: back up, quiesce writers, inspect actual trigger definitions and dependencies, establish and verify the new generated key, then retire the verified legacy triggers before removing their column. Preserve the existing journal entry. No global settings or grants are part of this recovery.

The local pre-recovery table was empty. Its verified recovery SQL captures the complete definition, including unrelated keys. Sequelize applied the revised migration by name after the authority/audit migration. Development and deployment databases maintain independent journals.

### Phase 3 portal

The shared Staff Movement entry opens personal or HR views. The incoming list selects requests for the employee made by another actor. Review, correction and cancellation controls use the request's current permitted actions. The Authorization Center links to the assigned movement queue, and Notification Center movement links reopen the authorized request. The configuration tab uses the existing management APIs. See the [Phase 3 screens, verification and operational setup](STAFF-MOVEMENT-PHASE-3.md).

### Phase 2 request lifecycle

The authenticated request collection supports drafts, personal requests and assigned queues. Each command requires the current revision. Submission pins the workflow, captures both assignments and allocates the reference from the unique request ID. Separate HR appointments support independent review of HR-initiated requests. An objection returns to HR for escalation to an independent Head of HR. Override and post-approval cancellation require recorded reasons. Published executive and financial stages may use explicit request flags. Unsupported predicates block submission. The approved outcome reserves the employee's active slot. Payroll and employee assignment changes belong to later execution.

### Phase 1 acceptance on local development

| Foundation criterion | Verification |
| --- | --- |
| Persistence and organizational configuration | MySQL table, relationship, category and workflow-version tests passed. Headcount retains its documented manual-verification outcome. |
| Configuration access, scoped authority and audit | Mounted-route authentication and permission tests passed. A database-backed service fixture exercised all six authorities, eligibility, revocation, maker/checker exclusions and transactional audit rollback. |
| Historical configuration and state guards | A request retained its pinned version and stages after replacement. Invalid and stale transitions and historical mutations were rejected. Real state and slot writes rolled back together on injected audit failure. |
| Active-request integrity and migration | Seven live MySQL tests covered same-employee claim and release under commit and rollback, different employees, all 17 approved states, terminal history and direct SQL. Seven more exercised clean and partial installations, interrupted DDL, repeat application and rejection of drift or duplicate data. The four contested cases used separate connections and observed the competing statement on the server before releasing the holder. |
| Notification category | Existing preference and API tests passed in the backend suite. The frontend label is present and six frontend notification regressions passed. Movement workflow dispatch belongs to later phases. |

All 27 focused tests, all 193 backend tests, TypeScript and both Git diff checks passed. The focused suite includes pure state and mocked handler/identity tests. The concurrency and migration results above come from InnoDB. An early different-employee test timed out when it held a transaction open until a reused-key insert finished. Fresh-key transactions held independent slots concurrently; transactions on reused keys both committed when the holder could finish independently. Callers should keep transactions short and avoid making a commit depend on a competing insert.

## Approved decisions D1–D9

D1: explicit scoped HOD and delegated assignments; HOD is distinct from supervisor, delegation is time-bound and cannot elevate authority. D2: movement-owned, versioned configurable approval workflow integrated with Authorization Center; HOD initiator's appropriate endorsement is captured on submission. D3: controlled objections, amendments, exceptions, clearance, reversal and cancellation, with audit. D4: reuse authoritative organization data; missing headcount or positions require documented manual verification rather than a false automated pass. D5: protected letters; acknowledgement and consent are separate; approved templates and signatories required. D6: new-staff and replacement requisitions belong to Recruitment, not movement of existing employees. D7: future durable automatic effective-date processing, Africa/Lagos midnight, UTC audit, mandatory readiness and idempotent recovery. D8: central Notification Center category and configurable reminders; event integrations occur with their workflow phase. D9: a single role-appropriate navigation entry per portal, contextual tabs, and no placeholder routes.

## Boundaries and domain

Phase 1 establishes configuration and domain foundations; it does not expose submission or decisions, mutate employee records, generate letters, schedule jobs, perform payroll/access changes or implement dashboards, requisitions or reports. Eight stable categories: INTERDEPARTMENTAL_TRANSFER, INTERBRANCH_TRANSFER, LOCATION_TRANSFER, JOB_ROTATION, REDEPLOYMENT, SECONDMENT, PROMOTION_RELATED and INTRAGROUP_TRANSFER. Inactive categories remain valid historically; execution remains unavailable in Phase 1.

The domain needs movement requests linked to employee, category, initiator and immutable configuration version, containing current and proposed assignment snapshots, effective dates, status and version. Configuration versions own ordered stages with authority and scope, stakeholder requirements and conditional rules. Departmental assignment links department and eligible employee; delegation links an authorized principal and delegate, scope and validity. Append-only audit events record actor, action, record, UTC time and minimal safe changes. Letters, acknowledgements, consent, clearances, execution attempts and effective-dated assignment history are later-phase relationships; no speculative implementation implies they exist.

## Workflow and authorization contract

The routine ordered stages are HR preliminary validation, current HOD, receiving HOD, HR final recommendation, Head of HR and conditional executive/financial approval. Employee, HR or appropriately assigned HOD may initiate according to D1; only the assigned eligible stage actor may decide, and the initiator cannot independently final-approve. Submitted HOD endorsements count only for their own applicable department. Reviewers are resolved from persisted scope and validity, never titles or supervisor inference. Validate current permissions and active employee/user eligibility on each action. Delegations cannot exceed principal authority, scope or validity and are revoked when authority ceases. A single-approver slot cannot have overlapping assignments; conflicts fail closed.

| From | Allowed next state / condition |
| --- | --- |
| DRAFT | SUBMITTED on validated submission; WITHDRAWN by permitted maker |
| SUBMITTED | PENDING_HR_VALIDATION |
| PENDING_HR_VALIDATION | PENDING_CURRENT_HOD, RETURNED, REJECTED |
| PENDING_CURRENT_HOD | PENDING_RECEIVING_HOD after endorsement/conditional release; RETURNED or escalation after objection |
| PENDING_RECEIVING_HOD | PENDING_FINAL_HR_REVIEW, RETURNED, REJECTED |
| PENDING_FINAL_HR_REVIEW | PENDING_FINAL_APPROVAL, RETURNED |
| PENDING_FINAL_APPROVAL | PENDING_ADDITIONAL_APPROVAL if configured; APPROVED; RETURNED, CLARIFICATION or REJECTED |
| PENDING_ADDITIONAL_APPROVAL | APPROVED, RETURNED, CLARIFICATION or REJECTED |
| RETURNED / CLARIFICATION | resume the authorized prior stage after correction; material amendment renews affected approvals |
| APPROVED | SCHEDULED only after independent acknowledgement/consent and mandatory clearance gates are satisfied; CANCELLED only by authorized audited action |
| SCHEDULED | COMPLETED on successful eligible execution; IMPLEMENTATION_FAILED on failure; CANCELLED by authorized action |
| IMPLEMENTATION_FAILED | SCHEDULED after authorized recovery or COMPLETED after idempotent retry |
| COMPLETED | no destructive edit; authorized linked reversal request instead |

These are intended transition guards; Phase 1 does not expose workflow endpoints. Overdue escalation never grants approval. Separate acknowledgement, consent, clearance and exception records avoid conflating readiness with request status. Configuration changes produce a new immutable version; submitted requests keep their exact snapshot. Validation must prevent missing mandatory stages, contradictory conditions, missing authority, ambiguous approvers and maker-checker bypass. Active request conflict and activation/assignment races require database constraints or locking, not only read-before-write.

## Organization, documents and execution

Reuse Company, Department, JobRole, Employee and supervisor association; designation is not an approved position, and company is not automatically a legal employer or branch. Model necessary location, grade, legal entity, cost centre, approved position and headcount only when needed; absent authoritative data requires recorded HR manual validation. No fabricated organizational records. Secure letter storage requires authenticated per-employee/participant authorization and versioned approved template/signatory; the current static document URL is unsuitable for confidential letters. Acknowledgement does not constitute consent.

Future execution is eligible from midnight Africa/Lagos on the effective date, with UTC timestamps. It must use durable recoverable processing, transactional row locks/version checks and idempotency, revalidate readiness and stale assignments, preserve prior and new history, record failures, and require separately authorized payroll and access changes. Backdating requires an authorized exception. Temporary expiry triggers review and authorized return, never silent reversal. Holidays are not currently provided; reminder business days are Monday–Friday excluding weekends, with holidays excluded only once an approved calendar exists.

## Notifications

Staff Movement uses the central registry and preferences, not a separate notification system. Proposed event/recipient matrix: submission → assigned HR; validation → current HOD; release → receiving HOD; departmental reviews → HR; final recommendation → Head of HR; additional approval → assigned executive/financial approver; approval → employee and relevant HODs; letter → employee; clearance → assigned stakeholders; effective-date reminders → employee, HR and HODs; overdue → assigned approver and escalation authority; completion → authorized stakeholders; temporary expiry → HR and HODs. Messages must be minimal and exclude compensation, reasons and private comments. Each transactional event dispatches after commit with occurrence-aware per-recipient dedupe, existing preference/polling and safe destination checks. Reminders default to approval 2 business days, escalation 5 business days, effective date 7/1 days, clearance 3/1 days, expiry 14/3 days. No events are sent in Phase 1.

## API and UI contracts

Phase 1 configuration APIs must require authentication plus narrowly scoped management permission and validate inputs, organization scope and acting authority server-side; expose categories, versioned approval configuration, departmental HOD and scoped delegation, and any actually introduced organizational data. No request submission or decision endpoints in this phase. Use existing API response/error, validators and Swagger conventions. A later employee-scoped API must enforce ownership; reviewer APIs verify assigned stage and current authority. Later frontend uses one role-aware Staff Movement landing entry with contextual tabs, Authorization Center integration, existing responsive navigation and `DESIGN.md` components; no empty routes.

## Phases and acceptance

1. Foundation: coherent persistence, configuration validation/versioning, authorization and audit, category integration, focused tests and migrations. No workflow claims until verified.
2. Implement request lifecycle and assigned reviews, maker-checker, optimistic conflict checks, scoped Authorization Center and stage notifications. Verify all initiating roles, refusals, objections, concurrent decisions and privacy.
3. Protected letters, separate consent/acknowledgement and clearance, notifications and exception controls. Verify access and revocation.
4. Durable scheduled execution, immutable history, temporary expiry and reversal, idempotent recovery and stale-data handling; verify real database concurrency and restart recovery.
5. Reports and approved integrations; KPI/performance/appraisal remain deferred, including the existing performance authorization blocker.

Testing must cover permissions, category and workflow configuration, historical versions, assignment/delegation expiry and scope, maker-checker, state validation, audit, real MySQL constraints and concurrency, preferences and existing notification behaviour. Do not treat mocks as database concurrency evidence. Required external inputs include authoritative organization/position data, approver assignments, approved templates, signatories, consent policy, operating schedule and eventual holiday calendar.

### Portal draft lifecycle and organizational choices

An authorized maker may save a draft using the employee and initiation path. Receiving HOD initiation also requires the receiving department for authorization. Category, proposed assignment, date and workflow version may remain unset. Drafts reserve the active slot, have a revision and saved step, and appear in the maker's Drafts tab. Draft saves do not send approval notifications or increase submitted totals. Discard records an audited withdrawal and releases the slot.

Submission validates the complete form and resolves exactly one applicable published workflow inside the transaction. Missing or conflicting versions block submission and preserve the draft. A successfully submitted request retains its pinned workflow and assignment snapshots. Positions depend on department and designation. Managers come from eligible employees in the authorized company, excluding the subject. Branch and cost-centre ownership is company-wide in the current schema. Missing assignment and headcount evidence requires HR verification. Confidential attachments and protected letters require request-authorized storage and delivery before enablement.
