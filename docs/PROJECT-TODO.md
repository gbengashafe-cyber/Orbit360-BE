# ORBIT 360 project backlog

Canonical backlog for both repositories. Evidence is a source-code/documentation review, not proof of end-to-end operation. Update status, tasks, dependencies, blockers, decisions and verification as work proceeds. Do not mark a feature complete without appropriate verification. Read the relevant feature specification before planning; where none exists, identify the missing specification and obtain decisions before implementing.

Statuses: **Completed**, **Partially implemented**, **Pending**, **Blocked**, **Requires product decision**, **Requires verification**. Priorities below are proposed sequencing, not approved scope. Product decisions and permissions remain unchanged.

Full regression is tracked in [FULL-REGRESSION-TEST-PLAN.md](FULL-REGRESSION-TEST-PLAN.md); execution is incomplete. Security review additionally found `LeaveController.cancel` destroys a non-approved leave by ID without checking the caller's ownership or permissions. Confirm the authorized cancellation policy, fix and test cross-user access before release.

## Notification Center and workflow recipients

**Status:** Partially implemented. **Priority:** High. **Dependencies:** representative role-browser verification and migration verification in other environments. **Documentation:** [NOTIFICATIONS.md](NOTIFICATIONS.md), [workflow map](NOTIFICATION-WORKFLOW-MAP.md), [role-based notifications plan](ROLE-BASED-NOTIFICATIONS-PLAN.md).

Product has approved the role-notification D1–D5. Training HR-stage enforcement, reviewer event delivery, new categories, workflow occurrence dedupe, and focused tests are implemented. Cross-role browser verification remains outstanding. The performance authorization concern remains separately scoped and is not part of these notification integrations.

Regression follow-up: the loan form now reads the newly selected loan type's tenure; the authorization view exposes pending supervisor decisions from the supervisor-scoped queue and selects an available initial tab. These corrections still require representative browser and database-backed workflow verification. Both migrations were applied to local `orbit360_dev` on 25 November 2026; other environments have not been verified.

The backend suite passed 162 tests after selecting notification-free existing accounts for database-backed tests; existing notification rows were preserved. Authenticated local loan return cycles confirmed PENDING_REVIEW and occurrence-specific reviewer notifications; the misleading final-rejection response was corrected and retested. Frontend build, targeted lint and notification tests passed. Full role-based browser and cross-module workflow verification remain outstanding, as do the documented performance and leave-cancellation authorization issues.

Implemented: central registry, service and recipient resolution; owner-facing leave, loan, training, complaint and exit events; reliever on approved leave; channel preferences, polling and acknowledgement. Frontend has notification history, preferences and central self-toast suppression. These are implementation observations, not a new acceptance test.

- [x] Deliver supervisor, HR Officer/Manager and eligible reviewer/approver workflow events through the central Notification Center.
- [x] Resolve recipients from a persisted supervisor or active existing-permission queue, with maker/checker and account eligibility exclusions.
- [x] Preserve after-commit dispatch, preferences, polling acknowledgement, self-toast suppression, and complaint confidentiality.
- [x] Apply `20261126120000-extend-workflow-notification-categories.cjs` and `20261126120100-onboarding-decision-version.cjs` to local development with explicit approval.
- [ ] Complete representative browser delivery checks with supervisor, HR Officer, HR Manager and requester accounts.

**Product decisions:** no durable notification outbox is documented. Background/offline reliability work and any future category or recipient changes need separate approval.

## Employee dashboard

**Status:** Partially implemented. **Priority:** High. **Dependencies:** owner-scoped APIs, agreed dashboard metrics and notification feed. **Documentation:** frontend `src/pages/employee-portal/dashboard/Dashboard.jsx`, `DESIGN.md`; [NOTIFICATIONS.md](NOTIFICATIONS.md).

Implemented: personal dashboard summary endpoint, owner-scoped request counts and recent requests, annual leave balance, active loans, latest approved payslip, personal profile, quick actions and existing notification feed. Focused tests, local database query and full backend rerun passed; browser and responsive acceptance remain outstanding. An earlier backend run had a non-reproduced dashboard test-file process failure. See [employee dashboard specification](EMPLOYEE-DASHBOARD-UX.md).

- [ ] Define and implement owner-only activity summaries and consolidated My Requests using verified existing APIs or propose missing endpoints.
- [ ] Add approved quick actions, recent notifications and relevant personal employment information.
- [ ] Verify loading, empty, error, access control and responsive states; exclude company-wide HR analytics and other employees' private information.

**Product decisions:** which activities, request statuses, counts, actions, personal fields and notification limits provide value; no inferred policy.

## KPI management

**Status:** KPI Library vertical milestone implemented and verified on isolated local development data. Templates, assignments, scorecards and appraisals remain out of scope and continue to use shared frontend performance records. No competing SBU authorization model was introduced.

- [x] Define and implement KPI Library definition/version/history schema, normalized applicability mappings and migration record. See `docs/PERFORMANCE-KPI-LIBRARY-SCHEMA-PROPOSAL.md`.
- [x] Execute and verify only isolated local `orbit360_dev` migrations `20261213150000` and `20261213151000`; no shared/staging/production migration was run.
- [x] Add authentication, active-user checks and explicit performance permission constants to the existing performance router.
- [x] Add server-derived identity and employee/manager/company scope checks to legacy goal and appraisal reads/mutations; deny non-admin cycle access until company-scoped cycle authorization exists.
- [x] Implement company-scoped KPI APIs, optimistic record versions, immutable published rows, independent review, effective-date publication and append-only history.
- [x] Replace the KPI Library mock adapter with authenticated API calls; retain mock data only for existing objective/context display.
- [x] Add KPI permissions and Notification Center events for submission, return and publication.
- [x] Verify focused API acceptance with isolated fictional accounts and synthetic records: authentication, permission separation, independent review, publication immutability, stale writes, version creation, detail/history and cleanup passed.
- [x] Verify live login, KPI navigation and live list loading; correct a client normalization defect for empty select/date values. Interactive Chrome save/refresh verification remains limited by local dev-origin handoff and is not claimed as full browser acceptance.
- [ ] Keep organizational/SBU access denied until Amelia’s shared authorization service is available; do not add a parallel SBU model.
- [ ] Implement templates, assignments, scorecards, achievements and appraisals only in the next approved milestone.

**Product decisions:** ownership, measures, targets, scoring, review periods, access and approval rules.

## Performance management

The recovery includes employee scorecards, achievement submission, validation and continuous feedback frontend work. Verify these flows against live APIs before treating mock results as official records.

**Status:** Partially implemented. **Priority:** Medium. **Dependencies:** security review and KPI/appraisal decisions. **Documentation:** `src/features/performance/performance.routes.ts`, frontend `src/components/performance`, [workflow map](NOTIFICATION-WORKFLOW-MAP.md).

Implemented: backend goal CRUD/progress and dashboard routes; frontend goal and feedback components exist. Check-in, recognition, analytics and development-planning components include coming-soon placeholders. Dedicated performance routing and functional integration require verification.

- [ ] Verify goals/OKRs and feedback persistence, routes and permissions end to end.
- [ ] Specify and implement check-ins, recognition and performance reports; do not count placeholders as functionality.
- [x] Audit access and ownership enforcement for performance endpoints; the router now requires local authentication and active status.
- [x] Secure legacy performance routes with explicit permissions, server-derived goal creator identity, employee ownership/manager checks and company checks where the employee relationship exists. Legacy cycle and aggregate dashboard routes fail closed for all callers because their current records do not carry company scope.
- [x] Complete focused security verification against local synthetic accounts and records: unauthenticated and inactive requests returned 401; missing permission returned 403; employee own access and assigned-manager access succeeded; peer, unassigned-manager, cross-company and unauthorized mutation attempts returned 403; list responses were self-scoped; caller-supplied creator/manager identifiers did not bypass checks; dashboard and cycle aggregates fail closed; an administrative request without an employee/company context could not bypass record or cycle boundaries.
- [x] Restore the local fixture state after verification: employee status ACTIVE, synthetic goals removed and temporary performance permission rows removed.
- [ ] Complete targeted regression test coverage in the repository and verify deployment controls in a stable environment.
- [ ] Add a company-scoped cycle and aggregate authorization contract before enabling non-admin cycle/dashboard access. Do not create a separate SBU assignment architecture.

**Product decisions:** goal/OKR ownership, visibility, feedback privacy, review and reporting audiences.

## Appraisal management

Recovered appraisal navigation and shared frontend contracts are available. Complete integration of validated achievements and verify final appraisal snapshots before release.

**Status:** Partially implemented. **Priority:** Medium. **Dependencies:** performance security, manager identity mapping and approved cycle policy. **Documentation:** `src/features/performance/performance.routes.ts`, `appraisal.model.ts`, [workflow map](NOTIFICATION-WORKFLOW-MAP.md).

Implemented: backend cycle and appraisal create/update/submit/review routes. Employee UI, quarterly rules and reporting are not established by route existence.

- [ ] Verify cycle lifecycle and appraisal permissions/end-to-end behavior, including employee and manager identity mapping.
- [ ] Specify quarterly cycles, employee/manager goal agreements, employee appraisal screens, review and reporting.
- [ ] Assess approval, return and notification requirements against real transitions.

**Product decisions:** cycle cadence, agreement and review sequence, scoring, manager identity, confidentiality and reporting access.

## Staff movement

At the shared Notification Center checkpoint, Staff Movement has no dedicated implementation. Its dependencies include employee and position data, approver assignments and notification policy. The progress recorded below belongs to the separate Staff Movement development branch.

**Status:** Phase 1 backend foundation complete and verified on local MySQL. **Priority:** Medium. See the [requirements](STAFF-MOVEMENT-REQUIREMENTS.md), [technical discovery](STAFF-MOVEMENT-TECHNICAL-DISCOVERY.md) and [implementation and migration record](STAFF-MOVEMENT-SPEC.md).

- [x] Record approved D1?D9 and implement organizational configuration, effective-dated assignments and Staff Movement notification category.
- [x] Register company-scoped configuration APIs, implement principal and delegate checks for all six authority roles, append transactional audit, enforce persisted state guards and protect historical workflow versions and stages.
- [x] Verify the four backend controls with 13 focused tests, 179 full-suite tests, TypeScript and both repository diff checks.
- [x] Recover `20261126161000-staff-movement-active-request-constraint.cjs` on local `orbit360_dev`. The generated slot and unique employee/slot index passed real competing-transaction, rollback, status and recovery tests. All four Staff Movement migrations are recorded. Final verification passed 27 focused tests, 193 backend tests, six frontend notification tests, TypeScript and both repository diff checks. See the specification for deployment compatibility and the separate path for an already-applied trigger migration.
- [ ] Phase 2: implement movement submission and approvals after Phase 1 is complete and verified.
- [ ] Specify and implement Request New Staff and replacement requisitions under Recruitment, linked to approved positions and headcount when available.
- [ ] Define notification events and recipients; build and verify only after approval.

**Approved:** D1–D9, including explicit scoped assignments, protected letters, separate consent, effective-date processing and Recruitment ownership of new-staff requisitions. Remaining external inputs include authoritative organization data, approver assignments, approved letter templates and consent policy. KPI, Performance and Appraisal integrations remain deferred; existing regression and security release blockers remain unchanged.

## Disciplinary action

**Status:** Functionally implemented through local report approval and outcome closure, with focused browser acceptance completed for the available live officer workspace and decision/report empty-state handling. Backend case workflow, notification recipients, audit integration, evidence handling and applied migrations are available. Committee Decisions and Committee Report use the existing backend APIs. Local acceptance accounts and the minimum Written Warning configuration fixture are provisioned in guarded development data.

Before deployment, rehearse a fresh installation and an existing-baseline upgrade, including payroll rename compatibility, duplicate HR document deletion migrations, notification enums and the eight disciplinary migrations. Disposable MySQL initialization previously crashed. Review the four recovered historical migration edits separately before deployment and verify a restorable backup.

- [ ] Specify case creation, investigation, review, verdicts and case history.
- [ ] Define retention, audit, access and notification requirements; implement and verify after approval.
- [x] Provision isolated fictional HR Officer and HR Manager accounts with approved disciplinary permissions; complete targeted positive API acceptance and negative employee/supervisor authorization checks.
- [ ] Resolve the shared authorization architecture: no authoritative HR Officer-to-SBU assignment relationship exists. Do not substitute department scope. Provisioned local-only fixtures use HR Officer: `INITIATE_DISCIPLINARY` + `MANAGE_DISCIPLINARY` + minimum `LIST_EMPLOYEES` for the existing case-intake selector; HR Manager: `VIEW_DISCIPLINARY` + `APPROVE_DISCIPLINARY`; employee/supervisor: none.
- [ ] Define the authoritative SBU assignment source. The current schema exposes company and department but no persisted HR-to-SBU assignment relation; department and assigned-user checks must not be treated as the approved SBU policy.
- [x] Remove remaining mock-backed committee decision and report-review operations from the active frontend paths.
- [ ] Complete browser acceptance of decision/report forms with an eligible completed-hearing fixture, manager approval details and outcome implementation; do not mutate completed history solely for repeat testing.
- [x] Browser-verify the available officer workspace, decision/report empty-state behavior, refresh persistence, approved history visibility and officer Notification Center entries using the existing authenticated local tab.

**Verified local acceptance (2026-12-06):** The HR Manager can read company-scoped cases and the approval queue. Employee and supervisor accounts have no disciplinary permissions and are rejected by backend case access. Synthetic API acceptance persisted decisions, report submission, manager approval, Written Warning outcome creation, implementation and closure. A second synthetic case verified evidence quarantine (`PENDING_SCAN`/`QUARANTINED`) and repeated-transition rejection. A third synthetic case verified manager return, stale record-version rejection, correction resubmission and subsequent approval. In-app notification feeds received report-submission and report-approval events with generic case references. Positive SBU authorization remains unverified and is a security/release blocker because no authoritative HR Officer-to-SBU assignment relation exists. No production roles, real accounts, migrations or shared database configuration were modified.

**Focused browser acceptance (2026-12-07):** Live Chrome interaction verified the Dashboard, Case Management, Hearing Management, Investigation and Findings route, Committee Decisions empty-state behavior, officer Notification Center entries, Disciplinary History and dashboard refresh persistence. The three isolated cases were already `PENDING_IMPLEMENTATION`/`CLOSED`, so Committee Report, manager approval details and outcome implementation were not replayed in the browser; their API acceptance remains documented above. Screenshots were captured in the verification conversation, not saved into either repository. No positive SBU authorization acceptance is claimed.

**Acceptance closeout attempt (2026-12-07):** Supported API fixture preparation created `DISC-2026-000004` and advanced it to `DC_HEARING_COMPLETED`; the backend list confirmed assignment to the local HR Officer. Chrome rendered the case in Investigation, but the macOS CUA bridge could not enter the Finding and Justification textareas, leaving Save disabled. After preparation, the same authenticated Chrome session still showed an empty Committee Decisions selector after refresh even though the backend list returned the eligible case. Findings save, evidence upload, decisions, report correction/resubmission, manager approval, implementation and closure therefore remain manual acceptance items for this checkpoint. This is a browser/tooling and session-refresh blocker, not API evidence of failure.

**Product decisions:** sensitive-case visibility, participant roles, process, appeals and retention.

## User management

**Status:** Partially implemented. **Priority:** High. **Dependencies:** authorization/security review and approved account-lifecycle policy. **Documentation:** `src/features/users/user.router.ts`, frontend `src/pages/UserManagement.jsx`.

Implemented: admin-gated backend list/create/update/get routes and frontend listing/create/update controls for access level, job role and status. Job-role permissions are represented in the interface. Existing status controls are not proof that every suspension requirement works end to end; no user-delete route appears in the inspected router.

- [ ] Verify listing, role/job-role changes, permission enforcement, account suspension and self-protection end to end.
- [ ] Define deletion/deactivation and permission administration; implement only approved missing capabilities.

**Product decisions:** deletion vs retention/deactivation, role assignment authority, permission editing and recovery.

## Existing workflow improvements

**Status:** Partially implemented. **Priority:** High. **Dependencies:** workflow owners and regression tests. **Documentation:** [workflow map](NOTIFICATION-WORKFLOW-MAP.md), `src/features/training/training-request.service.ts`.

Training HR review now requires `PENDING_HR_REVIEW`, enforcing the approved supervisor-first policy. Training deletion checks initial `PENDING_SUPERVISOR_APPROVAL` rather than unreachable `PENDING`. Focused tests cover these gates. Loan approver rejection can return to `PENDING_REVIEW` and must not become a final employee rejection. The workflow map documents document-deletion decision/side-effect separation.

- [x] Enforce the approved supervisor-first training review policy in the service and HR review form; focused tests passed.
- [ ] Review other approval transitions, assignment, permissions and notification timing against actual code; assess document-deletion consistency separately.
- [ ] Verify training deletion and other current workflows with focused regression tests.

**Product decisions:** HR bypass and any exceptions; intended approval, cancellation and reviewer assignment policies wherever unspecified.

## Technical debt and QA

**Status:** Requires verification. **Priority:** High. **Dependencies:** test environments and scope-specific owners. **Documentation:** frontend `package.json`, `DESIGN.md`, [workflow map](NOTIFICATION-WORKFLOW-MAP.md).

Known prior results: frontend focused lint reported existing unused imports/variables, hook warnings and an undefined `error` reference in Document Management; production build reported stale Browserslist data and large chunks. These were not re-run for this documentation task. Frontend has a notification presentation test file but no `test` script in `package.json`; this does not establish broader test coverage.

- [ ] Reproduce and triage existing lint issues and the Document Management error reference; distinguish existing from new failures.
- [ ] Establish automated frontend test commands and meaningful component/workflow coverage; preserve notification tests.
- [ ] Run responsive, keyboard, accessibility and interaction regression checks across roles and workflows.
- [ ] Assess build warnings, dependencies and bundle size without changing them as part of unrelated work.
- [ ] Verify backend test/type-check and integration coverage in a suitable environment; record results and blockers.

**Product decisions:** prioritize any scope-changing security, reliability or workflow fixes separately.

## Design system compliance

**Status:** Completed for product designer's visual sign-off on Steps 1–4; **Requires verification** for automated and comprehensive browser testing. **Priority:** Ongoing. **Dependencies:** frontend `DESIGN.md` and shared components. **Documentation:** frontend `DESIGN.md`, `AGENTS.md`.

Implemented: tokens, shared patterns and documented designer sign-off. Sign-off is not evidence that every interaction has been automated or browser-tested.

- [ ] Follow `DESIGN.md` for every future frontend feature; reuse tokens, components and formatting.
- [ ] Create a Markdown implementation plan before each new feature or significant UX improvement; include design-system compliance in verification.
- [ ] Document reusable pattern additions centrally and verify responsive and role-specific behavior.

**Product decisions:** approve new patterns or departures where requirements are unclear.

## Proposed sequence

1. Complete cross-role browser acceptance checks and verify migration deployment separately for other environments.
2. Implement the functional Employee Dashboard using verified owner-scoped APIs.
3. Define and implement Staff Movement as the next major feature.
4. Triage the separately scoped performance authorization remediation before performance/appraisal expansion.
6. Continue user-management lifecycle work and remaining workflow improvements as their policy and security dependencies are resolved.
