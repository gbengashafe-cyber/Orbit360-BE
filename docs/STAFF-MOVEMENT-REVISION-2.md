# Staff Movement Revision 2: backend permissions, supervisor initiation and HR authorization

**Branch:** `amelia/phase-2` (backend). **Prepared:** 29 Nov 2026. **Status:** implemented and verified on local MySQL; see §14. Staff Movement is not complete.

Related: [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) (approved decisions D1–D20 in §12), [specification](STAFF-MOVEMENT-SPEC.md), [Phase 3 record](STAFF-MOVEMENT-PHASE-3.md), [notification standard](NOTIFICATIONS.md).

## 1. Scope

Revision 2 delivers the backend for the first half of the revised workflow:

> Current supervisor creates a draft → submits → HR Officer authorizes → HR Manager authorizes → **`PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE`**.

**In scope:**
1. Supervisor-only initiation based on `employees.supervisor_id`.
2. Relationship-based employee eligibility, rechecked on every operation.
3. Draft creation, persistence, saved step, retrieval, editing, discard and submission.
4. Same-SBU and cross-SBU destination validation (SBU, department, receiving supervisor).
5. HR Officer and HR Manager authorization, with explicit organizational scope and separation of duties.
6. Handoff to the designated receiving supervisor.
7. Return, correction and resubmission, restarting at HR Officer authorization.
8. Cancellation and discard rules.
9. Role-scoped list, detail, count and option APIs.
10. Legacy workflow freeze, legacy record read-only rule and audited HR withdrawal of legacy drafts.
11. Bidirectional conflict guard between submitted movements and employee-record amendments.
12. Tests against local MySQL.

**Out of scope (later revisions):** receiving supervisor acceptance and decline, Awaiting Resumption, resumption dates and confirmation, employee and user-account reassignment, payroll changes, employment history, direct-report and pending-approval reassignment (Revision 3); the frontend (Revision 4); notification dispatch for the revised stages (Revision 5); movement letters (D16).

**No employee department, SBU or supervisor assignment changes in Revision 2.**

## 2. Approved decisions applied

| Decision | Revision 2 behaviour |
|---|---|
| D1 | Only the subject's current supervisor (live `employees.supervisor_id`) may create, edit or submit. HR permissions give no exception. An HR user who is a current supervisor is evaluated by the same rule. |
| D3 | `RESUBMIT` always enters `PENDING_HR_OFFICER_AUTHORIZATION` and starts a new approval cycle. Earlier decisions stay as history and do not count. |
| D4 | The initiator can cancel while no HR Officer authorization exists on the request (any cycle). After one exists, only an in-scope HR Manager can cancel, before completion. A reason is mandatory for every cancellation. |
| D5 | The expected resumption date is captured at initiation and stored in `sm_requests.effective_date`. Actual date and confirmation timestamp are Revision 3. |
| D9 | Employees have no Staff Movement list, detail, initiation, decision or count access, including for their own movement. |
| D10 | Same-SBU and cross-SBU requests can be initiated, submitted and authorized. Completion is not part of this revision. |
| D13 | Legacy workflow, version, HOD, approver and delegation **creation and activation** endpoints are frozen. History stays readable. New requests do not use any legacy configuration. |
| D14 | Every record whose path is not `SUPERVISOR_TRANSFER` is a legacy record: read-only, visible only to scoped HR, never converted or reassigned. Scoped HR can withdraw a legacy **draft** with a mandatory reason. |
| D15 | The existing database-enforced active-request slot is unchanged. |
| D19 | Submission and resubmission refuse while the employee has a pending amendment. Amendment initiation and approval refuse while the employee has a submitted, unfinished movement. |
| D20 | HR access needs both the HR permission and an explicit, active scope grant per SBU or group-wide. |

D2, D6, D7, D8, D11, D12, D17 and D18 are Revision 3 or later (§12).

## 3. Existing infrastructure reused

| Component | Reuse |
|---|---|
| `sm_requests`, `sm_request_details`, reference format `ORB/SM/YYYY/NNNN` | Unchanged tables plus additive columns |
| Active-slot generated column and unique index | Unchanged. New statuses are non-terminal, so they hold the slot automatically. |
| `persistMovementTransition` compare-and-swap and audit | All state changes go through it; the structural edge map gains the new edges |
| Row locks (`loadCase` pattern) and `ER_DUP_ENTRY` / deadlock → 409 mapping | Reused |
| `sm_assignment_snapshots` CURRENT, PROPOSED, V\<revision\> | Reused with the supervisor-transfer shape |
| `sm_approval_decisions` | Reused with a stage code and approval cycle instead of a configurable stage |
| `sm_audit_events` and protected-history hooks | Reused |
| `identity()` (active user mapped to exactly one active employee by exact email) | Reused for every actor |
| `job_role_permissions` (`REVIEW_STAFF_MOVEMENT`, `APPROVE_STAFF_MOVEMENT`) | Reused as the HR Officer and HR Manager permissions |
| `sm_categories` | Category is set automatically: `INTERDEPARTMENTAL_TRANSFER` (same SBU) or `INTRAGROUP_TRANSFER` (cross-SBU) |
| Configuration router and audited service | Reused; gains the HR scope grant resource |

## 4. Files and services affected

| File | Change |
|---|---|
| `migrations/20261129100000-staff-movement-supervisor-transfer.cjs` | New (§5) |
| `migrations/20261129101000-staff-movement-hr-scopes.cjs` | New (§5) |
| `src/features/staff-movement/staff-movement.foundation.ts` | New statuses, labels and edges |
| `src/features/staff-movement/staff-movement.models.ts` | New columns and `MovementHrScope` model |
| `src/features/staff-movement/staff-movement.scope.ts` | New: HR authority and scope checks, amendment guard |
| `src/features/staff-movement/staff-movement.intake.ts` | Supervisor form schema and destination validation; legacy intake removed |
| `src/features/staff-movement/staff-movement.requests.ts` | Rewritten command, read and list layer for the revised workflow and legacy read-only rules |
| `src/features/staff-movement/staff-movement.portal.ts` | Rewritten option endpoints |
| `src/features/staff-movement/staff-movement.participants.ts` | Removed (legacy stage resolution, no longer referenced) |
| `src/features/staff-movement/staff-movement.routes.ts` | Option sub-routes |
| `src/features/staff-movement/staff-movement.configuration.ts`, `staff-movement.service.ts` | Legacy creation freeze; HR scope grant resource |
| `src/features/employee/employee.service.ts` | Amendment conflict guard (D19) |
| `src/db/setup-seed-db.ts`, `setup-seed-db-dev.ts` | HR Officer `REVIEW_STAFF_MOVEMENT`, HR Manager `APPROVE_STAFF_MOVEMENT` |
| `src/swagger/index.yaml` | Revised contracts |
| `src/features/staff-movement/__tests__/` | New revised workflow tests; legacy workflow test retired |

## 5. Migrations

Both are additive. Applied migration files are not modified. Each `down` removes only its own objects.

**`20261129100000-staff-movement-supervisor-transfer`**
- `sm_request_details`: add `current_supervisor_id INT NULL` (FK `employees`), `receiving_supervisor_id INT NULL` (FK `employees`), `proposed_company_id INT NULL` (FK `companies`), with indexes `sm_request_details_receiving_supervisor_idx`, `sm_request_details_current_supervisor_idx` and `sm_request_details_proposed_company_idx`.
- `sm_approval_decisions`: add `stage_code VARCHAR(40) NULL` and `approval_cycle INT NULL`; make `stage_id` nullable (the FK is kept). The migration refuses to make the column nullable if it finds an unexpected column definition. `down` refuses if any row has a NULL `stage_id`.

**`20261129101000-staff-movement-hr-scopes`**
- New `sm_hr_scopes (id, user_id FK users, authority VARCHAR(16), company_id INT NULL FK companies, starts_on DATE, ends_on DATE NULL, active BOOLEAN, granted_by FK users, revoked_by FK users NULL, created_at, updated_at)`.
- Index `sm_hr_scopes_user_authority_idx (user_id, authority, active)`.
- `company_id` NULL means a **deliberately granted** group-wide scope.

**Deferred to Revision 3:** `sm_resumptions` and `employee_assignment_history`. Nothing in Revision 2 depends on them. The expected resumption date uses the existing `sm_requests.effective_date`.

## 6. Authorization model

### Actors
Every operation starts with `identity()`: an ACTIVE user mapped by exact email to exactly one employee whose status is ACTIVE or ON_LEAVE.

| Actor | Rule |
|---|---|
| Current supervisor | `subject.supervisor_id = actor.employee.id`, read live under a lock on every create, edit, draft read, submit, resubmit and initiator cancellation |
| Receiving supervisor | `detail.receiving_supervisor_id = actor.employee.id`, visible from handoff onward |
| HR Officer | `REVIEW_STAFF_MOVEMENT` on the user's job role **and** an active `HR_OFFICER` scope grant covering every SBU the request touches |
| HR Manager | `APPROVE_STAFF_MOVEMENT` **and** an active `HR_MANAGER` scope grant covering every SBU the request touches |
| Ordinary employee, subject | No access |
| Super Admin | No request access unless they also qualify for one of the roles above |

### HR scope (D20)
- A grant covers an SBU when its `company_id` equals that SBU, or when it is a group-wide grant (`company_id` NULL).
- Grants are effective-dated (`starts_on`, `ends_on`, Africa/Lagos business date) and revocable.
- A cross-SBU request needs coverage of both the source and destination SBU.
- Grants are managed through `/api/v1/staff-movement/configuration/hrScopes` by a holder of `MANAGE_STAFF_MOVEMENT_CONFIGURATION`:
  - The target user must hold the matching HR permission and be an eligible employee.
  - Self-grants are refused.
  - Grants for an SBU other than the manager's own, and group-wide grants, require a platform administrator who also holds the configuration permission.
  - Creation and revocation are audited in `sm_audit_events`.
- No grants are seeded. Local test grants are created by tests and removed afterwards.

### Separation of duties
For HR authorize, return and HR Manager cancel, the actor must not be:
- the initiator, the subject, the subject's current supervisor or the receiving supervisor;
- for the HR Officer stage, anyone who authorized the HR Manager stage of the same request in any cycle;
- for the HR Manager stage, anyone who authorized the HR Officer stage of the same request in any cycle.

An account holding both permissions can therefore act at only one HR stage per request.

### Destination validation (same-SBU and cross-SBU)
Company records are the SBUs used across Orbit360 (employee validator "SBU (Company)"; departments belong to one company). Company has no legal-employer attribute; see §8.

| Check | Rule |
|---|---|
| Destination SBU | Existing company |
| Destination department | Belongs to the destination SBU |
| No-op | Destination department must differ from the subject's current department. Supervisor-only changes stay with employee maintenance. |
| Receiving supervisor | Existing employee, status ACTIVE, in the destination SBU **and** department, with exactly one ACTIVE user account by exact email |
| Self and circularity | Not the subject, not the initiator, and the subject must not appear in the receiving supervisor's reporting chain |
| Expected resumption date | ISO date, not before today (Africa/Lagos) at submission |
| Reason | Required at submission |

**Limitation:** the data model has no authoritative "head of department" or "eligible supervisor" flag. Revision 2 treats any active employee of the destination department with an active login as an eligible receiving supervisor. The legacy HOD assignments are frozen and are not used. Product owners should confirm whether a stricter rule (for example, existing direct reports) is needed before Revision 4.

## 7. Workflow transitions

| Status code | Display label |
|---|---|
| `DRAFT` | Draft |
| `PENDING_HR_OFFICER_AUTHORIZATION` | Awaiting HR Officer authorization |
| `PENDING_HR_MANAGER_AUTHORIZATION` | Awaiting HR Manager authorization |
| `PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE` | Awaiting receiving supervisor acceptance |
| `RETURNED` | Returned for correction |
| `CANCELLED` | Cancelled |
| `WITHDRAWN` | Discarded (draft) or withdrawn (legacy draft) |

| Action | From | To | Actor | Notes |
|---|---|---|---|---|
| `EDIT` | DRAFT, RETURNED | same | Current supervisor (initiator) | Partial validation of supplied references in drafts |
| `SUBMIT` | DRAFT | PENDING_HR_OFFICER_AUTHORIZATION | Current supervisor | Full validation, D19 guard, snapshots, reference, category |
| `WITHDRAW` | DRAFT | WITHDRAWN | Initiator (even if no longer the supervisor); scoped HR for legacy drafts with a reason | Releases the slot |
| `AUTHORIZE` | PENDING_HR_OFFICER_AUTHORIZATION | PENDING_HR_MANAGER_AUTHORIZATION | HR Officer | Decision `HR_OFFICER` |
| `AUTHORIZE` | PENDING_HR_MANAGER_AUTHORIZATION | PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE | HR Manager | Requires an HR Officer authorization in the current cycle |
| `RETURN` | either HR stage | RETURNED | HR Officer or HR Manager of that stage | Reason required |
| `RESUBMIT` | RETURNED | PENDING_HR_OFFICER_AUTHORIZATION | Current supervisor | New cycle; same checks as SUBMIT |
| `CANCEL` | any submitted, non-terminal status | CANCELLED | Initiator before any HR Officer authorization; in-scope HR Manager after | Reason required |

**Concurrency:** every command carries the expected `revision`. Rows are locked `FOR UPDATE`, and the compare-and-swap write rejects stale or competing commands with 409. Duplicate active requests are rejected by the unique slot index (409).

**Approval cycles:** `routing.cycle` increments on each submission. Every decision stores `stage_code`, `approval_cycle` and `request_revision`. Stage checks consider only decisions from the current cycle, except separation of duties, which considers all cycles.

**Domain events (notification boundary):** each transition audit row records an `event` name. Revision 2 dispatches **no** notifications for revised requests, and the legacy dispatcher (which notified the subject employee) is removed. Eventual recipients (Revision 5):

| Event | Recipients |
|---|---|
| `SUBMITTED`, `RESUBMITTED` | HR Officers in scope (not conflicted) |
| `HR_OFFICER_AUTHORIZED` | HR Managers in scope (not conflicted) |
| `HR_MANAGER_AUTHORIZED` | Receiving supervisor |
| `RETURNED` | Initiator |
| `CANCELLED` | Initiator, HR in scope, receiving supervisor if handed off |
| `LEGACY_WITHDRAWN`, `DISCARDED` | None |

The employee receives none of these (D9).

## 8. Cross-SBU payroll dependency (investigation)

| Question | Finding |
|---|---|
| How payroll determines eligibility | `PayrollService.generateBatch` selects `employees` with status ACTIVE or ON_LEAVE **and** `company_id` = the batch company, at generation time (`employee.repository.ts` `activeEmployeesCompensation`). |
| How payroll identifies the SBU | Live `employees.company_id`. Each payroll row stamps the batch `company_id`; batches are unique per (`pay_period`, `company_id`). |
| Users table | `users` has no company. Payroll does not read `users`. Payroll **access** (who may run or approve) comes from `users.job_role_id` permissions. |
| History | Payroll rows keep the `company_id` of the batch that produced them, so past periods stay attributed to the old SBU. Reports join the live employee department, so department attribution is re-written. |
| Transfer during an active period | `payrolls` has a unique (`employee_id`, `pay_period`) index. If the old SBU's batch already contains the employee for the period, the new SBU's generation fails for the whole batch with a unique violation. If the new SBU's batch runs first, the old SBU no longer selects the employee. If the old SBU's batch is regenerated with overwrite after the move, the employee is dropped from it. There is no proration. |
| Destination payroll configuration | None per SBU in code: pension rate is global configuration, and salary, allowances and `nhf_applicable` live on the employee. A destination SBU needs an existing batch process only. |
| PAYE, pension, NHF, loans | Calculated from the employee's own salary fields, the global pension rate, `nhf_applicable` and the employee's active loans. Not SBU-specific in code. Loan repayments stamp the batch company. |
| Legal employer | Company has only `name` and `description`. `sm_legal_entities` exists only as Staff Movement reference data and is not linked to employees or payroll. **The system cannot tell whether a cross-SBU move crosses legal employers.** |

**Revision 3 blockers for cross-SBU completion (need product and payroll decisions):**
1. **Effective timing:** must cross-SBU completion take effect only at a payroll-period boundary, or must the period's batches be coordinated (generated, approved or regenerated) around it?
2. **Legal employer:** do any SBUs represent different legal employers (PAYE remittance, pension employer code, statutory registration)? If yes, a legal-employer mapping and HR/payroll sign-off are required before completion.
3. **Destination readiness:** who confirms that the destination SBU's payroll can receive the employee for the effective period?

Revision 2 does not change payroll, compensation, grade, designation, statutory deductions or payroll history.

## 9. Legacy data compatibility

Local inventory on 29 Nov 2026 (read-only): 2 requests, ids 874 and 875, both `EMPLOYEE_VOLUNTARY` drafts created by the employees themselves, each holding its employee's active slot. No other Staff Movement requests, decisions, workflows or assignments exist.

| Rule | Behaviour |
|---|---|
| Identification | Any request whose `path` is not `SUPERVISOR_TRANSFER` |
| Visibility | Scoped HR Officer and HR Manager only (scope over the request's company). The original employee loses access (D9). |
| Edit, submit, resubmit, decisions | Refused with 409 "Legacy Staff Movement records are read-only" |
| Withdrawal | `WITHDRAW` by scoped HR on a legacy DRAFT, with a mandatory reason, recorded as a decision (`stage_code = LEGACY_WITHDRAWAL`) and audited. Releases the slot. |
| Automatic disposition | None. Drafts 874 and 875 are not withdrawn by this revision. |
| Legacy in-progress records | None exist locally. If another environment has any, they stay read-only; report them before deployment (`SELECT path, status, COUNT(*) ... GROUP BY path, status`). |

## 10. Employee amendment conflicts (D19)

**Existing architecture:** `initiateEmployeeMaintenance` snapshots the **whole** employee record into `employee_drafts` and sets the employee to `PENDING_APPROVAL`. `approveMaintenance` copies every draft field back, including department, supervisor and company, and syncs `users`. Field-level conflict detection is therefore unsafe, so Revision 2 uses a conservative guard:

| Direction | Guard |
|---|---|
| Movement submit or resubmit | Locks the employee row (`FOR UPDATE`) and refuses (409) while an `employee_change_requests` row for the employee is `PENDING_APPROVAL`. The subject's `PENDING_APPROVAL` status also fails eligibility. |
| HR authorization | Re-checks the same condition, so a pre-existing conflict cannot advance. |
| Amendment initiation | Locks the employee row and refuses (409) while the employee has a **submitted, unfinished** movement (any status other than DRAFT, COMPLETED, REJECTED, WITHDRAWN, CANCELLED). Drafts do not block amendments. |
| Amendment approval | Refuses (409) under the same condition, covering amendments raised before this guard existed. |

Unrelated employee operations (reads, payroll, leave, creation of new employees) are not affected.

**Revision 3 completion re-check:** no pending amendment; CURRENT snapshot still matches the live employee record; then the transactional update.

**Longer-term enhancement:** field-level amendments (store only changed fields and their prior values) so that unrelated edits need not be blocked. Recorded in the project backlog.

## 11. Security considerations

- Every check runs server-side inside the request transaction. Client-supplied employee, supervisor, department, SBU and request ids are never trusted.
- Unreadable requests return **404** (no existence leak). Readable requests where the action is not permitted return **403**.
- Lists, counts and the Authorization Center badge use the same per-request access check as the detail endpoint.
- Actors without any Staff Movement capability receive 403 from the list and option endpoints.
- Confidential decision notes are returned only to HR in scope. The initiator sees the latest return reason. The receiving supervisor sees no notes.
- The subject is excluded from every view, even when they also hold HR permissions.
- No production ids, emails, titles or company ids are hard-coded.

## 12. Revision 3 dependencies

| Requirement | Notes |
|---|---|
| Receiving supervisor acceptance (T11) | `PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE` → `AWAITING_RESUMPTION`; no employee write |
| Decline and return (D2) | Reuses `RETURNED` and the cycle mechanism; mandatory reason |
| Expected and actual resumption dates (D5) | `sm_resumptions` table; actual date, confirmer, timestamp |
| Early resumption (D6) | HR authorization of the revised date before confirmation |
| Late resumption (D6) | Reason recorded |
| Failure to resume (D7) | HR Manager cancel from `AWAITING_RESUMPTION` with reason |
| Atomic employee and user update (D11) | Department, supervisor, company for cross-SBU; `users.department_id` sync; rollback on any failure |
| Cross-SBU completion | Blocked until the §8 decisions are made |
| Employment history | `employee_assignment_history` |
| Direct-report prerequisite (D18) | Refuse completion while the subject has active direct reports |
| Pending approval reassignment (D17) | Leave and training follow the live supervisor; re-dispatch review notifications to the new supervisor |
| Amendment revalidation (D19) | Re-check at completion |
| Idempotency | Second confirmation returns 409 without writes |

## 13. Tests and acceptance criteria

Planned coverage (results in §14):

| Area | Cases |
|---|---|
| Initiation | Current supervisor creates and submits; ordinary employee, HR without relationship, unrelated supervisor and inactive account are refused; changed reporting line blocks edit and submit; incomplete drafts persist with saved step; submission needs no legacy workflow; duplicate and concurrent creation give one success and one 409 |
| Destination | Same-SBU and cross-SBU accepted; department outside SBU, inactive receiver, receiver outside department, self, initiator, circular chain and same department refused |
| Scope | HR with scope can read and decide; HR without scope, or with only one side of a cross-SBU request, gets 404 and no count; ordinary employee and subject get 403 or 404 everywhere |
| Workflow | Submit → HR Officer → HR Manager → handoff; HR Manager cannot act first; one account cannot authorize both stages; unauthorized actors refused; concurrent authorizations yield one success; stale revisions refused; return and resubmit restart at HR Officer in a new cycle with history intact; cancellation rules per D4 release the slot |
| Compatibility | Legacy drafts read-only; legacy paths refused; scoped HR withdrawal audited; frozen configuration endpoints refused; amendment guard in both directions; employee record unchanged after authorization; no notifications sent to the employee; existing suites pass |

## 14. Implementation and verification record (29–30 Nov 2026)

**Status:** Revision 2 backend implemented and verified on local `orbit360_dev`. The revised Staff Movement feature is **not complete** (Revisions 3–6 outstanding). No live browser acceptance is claimed: the frontend still implements the previous workflow.

### Migrations (local `orbit360_dev`, 127.0.0.1)
Applied by name with `sequelize-cli db:migrate --env development --name …`; no other pending migration was run (five unrelated older migrations remain pending and untouched).

| Migration | Result |
|---|---|
| `20261129100000-staff-movement-supervisor-transfer.cjs` | Applied. Verified: three nullable FK columns and named indexes on `sm_request_details`; `stage_code`, `approval_cycle` added; `stage_id` nullable with its FK kept |
| `20261129101000-staff-movement-hr-scopes.cjs` | Applied. Verified: `sm_hr_scopes` with FKs and `sm_hr_scopes_user_authority_idx`; 0 rows |

Requests 874 and 875 were unchanged (DRAFT, revision 2, active slot held). The migration files were reformatted with Prettier after they were applied; the changes are whitespace only.

### Tests

| Suite | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| Focused `staff-movement.revised.test.ts` (real MySQL, 10 tests) | 10/10 pass |
| Focused `staff-movement.database.test.ts` | 3/3 pass (table count updated for `sm_hr_scopes`) |
| Full backend `npm test` | 203/203 pass |
| Swagger (`swagger-parser` validate) | Valid; 12 Staff Movement paths |
| `git diff --check` and new-file whitespace | Pass |
| ESLint on changed files | No formatting errors. Remaining: cognitive-complexity warnings in `requests.ts` (3) and `intake.ts` (1), down from 7 in the committed versions of those files; the rest are pre-existing in unchanged files |

**Retired test:** `staff-movement.workflow.test.ts` encoded the superseded employee-initiated, five-stage configurable workflow (D1, D13) and was replaced by `staff-movement.revised.test.ts`. `staff-movement.configuration.test.ts` now asserts the D13 freeze instead of legacy workflow creation.

### Live API verification (running backend on port 3000, local MySQL)
A script created synthetic SBUs, departments, job roles and 12 accounts, signed each in through `POST /api/auth/login`, exercised the HTTP API and removed every fixture (verified: 0 fixture users, companies, scopes; only requests 874 and 875 remain). **37/37 checks passed**, covering: ordinary employee and unauthorized admin refused (list, options, initiation); supervisor options, departments and receivers; unrelated supervisor and HR refused initiation; legacy path refused; cross-SBU draft saved and re-read; subject and HR cannot see drafts; submit; stale revision 409; one-sided HR scope cannot read and its badge excludes the request; group HR badge counts it; HR Manager cannot act first; Officer then Manager authorization hands off; receiver sees it only after handoff, without notes or form; employee record unchanged; same-SBU return, return reason, resubmit at HR Officer, initiator cancellation; no Staff Movement notifications.

### Local permission data
Seeds now grant `REVIEW_STAFF_MOVEMENT` to the HR Officer job role (Compensation and Benefits Officer) and `APPROVE_STAFF_MOVEMENT` to the HR Manager job role (Chief Human Resource Manager). **Local `orbit360_dev` grants and HR scope rows were not inserted** (no existing records were changed). Before Revision 4 browser testing, an authorized change must add both grants and explicit scope rows for the test HR accounts.

### Frontend compatibility (temporary)
The committed frontend still sends the legacy form, paths and actions. Against the Revision 2 backend it will receive 400 (form, path, legacy actions), 403 (non-supervisors, including employees opening `/staff-movement`) and different option payloads. The frontend is **not ready for product acceptance**; Revision 4 replaces it.

### Security findings
- Fixed by design: any authenticated employee could previously create and read `EMPLOYEE_VOLUNTARY` requests; the subject could read their request and receive outcome notifications. Both are closed (D1, D9).
- Fixed: legacy actor scoping by the actor's own company hid cross-SBU requests from group HR and let any same-company HR principal assignment act; replaced by explicit scope (D20).
- Unreadable requests return 404 on detail and actions; lists and badge counts use the same per-request check.
- Limitation: receiving-supervisor eligibility is "active employee of the destination department with one active login" because no authoritative department-head field exists (§6).
- Limitation: amendment conflict detection is whole-record (§10).

### Outstanding
Revision 3 dependencies (§12), cross-SBU payroll blockers (§8), Revision 4 frontend, Revision 5 notifications, Revision 6 regression and product-owner acceptance.
