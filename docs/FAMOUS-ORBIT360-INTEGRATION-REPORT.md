# Famous Orbit360 controlled integration report

**Updated:** 12 December 2026
**Repositories:** `orbit360-FE`, `Orbit360-BE`
**Branch:** `amelia/phase-2` in both repositories
**Outcome:** conflict reconciliation and the loan reviewer eligibility correction are complete and locally verified. The correction aligns loan notifications, loan list/detail/decision access and Authorization Center counts/queues without implementing the planned shared authorization architecture. Both controlled merges remain open and are technically ready for Amelia's targeted review and local merge commits. No commit, push, staging deployment, central-branch acceptance or production acceptance was performed, and four state-changing modules remain explicitly unverified live.

## 1. Controlled merge and recovery state

| Repository | Pre-integration recovery ref | Incoming recovery ref | Expected `MERGE_HEAD` |
| --- | --- | --- | --- |
| Frontend | `recovery/pre-famous-integration-20261208` -> `1c19f9e3` | `recovery/incoming-famous-orbit360-20261208` -> `c7c9a027` | `c7c9a0270137b6cb4e6bcdfba8ce04053b4faaa4` |
| Backend | `recovery/pre-famous-integration-20261208` -> `7c4838f0` | `recovery/incoming-famous-orbit360-20261208` -> `eefb2b4e` | `eefb2b4e6d78886a1d2a839e27e069ff0cbfa324` |

All four frontend and seven backend conflicts were reconciled. No unmerged path remains. The merge index contains automatic incoming changes plus explicitly reconciled conflicts; integration follow-up changes and documentation remain unstaged for targeted review.

## 2. Reused verification evidence

- Recovery references, `HEAD`/`MERGE_HEAD`, branch and open-merge state were previously verified.
- Backend CommonJS: **68/68 passed**.
- Backend TypeScript: **232/232 passed across 28 suites**; backend CommonJS remains **68/68**, for 300 passing tests in the full command.
- Backend `tsc --noEmit` and build passed.
- Frontend lint: **0 errors, 20 warnings**; production build passed with inherited Browserslist-age and large-chunk warnings.
- Both repository unresolved-path checks and conflict-marker searches passed. Final frontend and backend diff checks passed after removing two documentation whitespace defects.
- Comprehensive Staff Movement live acceptance passed in installed Edge against the real Vite frontend, Express backend and local MySQL. It covered same/cross-SBU workflows, all workflow actors, authorization and notification ownership, corrections, negative access, persistence, desktop/mobile navigation, payroll safety and 79 persisted workflow notifications. It was not repeated because subsequent corrections did not invalidate that workflow evidence.

## 3. Additional real-browser/MySQL regression

All additional suites used installed Microsoft Edge, isolated temporary profiles, the actual frontend/backend, and local `orbit360_dev`. Persisted outcomes and direct API denials were checked; no mocked HTTP server was accepted as live evidence.

| Module | Roles/evidence | Result |
| --- | --- | --- |
| Authentication/navigation | Employee, supervisor, HR Officer and HR Manager login/account switching; role navigation, Authorization Center placement, stale-account isolation; Staff Movement mobile drawer and direct-route denial reused | **Pass for evidenced cases**. Explicit logout and every privileged role were not independently exercised in this closeout. |
| Employee Dashboard | Employee, supervisor, HR Officer, HR Manager; personal identity/reporting/SBU, request-state reload, quick actions, notifications, empty/error/retry, account isolation, keyboard focus, 1440/1024/768/390/320 | **Pass** (`tests/employee-dashboard.live.mjs`). |
| HR Analytics | Ordinary employee denial, assigned/mismatched HR Officer, HR Manager; live database metrics, hiring/gender/department/tenure/SBU distributions, filters, manipulated IDs, missing/revoked assignment and permission, privacy, account switching, five widths | **Pass** (`tests/hr-analytics.live.mjs`) for the current D1-A checkpoint. D1-B was not implemented. |
| Leave | Unauthenticated, owner, other employee, supervisor and HR Officer; owner cancellation, approved protection, direct-report decision, cross-record/action denial, persistence and cleanup | **Pass** (`tests/leave-security.live.mjs`), supplemented by dashboard and notification workflow coverage. |
| Cooperatives/Loans | Employee UI submission, persisted status, reviewer notification, scoped HR review UI, direct endpoint denials, Authorization Center list/count, final authorization and requester outcome | **Pass** (`tests/loan-reviewer-scope.live.mjs`). Exact SBU fixtures proved that only a permission-, account-, stage-, maker/checker- and organization-eligible reviewer/approver receives or can act on the task. |
| Training | Employee request, supervisor-stage timing, HR/final workflow notification timing and direct-action toast suppression | **Representative pass** in `tests/notification-workflows.live.mjs`; the full matrix of every approval and rejection branch was not repeated. |
| Exit Requests | Employee UI submission, review/rejection outcome, persistence and notifications | **Representative pass** in the notification suite; every authorization branch was not repeated. |
| Staff Complaints | Submission, eligible HR review path, polling/account isolation, no repeated toast and notifications | **Representative pass**. Full confidentiality enumeration and every resolution branch remain covered only by focused automated checks/documented design, not a complete new browser matrix. |
| Notification Center | Persisted unread count, search/category/status filters, mark read/unread/all-read persistence, preferences, mobile layout, account switching, leave/loan/training/exit/complaint events | **Pass** (`tests/notification-workflows.live.mjs`). |
| Authorization Center | Placement and role navigation plus Staff Movement workflow evidence; representative loan/training/exit/complaint authorization paths | **Pass for evidenced workflows**, not an exhaustive module matrix. |
| Employee Management | Route/code and automated access tests exist | **Unverified live** for creation, record view, maker/checker authorization, org/supervisor selection and notification completion. No narrowly owned end-to-end fixture harness exists. |
| Onboarding | Focused access/notification tests exist | **Unverified live** for initiation through persisted review/authorization and negative transitions. |
| Document Management | Dashboard employee document route opens; automated file-access/deletion tests exist | **Unverified live** for upload/create/deletion authorization and confidential access matrix. |
| Payroll/Payslips | Dashboard quick links, Staff Movement payroll conflict/safety and automated report-access tests exist | **Unverified live** for safe disposable payroll generation/authorization and complete salary boundary matrix. Existing payroll rows were not modified merely to claim coverage. |
| Recruitment/User Management | Incoming functionality was preserved | **Not accepted**. Recruitment is developer-reported complete but unverified; User Management remains under development. |
| Disciplinary/KPI/Performance/Appraisals | Outside Amelia's implementation ownership | **Not integrated/accepted**. Gbenga reports local reconciliation; latest work is not pushed and commit state is unconfirmed. Performance authorization vulnerabilities remain his release responsibility. |

The complete application regression therefore remains incomplete. The four state-changing modules classified above are not reported as passed.

## 4. Corrections made during closeout

- Employee Dashboard quick-action document link corrected from nonexistent `/companydocuments` to `/company-documents`.
- Personal Dashboard and Staff Movement completion pending-leave predicates aligned with canonical `PENDING_APPROVAL`.
- Scoped loan dashboard SQL now qualifies `Loan.status`, `Loan.principal_amount` and `Loan.id`; the employee join had made unqualified aggregate columns ambiguous and caused HTTP 500.
- Loan review and authorization notifications now require the same exact `hr_organizational_scopes` coverage as the existing loan list/detail/decision endpoints. Missing employee identity, missing/invalid scope, ineligible account/employment state, missing permission, wrong stage and maker/checker conflicts all fail closed.
- Authorization Center loan counts and queues now apply the same organizational and maker/checker predicates as the loan workflow endpoints. An account outside the subject employee's SBU cannot see the record in either surface.
- Frontend Authorization Center and access-token refresh error logging now uses the logger's required `{ caller, payload }` contract; this removes the browser page error exposed by repeated isolated-account switching.
- Live harnesses were updated to current `users.employee_id`, current profile/permission fields, current leave approval/rejection routes, canonical leave status, deterministic notification fixtures, isolated login/session clearing and precise locators. Assertions were retained; no security or outcome check was weakened.
- Five already-applied migration files that had acquired working-tree edits during reconciliation were restored exactly to the merged index, preserving released history:
  - `20260228142219-add-companyId-to-payrolls.js`
  - `20260228180302-rename-payrollBatch--approvedBy-to-reviewedBy.cjs`
  - `20261123170500-create-permission-catalog.js`
  - `20261128020000-uppercase-user-profile-and-permission-set-options.js`
  - `20261204100000-uppercase-job-posting-status.js`

## 5. Authoritative user-to-employee identity

- `20261123130000-add-employee-id-to-users.js` adds nullable `users.employee_id`, exact-email backfill, unique index, and FK to `employees.id` with `ON UPDATE CASCADE`/`ON DELETE SET NULL`.
- Models expose a one-to-one user/employee relationship. Authentication middleware and `/auth/me` resolve by the FK; no fuzzy identity search is used there. Inactive accounts are rejected.
- Employee creation/approval provisions the user with `employee_id`; maintenance can change email while preserving the FK. Staff Movement updates organization fields without changing the linked user.
- Local audit: 11 users; 8 linked, 3 active unlinked; 0 invalid links; 0 linked email mismatches; 0 unlinked exact-email matches; 0 employees without a user; 0 duplicate normalized user or employee emails.
- Remaining email-dependent employee resolution exists in `personal-dashboard.service.ts` and notification-preference handling. It is debt, not the shared authorization identity contract.

Conclusion: `users.employee_id` can and should be the authoritative identity mechanism for shared HR authorization. Production still needs environment-wide reconciliation and an explicit policy for legitimately unlinked elevated/service accounts. The shared specification's former D6 email compatibility language requires revision before implementation; the documentation now records that revision.

## 6. Organizational assignment stores

Both separately named `20261205120000` migrations are applied locally:

- `20261205120000-hr-organizational-scopes.cjs`
- `20261205120000-rename-pending-leave-status.js`

`sm_hr_scopes` includes explicit authority, nullable company (deliberate all-SBU), effective dates, active state and grant/revoke attribution. `hr_organizational_scopes` has effective company rows but no authority and a generated uniqueness key. After fixture cleanup both tables had zero rows; there was no local conflict, ambiguous grant or all-SBU grant to reconcile. Non-local data remains unknown.

Approved direction remains: D1-B; `sm_hr_scopes` as initial authoritative physical store behind a neutral model/service; preserve both applied migrations/tables; forward-reconcile data without broadening access; D2 tenant/group boundary remains pending. No store was renamed, removed, consolidated or populated permanently during closeout.

## 7. Migration integrity and compatibility

- Local ledger is applied through `20261205150000-sync-integrated-permission-catalog.js`.
- New forward files are `20261205140000-create-hr-document-deletion-requests.js` and `20261205150000-sync-integrated-permission-catalog.js`.
- Placeholder `[timestamp]-create-hr-document-deletion-requests.js/.ts` entries were never applied and are replaced by the dated forward migration.
- Both `20261205120000` filenames are retained because both are already in the ledger.
- Applied migration rows carry names only; no applied timestamp/checksum is available. Preserved refs and Git comparisons can establish source differences, but cannot reconstruct staging/production execution or cryptographically verify deployed contents.
- The five applied files accidentally modified during integration were restored, so no known applied migration remains rewritten in the final working tree.
- Existing `orbit360_dev` upgrade/migration execution is locally verified and non-destructive. The repository does not contain a complete migration-only base schema; fresh environments rely on the established model sync/seed path before incremental migrations. A full disposable fresh-database bootstrap was not executed in this closeout and remains unverified. Staging/production history is unknown.

No unresolved local applied-migration integrity issue remains. Fresh bootstrap and non-local upgrade verification remain release gates.

## 8. Engineering governance baseline

- Repository-wide backend command: `npm run lint`; reported baseline: **967 findings** including configuration/migrations.
- Backend source command: `npx eslint "src/**/*.ts"`; reported baseline: **92 inherited errors**.
- Final loan-correction lint command: `npx eslint src/dashboard/hr-dashboard/hr-workflow-scope.ts src/features/notifications/notification.events.ts src/features/notifications/notification.recipients.ts src/features/notifications/__tests__/workflow-recipients.test.ts src/pending-authorization/pending-authorization.controller.ts src/pending-authorization/pending-authorization.repository.ts src/pending-authorization/pending-authorization.service.ts src/pending-authorization/__tests__/pending-loan-scope.test.ts`.
- The loan-correction command reports only **6 inherited findings** in `notification.events.ts:428-436` (nested ternary/template rules), outside the new scope-filtering lines. New Prettier findings discovered in the recipient tests were corrected; all other correction files are clean. Rules and assertions were not weakened. The broader integration baseline still contains the previously recorded repository/configuration debt.
- Frontend integration checkpoint: lint **0 errors, 20 warnings**; build passes with inherited Browserslist-age and chunk-size warnings.
- Frontend and backend manifest/lock root dependency declarations now match. The frontend lockfile's stale root `@types/react-router-dom` entry was removed using offline package-lock reconciliation; the production build passed afterward.

Recommended initial CI: backend CommonJS/TypeScript tests, TypeScript check and build; frontend zero-error lint and production build; changed-source backend lint against a verified no-new-violation baseline; migration integrity; security regression; paired frontend/backend compatibility; and architecture validation after the shared foundation exists. GitHub Actions, branch protection, CODEOWNERS and governance infrastructure were not implemented.

## 9. Remaining security findings and ownership

1. **Corrected loan recipient/scope mismatch:** loan review/authorization delivery and Authorization Center visibility now use the same exact effective organizational coverage and maker/checker constraints as the action endpoints. Unit/service coverage and the disposable Edge/MySQL workflow passed; no broad shared-architecture implementation was introduced.
2. **Performance record authorization — Gbenga:** known authentication/record-level authorization vulnerabilities remain a release blocker for that module.
3. **System-wide organizational authorization:** modules still use different scope mechanisms. D2 and the shared service must be completed before broad production claims.
4. **Unlinked accounts/remaining email lookup:** classify unlinked accounts in every environment and remove email identity from authorization-sensitive consumers.
5. **Unverified state-changing modules:** Employee Management, Onboarding, Document Management and Payroll need owned live security/workflow acceptance.

## 10. Backlog reconciliation and project sequence

`PROJECT-TODO.md` now distinguishes historical evidence, local/incoming availability, developer-reported work, technical verification, product acceptance, central integration acceptance and production readiness. It adds planned workstreams for shared authorization, engineering governance and enterprise registration/account provisioning, preserves developer ownership, records D1/D3-D10 approved and D2 pending, and defines Phases A-E from stabilization through production readiness.

## 11. Evidence and cleanup

Screenshots/results:

- `orbit360-FE/test-results/staff-movement-rev5`
- `orbit360-FE/test-results/employee-dashboard`
- `orbit360-FE/test-results/hr-analytics`
- `orbit360-FE/test-results/notification-rev5`
- `orbit360-FE/test-results/leave-security`
- `orbit360-FE/test-results/loan-reviewer-scope`

All disposable records created by the dedicated suites were cleaned by exact ID/ownership logic. Final Staff Movement fixture removal completed successfully after the loan run. The post-cleanup database audit returned `sm_hr_scopes=0`, `hr_organizational_scopes=0`, fixture companies `=0` and fixture users `=0`. No listener remained on ports 3000, 4000, 5173, 5174 or 4173. Generated screenshots are evidence only and remain ignored/untracked; they must not be staged unless Amelia explicitly chooses to retain them.

## 12. Commit-readiness decision

The loan recipient/scope contradiction is corrected and verified. Full backend tests (68 CommonJS plus 232 TypeScript), TypeScript/build, frontend zero-error lint, frontend production build, the exact-scope Edge/MySQL loan workflow, fixture cleanup and service shutdown all pass. Both open merges are therefore **technically ready for Amelia's targeted review and local merge commits**. No shared authorization implementation was started, and nothing was staged, committed or pushed by this closeout.

This establishes technical integration commit readiness only. Employee Management, Onboarding, Document Management and Payroll/Payslips still lack complete live state-changing acceptance, so this report does not claim full application regression, product acceptance, staging acceptance or production readiness.

Recommended merge commit messages after Amelia reviews the targeted staging set:

- Frontend: `Merge famous-orbit360 into amelia/phase-2 with verified UI reconciliation`
- Backend: `Merge famous-orbit360 into amelia/phase-2 with verified workflow reconciliation`

Do not use `git add .`. Exact targeted staging commands and final status are provided in the handoff after the last verification pass.

Targeted frontend staging command:

```powershell
git add -- package-lock.json src/api/apiClient.js src/pages/authorization-center/use-pending-authorizations.js src/pages/employee-portal/dashboard/PersonalDashboard.jsx tests/employee-dashboard.live.mjs tests/hr-analytics.live.mjs tests/leave-security.live.mjs tests/loan-reviewer-scope.live.mjs tests/notification-workflows.live.mjs tests/staff-movement.live.mjs tests/staff-movement.rev6.live.mjs
```

Targeted backend staging command (literal pathspec mode safely includes the two placeholder filenames containing brackets):

```powershell
git --literal-pathspecs add -- .gitignore docs/FAMOUS-ORBIT360-INTEGRATION-REPORT.md docs/NOTIFICATIONS.md docs/PROJECT-TODO.md docs/SHARED-HR-ORGANIZATIONAL-AUTHORIZATION.md migrations/[timestamp]-create-hr-document-deletion-requests.js migrations/[timestamp]-create-hr-document-deletion-requests.ts migrations/20261205140000-create-hr-document-deletion-requests.js migrations/20261205150000-sync-integrated-permission-catalog.js package.json src/dashboard/hr-dashboard/hr-workflow-scope.ts src/dashboard/personal-dashboard.service.ts src/db/seed-hr-analytics-test-access-dev.ts src/db/seed-staff-movement-fixtures-dev.ts src/features/employee/__tests__/employee-sbu.notifications.test.ts src/features/leave/__tests__/leave.notifications.test.ts src/features/loans/loan.repository.ts src/features/notifications/__tests__/workflow-integrations.test.ts src/features/notifications/__tests__/workflow-recipients.test.ts src/features/notifications/notification.events.ts src/features/notifications/notification.recipients.ts src/features/staff-movement/__tests__/staff-movement.completion.test.ts src/features/staff-movement/staff-movement.authority.ts src/features/staff-movement/staff-movement.completion.ts src/features/staff-movement/staff-movement.events.ts src/features/staff-movement/staff-movement.intake.ts src/features/staff-movement/staff-movement.portal.ts src/features/staff-movement/staff-movement.service.ts src/pending-authorization/__tests__/pending-loan-scope.test.ts src/pending-authorization/pending-authorization.controller.ts src/pending-authorization/pending-authorization.repository.ts src/pending-authorization/pending-authorization.service.ts tests/leave-documents.test.cjs tests/onboarding-access.test.cjs
```

## Appendix A. Exact final `git status --short`

Frontend (`orbit360-FE`):

```text
warning: unable to access 'C:\Users\kelly/.config/git/ignore': Permission denied
warning: unable to access 'C:\Users\kelly/.config/git/ignore': Permission denied
M  jsconfig.json
MM package-lock.json
M  package.json
A  src/Jobberman.jpg
MM src/api/apiClient.js
M  src/api/apiRoutes.js
M  src/api/company.service.js
M  src/api/department.service.js
M  src/api/employee.service.js
M  src/api/exit.service.js
M  src/api/job-role.service.js
A  src/api/jobberman.service.js
M  src/api/leave.service.js
M  src/api/loan.service.js
M  src/api/payroll.service.js
M  src/api/recruitment.service.js
M  src/api/training.service.js
M  src/api/user.service.js
M  src/components/ClientGate.jsx
D  src/components/EmployeeGate.jsx
D  src/components/EmployeeLogin.jsx
M  src/components/ImageLibrary.jsx
M  src/components/Logo.jsx
M  src/components/PWAInstallPrompt.jsx
M  src/components/dashboard/DashboardStats.jsx
M  src/components/dashboard/UpcomingTasks.jsx
M  src/components/email/EmailComposer.jsx
M  src/components/email/EmailScheduler.jsx
M  src/components/email/EmailTemplates.jsx
M  src/components/expenses/ExpenseInvoice.jsx
M  src/components/expenses/ExpenseRequestForm.jsx
M  src/components/issues/IssueCard.jsx
M  src/components/issues/IssueForm.jsx
A  src/components/leave/EmployeeLeaveRequests.jsx
A  src/components/leave/LeaveReviewDetails.jsx
M  src/components/payroll/PayrollCalculator.jsx
M  src/components/payroll/PayrollGenerator.jsx
M  src/components/performance/CheckInScheduler.jsx
M  src/components/performance/DevelopmentPlanning.jsx
M  src/components/performance/EngagementCenter.jsx
M  src/components/performance/FeedbackCenter.jsx
M  src/components/performance/GoalManagement.jsx
M  src/components/performance/PerformanceAnalytics.jsx
M  src/components/performance/PerformanceDashboard.jsx
M  src/components/performance/RecognitionHub.jsx
M  src/components/projects/ProjectForm.jsx
M  src/components/recruitment/ApplicantForm.jsx
M  src/components/recruitment/ApplicationPipeline.jsx
M  src/components/recruitment/PublicApplicationForm.jsx
M  src/components/scrollboard/ScrollObject.jsx
M  src/components/scrollboard/TextFormatToolbar.jsx
M  src/components/scrollboard/Toolbar.jsx
M  src/components/selfservice/LeaveManagement.jsx
M  src/components/selfservice/LeaveRequestForm.jsx
M  src/components/sprints/SprintHeader.jsx
A  src/components/ui/JobbermanIcon.jsx
M  src/components/ui/button.jsx
M  src/components/ui/command.jsx
M  src/components/ui/dialog.jsx
M  src/components/ui/popover.jsx
M  src/components/ui/sonner.jsx
M  src/components/ui/toast.jsx
M  src/components/ui/use-toast.jsx
M  src/pages/ApprovalActionDialog.jsx
M  src/pages/ApprovalQueue.jsx
M  src/pages/CompanyDocuments.jsx
M  src/pages/DocumentManagement.jsx
M  src/pages/EmployeeDocuments.jsx
M  src/pages/ExitApprovals.jsx
M  src/pages/ExitManagement.jsx
M  src/pages/HRDashboard.jsx
M  src/pages/Layout.jsx
M  src/pages/LeaveApprovals.jsx
M  src/pages/LeaveManagement.jsx
M  src/pages/Onboarding.jsx
M  src/pages/Payroll.jsx
A  src/pages/PublicJobView.jsx
M  src/pages/Recruitment.jsx
M  src/pages/RecruitmentApprovals.jsx
M  src/pages/RequestTraining_NEW.jsx
D  src/pages/RequestTraining_UPDATED.jsx
D  src/pages/UserManagement.jsx
A  src/pages/audit/audit-leaves.jsx
A  src/pages/authorization-center/authorization-actions.js
M  src/pages/authorization-center/authorization-center-dialog.jsx
M  src/pages/authorization-center/authorization-center.util.js
A  src/pages/authorization-center/authorization-constants.js
A  src/pages/authorization-center/authorization-item-loaders.js
A  src/pages/authorization-center/authorization-permissions.js
M  src/pages/authorization-center/index.jsx
M  src/pages/authorization-center/request-details-view/index.jsx
A  src/pages/authorization-center/request-details-view/modules/company.js
A  src/pages/authorization-center/request-details-view/modules/department.js
M  src/pages/authorization-center/request-details-view/modules/index.js
A  src/pages/authorization-center/request-details-view/modules/job-role.js
R  src/pages/authorization-center/request-details-view/modules/payroll-batch.jsx -> src/pages/authorization-center/request-details-view/modules/payroll-batch.js
A  src/pages/authorization-center/request-details-view/modules/user.js
M  src/pages/authorization-center/request-details-view/shared/formatters.js
M  src/pages/authorization-center/transaction-table.jsx
AM src/pages/authorization-center/use-pending-authorizations.js
 M src/pages/employee-portal/dashboard/PersonalDashboard.jsx
M  src/pages/employees/employee-bio-data-table.jsx
M  src/pages/employees/employee-form.jsx
M  src/pages/employees/employees-page.jsx
D  src/pages/employees/welcome-dialog.jsx
M  src/pages/hr-portal/training-request-review/training-request-review-form.jsx
M  src/pages/index.jsx
M  src/pages/login/Login.jsx
A  src/pages/login/PasswordSetup.jsx
A  src/pages/user-management/companies.jsx
A  src/pages/user-management/departments.jsx
A  src/pages/user-management/job-roles.jsx
A  src/pages/user-management/new-user-form.tsx
A  src/pages/user-management/user-access-denied.tsx
A  src/pages/user-management/user-change-management.jsx
M  src/state/context.jsx
M  src/utils/local-storage.util.js
A  src/utils/route-guard.tsx
M  tailwind.config.js
 M tests/employee-dashboard.live.mjs
 M tests/hr-analytics.live.mjs
 M tests/leave-security.live.mjs
 M tests/notification-workflows.live.mjs
 M tests/staff-movement.live.mjs
 M tests/staff-movement.rev6.live.mjs
M  tsconfig.json
M  vite.config.js
?? tests/loan-reviewer-scope.live.mjs
```

Backend (`Orbit360-BE`):

```text
warning: unable to access 'C:\Users\kelly/.config/git/ignore': Permission denied
warning: unable to access 'C:\Users\kelly/.config/git/ignore': Permission denied
MM .gitignore
M  AGENTS.md
A  config/default.json
M  config/development.json
M  config/production.json
M  docs/LEAVE-MANAGEMENT-SECURITY-REMEDIATION.md
M  docs/NOTIFICATION-WORKFLOW-MAP.md
 M docs/NOTIFICATIONS.md
 M docs/PROJECT-TODO.md
 M docs/SHARED-HR-ORGANIZATIONAL-AUTHORIZATION.md
M  env.sample
M  eslint.config.js
A  migrations/20261123130000-add-employee-id-to-users.js
A  migrations/20261123170500-create-permission-catalog.js
A  migrations/20261124152800-remove-job-role-and-department-from-users.js
A  migrations/20261124160000-rename-user-role-to-account-type.js
A  migrations/20261128000000-rename-user-account-type-to-profile-type.js
A  migrations/20261128010000-add-user-permission-set-and-rename-profile-admin.js
A  migrations/20261128020000-uppercase-user-profile-and-permission-set-options.js
A  migrations/20261201130000-add-employee-directory-permission.js
A  migrations/20261201140000-create-user-change-requests.js
A  migrations/20261201150000-add-user-change-original-state-hash.js
A  migrations/20261201160000-add-user-access-version.js
A  migrations/20261201170000-add-audit-leave-permission.js
A  migrations/20261201180000-create-password-setup-tokens.js
A  migrations/20261201181000-allow-unset-local-password.js
A  migrations/20261202100000-add-failed-login-attempts.js
A  migrations/20261203100000-add-job-role-approval.js
A  migrations/20261203110000-user-creation-requests.js
A  migrations/20261203120000-department-approval.js
A  migrations/20261203130000-company-approval.js
A  migrations/20261203140000-add-authorization-review-notes.js
A  migrations/20261204100000-uppercase-job-posting-status.js
A  migrations/20261205120000-rename-pending-leave-status.js
A  migrations/20261205130000-remove-google-id-from-users.js
MD migrations/[timestamp]-create-hr-document-deletion-requests.js
MD migrations/[timestamp]-create-hr-document-deletion-requests.ts
M  package-lock.json
MM package.json
M  src/app.ts
A  src/audit-log/audit-log.controller.ts
A  src/audit-log/audit-log.provider.ts
A  src/audit-log/audit-log.repository.ts
A  src/audit-log/audit-log.routes.ts
M  src/config/env.ts
M  src/dashboard/__tests__/personal-dashboard.test.ts
M  src/dashboard/dashboard.repository.ts
 M src/dashboard/hr-dashboard/hr-workflow-scope.ts
 M src/dashboard/personal-dashboard.service.ts
M  src/db/grant-staff-movement-test-access-dev.ts
 M src/db/seed-hr-analytics-test-access-dev.ts
MM src/db/seed-staff-movement-fixtures-dev.ts
M  src/db/setup-seed-db-dev.ts
M  src/db/setup-seed-db.ts
M  src/db/sync.ts
M  src/features/authentication/auth.controller.ts
M  src/features/authentication/auth.middleware.ts
D  src/features/authentication/auth.repository.ts
M  src/features/authentication/auth.routes.ts
M  src/features/authentication/auth.utils.ts
A  src/features/authentication/login-attempt.provider.ts
A  src/features/authentication/login-attempt.service.ts
A  src/features/authentication/password-setup-token.model.ts
A  src/features/authentication/password-setup.controller.ts
A  src/features/authentication/password-setup.provider.ts
A  src/features/authentication/password-setup.service.ts
M  src/features/authentication/token.util.ts
A  src/features/company/company-assignment.provider.ts
A  src/features/company/company-assignment.service.ts
A  src/features/company/company-change-request.model.ts
A  src/features/company/company-change.controller.ts
A  src/features/company/company-change.provider.ts
A  src/features/company/company-change.service.ts
M  src/features/company/company.controller.ts
M  src/features/company/company.model.ts
M  src/features/company/company.repository.ts
M  src/features/company/company.routes.ts
D  src/features/company/company.validators.ts
A  src/features/department/department-assignment.provider.ts
A  src/features/department/department-assignment.service.ts
A  src/features/department/department-change-request.model.ts
A  src/features/department/department-change.controller.ts
A  src/features/department/department-change.provider.ts
A  src/features/department/department-change.service.ts
M  src/features/department/department.controller.ts
M  src/features/department/department.model.ts
M  src/features/department/department.repository.ts
M  src/features/department/department.routes.ts
D  src/features/department/department.validators.ts
 M src/features/employee/__tests__/employee-sbu.notifications.test.ts
M  src/features/employee/employee-draft.model.ts
M  src/features/employee/employee.controller.ts
M  src/features/employee/employee.model.ts
M  src/features/employee/employee.repository.ts
M  src/features/employee/employee.routes.ts
M  src/features/employee/employee.service.ts
M  src/features/exit/__tests__/exit.notifications.test.ts
A  src/features/exit/exit-decision.provider.ts
A  src/features/exit/exit-decision.service.ts
M  src/features/exit/exit.controller.ts
M  src/features/exit/exit.model.ts
M  src/features/exit/exit.routes.ts
M  src/features/exit/exit.validators.ts
M  src/features/hr-document/hr-document.controller.ts
M  src/features/hr-document/hr-document.routes.ts
M  src/features/hr-document/hr-document.service.ts
M  src/features/job-application/job-posting.controller.ts
M  src/features/job-application/job-posting.model.ts
A  src/features/job-role/job-role-assignment.provider.ts
A  src/features/job-role/job-role-assignment.service.ts
A  src/features/job-role/job-role-change-request.model.ts
A  src/features/job-role/job-role-change.controller.ts
A  src/features/job-role/job-role-change.provider.ts
A  src/features/job-role/job-role-change.service.ts
A  src/features/job-role/job-role-permission.controller.ts
A  src/features/job-role/job-role-permission.provider.ts
A  src/features/job-role/job-role-permission.service.ts
M  src/features/job-role/job-role.controller.ts
M  src/features/job-role/job-role.model.ts
M  src/features/job-role/job-role.repository.ts
M  src/features/job-role/job-role.routes.ts
D  src/features/job-role/job-role.validators.ts
MM src/features/leave/__tests__/leave.notifications.test.ts
A  src/features/leave/audit-leave.controller.ts
A  src/features/leave/audit-leave.provider.ts
A  src/features/leave/audit-leave.repository.ts
A  src/features/leave/audit-leave.service.ts
A  src/features/leave/leave-access.provider.ts
A  src/features/leave/leave-access.service.ts
M  src/features/leave/leave-balance.service.ts
A  src/features/leave/leave-decision.provider.ts
A  src/features/leave/leave-decision.service.ts
A  src/features/leave/leave-document.provider.ts
A  src/features/leave/leave-document.service.ts
M  src/features/leave/leave.controller.ts
M  src/features/leave/leave.model.ts
M  src/features/leave/leave.routes.ts
M  src/features/leave/leave.validators.ts
M  src/features/loans/loan.controller.ts
 M src/features/loans/loan.repository.ts
M  src/features/loans/loan.routes.ts
M  src/features/loans/loan.validators.ts
M  src/features/notifications/__tests__/notification.api.test.ts
M  src/features/notifications/__tests__/test-helpers.ts
 M src/features/notifications/__tests__/workflow-integrations.test.ts
MM src/features/notifications/__tests__/workflow-recipients.test.ts
 M src/features/notifications/notification.events.ts
MM src/features/notifications/notification.recipients.ts
M  src/features/onboarding/onboarding.controller.ts
M  src/features/payroll/payroll.controller.ts
M  src/features/payroll/payroll.routes.ts
M  src/features/payroll/reports/payroll-report.controller.ts
M  src/features/payroll/reports/payroll-report.routes.ts
M  src/features/permissions/index.ts
M  src/features/permissions/permission.model.ts
M  src/features/recruitment/job-posting.model.ts
M  src/features/recruitment/recruitment.controller.ts
M  src/features/recruitment/recruitment.routes.ts
MM src/features/staff-movement/__tests__/staff-movement.completion.test.ts
M  src/features/staff-movement/__tests__/staff-movement.configuration.test.ts
M  src/features/staff-movement/__tests__/staff-movement.revised.test.ts
M  src/features/staff-movement/__tests__/staff-movement.service.test.ts
MM src/features/staff-movement/staff-movement.authority.ts
MM src/features/staff-movement/staff-movement.completion.ts
MM src/features/staff-movement/staff-movement.events.ts
MM src/features/staff-movement/staff-movement.intake.ts
 M src/features/staff-movement/staff-movement.portal.ts
M  src/features/staff-movement/staff-movement.scope.ts
MM src/features/staff-movement/staff-movement.service.ts
M  src/features/training/__tests__/training-request.notifications.test.ts
M  src/features/training/training-request.controller.ts
M  src/features/training/training-request.model.ts
M  src/features/training/training-request.routes.ts
M  src/features/training/training-request.service.ts
A  src/features/users/user-change-request.controller.ts
A  src/features/users/user-change-request.model.ts
A  src/features/users/user-change-request.provider.ts
A  src/features/users/user-change-request.repository.ts
A  src/features/users/user-change-request.service.ts
M  src/features/users/user.controller.ts
M  src/features/users/user.model.ts
A  src/features/users/user.repository.provider.ts
M  src/features/users/user.repository.ts
M  src/features/users/user.router.ts
A  src/features/users/user.service.ts
A  src/features/users/user.util.ts
D  src/features/users/user.validation.ts
A  src/features/users/user.validator.ts
MM src/pending-authorization/pending-authorization.controller.ts
MM src/pending-authorization/pending-authorization.repository.ts
MM src/pending-authorization/pending-authorization.service.ts
M  src/swagger/index.yaml
M  src/types/express.d.ts
A  src/types/repository-params.type.ts
A  src/utils/approval.util.ts
M  src/utils/check-permission.ts
M  src/utils/request-query-parser.ts
A  tests/audit-leave.test.cjs
A  tests/audit-log.repository.test.cjs
A  tests/auth-access-version.test.cjs
A  tests/elevated-permissions.test.cjs
A  tests/employee-directory.test.cjs
A  tests/employee-password-setup.test.cjs
A  tests/hr-document-file-access.test.cjs
A  tests/integration/authorization-decision-routes.test.cjs
A  tests/integration/job-role-change-mysql.test.cjs
A  tests/integration/leave-decision-signin-mysql.test.cjs
A  tests/integration/leave-mysql.test.cjs
A  tests/integration/login-lockout-mysql.test.cjs
A  tests/integration/password-setup-mysql.test.cjs
A  tests/integration/remove-google-id-mysql.test.cjs
A  tests/integration/user-change-mysql.test.cjs
A  tests/job-role-change.test.cjs
A  tests/job-role-permission.test.cjs
A  tests/leave-access.test.cjs
AM tests/leave-documents.test.cjs
A  tests/login-attempt.test.cjs
AM tests/onboarding-access.test.cjs
A  tests/payroll-report-access.test.cjs
A  tests/pending-leave-access.test.cjs
A  tests/pending-payroll-exit-access.test.cjs
A  tests/pending-training-access.test.cjs
A  tests/pending-user-authorization.test.cjs
A  tests/user-admin-data-boundaries.test.cjs
A  tests/user-change-approval.test.cjs
A  tests/user-change-flow.test.cjs
A  tests/user-change-rejection.test.cjs
A  tests/user-change-request.service.test.cjs
A  tests/user-change-review.test.cjs
A  tests/user-change-routes.test.cjs
M  tsconfig.json
?? docs/FAMOUS-ORBIT360-INTEGRATION-REPORT.md
?? migrations/20261205140000-create-hr-document-deletion-requests.js
?? migrations/20261205150000-sync-integrated-permission-catalog.js
?? src/pending-authorization/__tests__/
```
