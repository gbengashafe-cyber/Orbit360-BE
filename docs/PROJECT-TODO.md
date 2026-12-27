# ORBIT 360 project backlog

**Shared authorization preservation checkpoint (15 Dec 2026):** shared HR organizational authorization implementation is paused pending coordination with the lead developer, who intends to implement the shared mechanism and introduce user/employee organizational scope fields. The incomplete, unapproved and not live-browser-verified work is preserved on `review/shared-hr-authorization` at backend commit `0953f3e` and frontend commit `1954314`; these are review checkpoints, not implementation-completion claims. The guarded restoration of the local `orbit360_dev` database completed successfully, and database compatibility with backend development checkpoint `53c8f70` was confirmed. The existing verified `users.employee_id` relationship remains the authoritative employee identity. D2 and dedicated database isolation remain unresolved; customer-provided client infrastructure does not by itself confirm one dedicated database per customer. Amelia must not resume this implementation before ownership and architecture coordination. Engineering governance is now active: G1 is the documentation-only foundation, while G2 and later stages remain unstarted.

**Famous Orbit360 controlled integration (12 Dec 2026):** conflict reconciliation and the loan reviewer eligibility correction are complete. Dedicated installed-Edge/MySQL suites now evidence Staff Movement, Employee Dashboard, HR Analytics, Notification/Authorization workflows, Leave security and exact-scope loan review/authorization. Employee Management, Onboarding, Document Management and Payroll/Payslip state-changing journeys do not yet have complete live acceptance and remain explicitly unverified. Both merges remain open and technically ready for Amelia's targeted local merge commits; no commit, push, central-branch acceptance, staging/production verification or product-owner acceptance is claimed. Evidence: [integration report](FAMOUS-ORBIT360-INTEGRATION-REPORT.md).

**Employee Management and Onboarding stabilization (22 Dec 2026):** development verification is complete for the owned local scope. Installed Edge against the actual frontend, backend and `orbit360_dev` proved HR Officer employee creation, HR Manager maker/checker authorization, persisted account creation with authoritative `users.employee_id` linkage and password-setup token, private onboarding-file persistence across reload, manager review, terminal-transition denial, supervisor discovery and approval of a direct-report leave, ordinary-employee denial, 390px layouts and exact fixture cleanup. The implementation replaces onboarding `blob:` URLs with private server storage, fixes the reviewer client/backend method mismatch, improves shared forms/tables/states/actions, and derives leave creation from authenticated `employeeRecord.id` without email fallback. Twenty-eight focused backend tests, changed-file lint and both production builds passed; frontend full lint retained 19 inherited warnings, while backend full lint remains blocked by its repository-wide baseline (1,007 findings) and the changed backend files pass lint. Screenshots are under frontend `test-results/employee-onboarding/`. No migration or new authorization mechanism was introduced. Product acceptance, non-local role/scope configuration and a decision on distinct onboarding reviewer assignment remain outstanding.

**Document Management stabilization (22 Dec 2026):** development verification is complete for the owned local scope; product acceptance and non-local storage configuration remain outstanding. New uploads use private storage (`storage/hr-documents`, opaque keys) through the `PrivateDocumentStorage` helper extracted from onboarding; no migration or new authorization mechanism was added. Corrected defects: employee downloads opened a frontend URL instead of the file; created subfolders never appeared; the pending-deletion state never showed; `PUT` accepted storage path, owner and identifier changes; submitted onboarding files were listed to every document manager regardless of onboarding permission or organizational scope, and could not be opened; approval was recorded before, and independently of, the deletion; deleted documents left their file on disk; and a reviewer could approve their own deletion request, unlike every other maker/checker workflow. Installed Edge against the actual frontend, backend and `orbit360_dev` passed 14 scenario groups across HR Officer, HR Manager, Employee, Supervisor and anonymous access (frontend `tests/document-management.live.mjs`, screenshots under `test-results/document-management/`) with exact fixture cleanup.

- **Closeout decisions (22 Dec 2026):** deletion approval stays independent, using existing `APPROVE_DOCUMENT_DELETION` holders with no self-approval. Submitted and approved onboarding files are listed under Onboarding Documents for `MANAGE_ONBOARDING` users within their HR scope; Onboarding still owns the records. Uploads accept PDF, Word, Excel, PowerPoint, text, CSV, PNG and JPEG up to 50 MB, and the content must match the extension. Unused `EmployeeDocuments.jsx` and `ApprovalActionDialog.jsx` were removed; `/EmployeeDocuments` still redirects to the Document hub.
- **Legacy files:** direct `/documents/...` links require sign-in and an exactly matching document record, which must be public or the user must hold `MANAGE_DOCUMENTS` (the same rule as the authorized API). Similar names that MySQL treats as equal no longer match. Existing files, records and authorized downloads are unchanged. Approving deletion of a legacy record makes its file unreachable through the application but leaves it on disk.
- **Production release blockers (Document Management must not go live until each is verified in production):**
  - [ ] **BLOCKER — storage migration:** copy existing HR and onboarding files to persistent, writable, backed-up folders outside `public_html`, set `hrDocuments.storagePath` and `onboardingDocuments.storagePath` to their absolute paths (for example in a server-only `config/local.json`), and confirm existing documents still open. Existing `public/documents/` files must be preserved and kept off the web.
  - [ ] **BLOCKER — web exposure:** `.cpanel.yml` deploys the whole backend under `public_html`. Confirm from outside the server that `.env`, `src/`, `config/`, `logs/`, `payroll-reports/`, `storage/` and `public/documents/` are refused, or move the application root out of `public_html`. The `.htaccess` files in `storage/` and `public/documents/` work only on Apache-compatible hosts that allow overrides, and are a second layer.
  - [ ] **BLOCKER — malware scanning:** scan uploads before they can be downloaded. Type and content checks do not detect malicious documents.
- **Open gap — company scope (plan approved, not implemented):** HR documents and folders record no company, so neither the document API nor legacy links can limit them by company: public documents reach every signed-in employee, and any `MANAGE_DOCUMENTS` user can open every private one. Onboarding files are company-scoped. `created_by` is optional and shows who uploaded, not which company a document belongs to, so it is not a safe substitute. Product approval of the plan below was given on 24 Dec 2026, including company-limited items in group-wide folders, hiding unclassified shared documents from employees once enforcement is on, and audited scope changes separate from moves. Planning is closed; implementation has not started and stays blocked on the prerequisites.
  - [x] **Planning and product approval** (24 Dec 2026).
  - [ ] **Prerequisites (blocking):** lead developer approval, and alignment with the paused shared HR authorization work. Proposed: one document-access helper over the existing `HrOrganizationalScopeService` (as Onboarding uses), so the shared mechanism can replace it in one place.
  - [ ] **Ownership model:** documents and folders each carry an explicit scope: `COMPANY` (with a company), `GROUP`, or `UNCLASSIFIED`. Existing records start as `UNCLASSIFIED`; a missing company never means group-wide. Requires one migration on `hr_documents` and `hr_folders`.
  - [ ] **Permissions:** an organizational assignment, including a group-wide one, never replaces a module permission. Managing needs `MANAGE_DOCUMENTS` and deletion review needs `APPROVE_DOCUMENT_DELETION`, each with an active assignment covering the item. Onboarding files keep `MANAGE_ONBOARDING` and their own scope rules.
  - [ ] **Read rules:** employees open shared documents that are `GROUP` or belong to their company. Authorized HR also open private documents of the companies they cover; private `GROUP` documents need a group-wide assignment. Lists, details, downloads, legacy links and visible folders use the same helper.
  - [ ] **Counts, search and deletion previews:** folder counts, search results and totals include only items the user may see. A deletion preview lists only visible items; if a folder also holds items the user does not cover, the request or approval is refused with a general message that does not reveal their names, number or company.
  - [ ] **Folders and inheritance:** folders are company-owned or group-wide. New documents and subfolders inherit the folder's scope by default. A `GROUP` folder may also hold items explicitly limited to one company; a company folder holds only that company's items.
  - [ ] **Write rules:** creating or changing an item needs coverage of its scope; creating, editing, sharing or deleting `GROUP` items needs a group-wide assignment. A move needs coverage of source and destination and, for a folder, everything inside it. Moves never change scope silently: incompatible moves are refused, and changing scope is a separate, audited action needing coverage of both scopes.
  - [ ] **Deletion:** the requester must cover the item, and for a folder everything inside it. Reviewers are company approvers covering it or group-level approvers; `GROUP` items need a group-level approver. Self-approval stays blocked, eligibility is rechecked at the decision, and only eligible reviewers see or are notified of a request.
  - [ ] **Classification of existing records:** (1) back up, then inventory documents, folders and missing files; (2) HR users with `MANAGE_DOCUMENTS` and a group-wide assignment classify each record explicitly, folders first, with the uploader shown only as a hint; (3) audit who classified what; (4) enable enforcement only after review. Unclassified items are then hidden from employees and company-level HR, visible to those classifiers, and cannot be shared, moved or deleted. Files, paths and record identifiers are not changed.
  - [ ] **Interface:** scope field on upload and folder creation (inherited by default, group-wide offered only to authorized HR), scope labels and filter, and an unclassified queue.
  - [ ] **Rollout:** migrate, classify, then enforce. First confirm active assignments for every document manager and reviewer, and that each company and the group have an eligible reviewer other than the requester.
  - [ ] **Verify:** two-company and group-wide matrix for every rule above (API and Edge/MySQL), including group-wide assignment without permission, no or expired assignment, inheritance, refused moves, counts, search and deletion previews, group-level review, self-approval, mixed-scope folder deletion, unclassified records, and migration up/down.
- **Deletion reviewers:** grant `APPROVE_DOCUMENT_DELETION` to at least two active users, otherwise the only reviewer's own requests stay pending (`orbit360_dev` has one).
- **Notification `500`s (22 Dec 2026, 11:36:59):** the logged message is returned only for a Sequelize connection error, and both requests failed at 11.2–12.0 s, matching mysql2's 10 s connection timeout (reproduced: `ETIMEDOUT` at 10.04 s). Every other request in that window was also slow (up to 13.8 s), and MySQL never reached its connection limit, so this was a local stall while opening new connections, not a notification defect. What caused the stall is not recorded. The error handler now logs the underlying database error name and code; responses are unchanged.
- **Outside this module:** onboarding (20 MB) and leave uploads have no file-type validation.
- **Closeout verification:** 15 document live scenario groups and the onboarding live regression passed on installed Edge/MySQL with exact cleanup; backend `tests/` and 66 notification database tests passed.

**Employee Dashboard closeout (5 Dec 2026):** development is complete for the approved scope, and Amelia has accepted the existing implementation following her visual and product-owner review. Existing automated and live verification remains authoritative; this acceptance does not claim that Amelia independently repeated every recorded scenario. Evidence: [employee dashboard specification](EMPLOYEE-DASHBOARD-UX.md).

**HR Analytics Dashboard closeout (7 Dec 2026; UX1 accepted 18 Dec 2026):** approved D1–D5 and the approved UX1 corrections are implemented and live-verified against the real frontend, backend, Edge and local MySQL database. The corrections retain fail-closed organizational scope and metric semantics while improving hierarchy, required-period behavior, chart accessibility, data-completeness context, dependent-filter guidance, zero states and mobile readability. Amelia manually reviewed and accepted the product experience on 18 Dec 2026; existing verification evidence remains authoritative, and non-local deployment remains separate. Evidence: [HR Analytics Dashboard specification](HR-ANALYTICS-DASHBOARD.md).

**Staff Movement closeout (4 Dec 2026):** the product owner has accepted the restored Revision 6 workflow and user experience. Staff Movement development is complete for the approved scope. Existing automated and live evidence remains authoritative; final acceptance was a product review, not a repeat of every recorded scenario. Production deployment, organization data, statutory decisions and the documented limitations below remain separate. Evidence: [Revision 6](STAFF-MOVEMENT-REVISION-6.md), [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) and [handover](STAFF-MOVEMENT-CODEX-HANDOVER.md).

Canonical backlog for both repositories. Evidence is a source-code/documentation review, not proof of end-to-end operation. Update status, tasks, dependencies, blockers, decisions and verification as work proceeds. Do not mark a feature complete without appropriate verification. Read the relevant feature specification before planning; where none exists, identify the missing specification and obtain decisions before implementing.

Statuses: **Completed**, **Partially implemented**, **Pending**, **Blocked**, **Requires product decision**, **Requires verification**. Priorities below are proposed sequencing, not approved scope. Product decisions and permissions remain unchanged.

Full regression is tracked in [FULL-REGRESSION-TEST-PLAN.md](FULL-REGRESSION-TEST-PLAN.md); execution is incomplete. The confirmed Leave cancellation IDOR and related Leave read scoping gap were remediated and focused-live-verified on 4 Dec 2026; see the [security record](LEAVE-MANAGEMENT-SECURITY-REMEDIATION.md).

## Coordinated active roadmap

The three workstreams below run in coordination. Sequence indicates current priority, not permission to bypass ownership, product decisions, security gates or verification.

### A. Engineering Governance

- [x] **G0 — Preserve shared authorization and restore baseline:** preserve the incomplete review checkpoints, return both repositories to `amelia/phase-2`, restore local database compatibility with backend checkpoint `53c8f70`, and record revised ownership.
- [x] **G1 — Engineering foundation and agent instructions:** establish [architecture](ARCHITECTURE.md), [engineering standards](ENGINEERING-STANDARDS.md), [integration strategy](INTEGRATION-STRATEGY.md) and [regression policy](REGRESSION-TEST-PLAN.md); align `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` in both repositories. Documentation only; no application or enforcement change.
- [ ] **G2 — Automated architecture, security, migration and regression checks:** implement approved local enforcement and repeatable evidence tooling from the G1 automation candidates. Do not encode unresolved product or infrastructure decisions.
- [ ] **G3 — GitHub Actions and CI:** run the approved G2 checks in paired-repository CI with explicit baselines and secret-safe configuration.
- [ ] **G4 — Pull requests, CODEOWNERS and branch protection:** obtain repository-owner approval, establish ownership/review policy and protect the approved integration/release branches.
- [ ] **G5 — Staging and release verification:** verify environment configuration, migrations, permissions/grants, database isolation, security regression, observability, backup/restore and release authority.

### B. Product Design and UX

`Orbit360-FE/DESIGN.md` remains the authoritative design-system reference. Design-system completion does not mean product UX work is complete.

- [x] **UX1 — HR Analytics product acceptance:** approved corrections are implemented, development-verified and manually accepted by Amelia. The work did not adopt the paused shared-authorization review implementation.
- [ ] **UX2 — Comprehensive application-wide UI/UX audit:** in progress. The role/workspace pass corrected Authorization and Leave information architecture; the 22 Dec cycle stabilized Employee Management, Onboarding and direct-report Leave discovery. The application-wide audit was completed on 24 Dec 2026 and is recorded below; its findings await product review.
- [ ] **UX3 — Design-system refinement and component completeness:** in progress. Personal Leave, Employee Management and Onboarding now use more of the shared header, field, date, status, data-panel and row-action system; legacy patterns remain across older modules.
- [ ] **UX4 — Workflow usability, forms, approvals and employee self-service improvements:** in progress. Personal/HR Leave remains separated, supervisors can directly discover their legitimate leave queue, and employee/onboarding feedback and review interactions are stabilized; broader corrections remain evidence-led and owner-coordinated.
- [ ] **UX5 — Responsive design and accessibility:** in progress. Affected navigation, Leave, employee form and onboarding views have labelled-control and 390px coverage; application-wide assistive-technology and narrow-width verification remains incomplete.
- [ ] **UX6 — Enterprise employee registration assessment:** assess bulk registration, progressive onboarding, secure account activation and payroll configuration; this does not authorize implementation.
- [ ] **UX7 — Product and design review of other developers' modules:** coordinate with module owners; review does not transfer implementation ownership.
- [ ] **UX8 — Final product-wide experience acceptance:** conclude after integration, staging and outstanding workflow evidence are complete.

**UX2-UX5 cycle evidence (18 Dec 2026):** installed Microsoft Edge against the real frontend, backend and local `orbit360_dev` verified Employee, Supervisor, HR Officer and HR Manager navigation and personal Leave Management; the supervisor direct Authorization route remained available, HR Officer review stayed under HR Resources, HR Manager-only Authorization navigation passed, and the affected 1440px/390px layouts had no page-level horizontal overflow. The Leave security suite re-proved `401/403/400` denial cases, a persisted direct-supervisor decision and an eligible owner cancellation through rendered UI that survived reload. The 15-group HR Analytics suite covered the shared date picker and role navigation; seven focused backend dashboard tests covered the training employee-association query. Frontend lint passed with zero errors and 19 inherited warnings; frontend and backend production builds passed. All exact disposable fixtures and owned Leave rows were removed. Before/after evidence is under frontend `test-results/ux2-ux5/`; Amelia's UX2-UX5 acceptance remains pending.

**Remaining prioritized findings:** legacy modules still mix bespoke spinners/loading copy, native date inputs, inline multi-action tables and page-local error/empty treatments. Address these through shared components only when the affected workflow and module owner can be verified. Payroll/Payslips retains its recorded state-changing live-acceptance gap. Employee Management, Onboarding and Document Management now have local development evidence but still require Amelia's product review, non-local configuration checks and a product decision on distinct onboarding review assignment. Recruitment, User Management and Gbenga-owned modules require developer coordination rather than unilateral redesign. Application-wide screen-reader/assistive-technology validation remains incomplete.

#### Application-wide UX audit (24 Dec 2026)

**Status:** audit complete, no application code changed; findings and batches await Amelia's review. **Evidence:** installed Edge against the real frontend, backend and `orbit360_dev` as Employee, Supervisor, HR Officer, HR Manager and User Admin; 43 role/page combinations at 1440, 768 and 390px, 15 dialogs or detail views, and simulated slow and failed reads. All writes except sign-in were blocked. **Not covered:** the Leave requests audit page (no test account holds `AUDIT_LIST_LEAVES`; source review only), the public job page, password setup, populated approval queues, screen readers, and Gbenga's modules (no routes).

**Reference pages, no redesign needed:** personal Dashboard, HR Analytics, Leave Approvals, Document Management, Document Hub and Onboarding. Staff Movement and Employee directory need only the shared fixes and the items below.

**Shared component improvements**

| ID | Priority | Finding | Where |
| --- | --- | --- | --- |
| S1 | Fixed | A failed load no longer looks like an empty list or a zero total. Pages keep loading, success, empty, failed and denied apart through `useLoad`, `DataPanel` and `LoadError`; unknown totals show "–" (B2, 25 Dec 2026). | Employee and HR loans, training requests and review, Exit Management, Exit Review, Payroll (display only), Employees, Authorization Center, complaints, leave audit |
| S2 | Fixed | The shared pagination now wraps, so "Next" stays on screen at 390px and 320px, and its two selects have separate ids and names (B1, 24 Dec 2026). | `components/shared/pagination.jsx` |
| S3 | Fixed | The shared search box, its clear button and the icon-only refresh buttons have accessible names; clearing by button returns focus to the search box (B1, 24 Dec 2026). | `debounced-search.jsx`; Employees, complaints, Notifications, loans, training review |
| S4 | Fixed | `--muted-foreground` and `gray-500` darkened from `#6B7689` to `#636D7E`, as approved: 5.2:1 on white, 4.9:1 on gray-50, 4.6:1 on gray-100 (B1, 24 Dec 2026). | `src/index.css`, `DESIGN.md` gray-500 |
| S5 | Partly fixed | Load and access errors on the S1 pages appear in the page, with "Try again", instead of a toast (B2, 25 Dec 2026). **Open:** Recruitment, Recruitment Approvals and administration pages, with their developers (B5). | `components/system/LoadState.jsx` |
| S6 | Partly fixed | Leave, loan, training, exit and the complaint decision show each error under its field and move focus to the first one; no browser pop-ups or field-error banners (B3, 26 Dec 2026). | Remaining: job posting (B5) |
| S7 | Partly fixed | Leave, exit and loan use `DatePicker`; leave uses the new `MultiFileField`. Staff Movement already used `DatePicker` (B3, 26 Dec 2026). | Payroll upload uses a validated `FileField` form (B4, 26 Dec 2026). Remaining: applicant form (B5) |
| S8 | Partly fixed | Loans, leave history and training use the `⋯` menu and clickable rows; complaints and training review, which have one action, use clickable rows. Red buttons appear only in confirmations (B3, 26 Dec 2026). | HR loans, payroll reports, Authorization Center and Exit Review follow the same rules (B4, 26 Dec 2026). Remaining: administration pages (B5) |
| S9 | Fixed | Tabs stay on one row that scrolls sideways and keeps the active tab in view; counts are small pills (`TabsCount`) (B4, 26 Dec 2026). | `components/ui/tabs.jsx`; Employees, complaints, Leave Approvals, Staff Movement, Authorization Center |
| S10 | Partly fixed | The S1 pages keep their header and show skeleton rows while loading (B2, 25 Dec 2026). **Open:** Recruitment and administration pages (B5). | `DataPanel` |
| S11 | Partly fixed | Shared dates and readable labels in complaints, notifications, the dashboard payslip card, training, training review and employee loans (B3, 26 Dec 2026). | HR loan review and Authorization Center details done (B4, 26 Dec 2026). Remaining: User Management (B5) |
| S12 | Partly fixed | One shared `AccessDenied` layout for HR Analytics, leave audit, complaints, Exit Review and Staff Movement. A profile that fails to load is reported as such, not as denied (B2, 25 Dec 2026). **Open:** Recruitment and administration pages (B5). | `components/system/LoadState.jsx` |

**Module-specific issues**

| ID | Priority | Module | Finding |
| --- | --- | --- | --- |
| M1 | High | Administration (Companies, Departments, Job Roles, User Management) | Pre-design-system look: gradient icon tiles, 30px bold titles, shadows. The Companies and Departments primary buttons are partly off screen at 390px, and the Job Roles dialog scrolls sideways. Coordinate with the User Management developer; see A1–A7 in the B5 handoff. |
| M2 | High | Recruitment, Recruitment Approvals | A server failure is titled "Access Denied". Coloured statistic icons, a gradient button and a browser confirm box also remain. Coordinate with the Recruitment developer; see R1–R10 in the B5 handoff. |
| M3 | Fixed | Payroll | Shared header, stat cards and table; one "Generate payroll" button; row click opens the payslip (B4, 26 Dec 2026). |
| M4 | Fixed | Exit Management | Four-step form in a side sheet with the shared `Stepper`; each step is validated and earlier steps can be revisited. The submitted data is unchanged (B3, 26 Dec 2026). |
| M5 | Fixed | Notification Preferences | All three columns fit at 390px and 320px; the page uses `BackButton` and `PageHeader` (B1, 24 Dec 2026). |
| M6 | Fixed | Payslips | The HR employee picker showed "Name -" because it read a field the API does not send. It now shows the staff ID (24 Dec 2026, checked in `payslips.live.mjs`). |
| M7 | Fixed | Authorization Center | Refresh is in the page header, tab counts are pills, and dialog errors sit by the field or above the buttons (B4, 26 Dec 2026). |
| M8 | Fixed | Training review | Loading text says "Loading training requests…" (B1, 24 Dec 2026). |
| M9 | Low | Tax Calculator, Leave requests audit | Fully legacy styling. The calculator has no navigation link; **Tax Calculator (26 Dec 2026):** keep unchanged pending payroll owner confirmation; no navigation link or restyling. |
| M10 | Fixed | Employees | Pagination works with search, clear, SBU filter, tabs and page size (25 Dec 2026). The shared search now reports only when its text changes, so re-renders no longer reset the page. Also fixed on this page: the SBU filter did not return to page 1, and quick paging showed an error for the cancelled request. Complaints and Notifications were checked and did not have the defect. Covered by `employees-pagination.live.mjs`. |

**Functional defects and decisions (separate from UX work)**

- [x] **F1 — High (fixed 24 Dec 2026, awaiting product acceptance):** My Payslips showed "No payslips found" although the API returned an approved payslip and the dashboard showed its period. **Cause:** since `acd0c33`, `payslips.jsx` did not pass the loaded records to the employee view. **Also fixed in the same page:** clicking the sidebar link again cleared the list without reloading it; a failed load looked empty and, in the HR view, could leave the previous employee's payslips on screen. The page now uses the shared `DataPanel` states with "Try again". Frontend only: endpoints, permissions and the `APPROVED`-only rule are unchanged. **Evidence:** installed Edge with the real frontend, backend and `orbit360_dev`: populated (net pay matches MySQL, period matches the dashboard), genuinely empty, slow and failed-then-retried states, employee and HR views, 390px width, and own payslips `200` versus another employee's `403`. The failures were simulated in the browser. Changed-file lint and the production build passed; regression coverage and print checks were added with F5.
- [ ] **F2 — Decision:** the User Admin sidebar lists ten HR pages; seven were refused by the API, two showed denied messages, and Recruitment opened. Confirm whether User Admin should see HR resources. **Recommendation (not approved):** show each HR page by permission; see the B5 handoff.
- [x] **F3 — Decided and fixed (26 Dec 2026):** only HR Managers approve job postings, so Recruitment Approvals is shown only with `APPROVE_JOB_POSTINGS`. Opening its address without that permission shows "Access denied".
- [ ] **F4 — Medium:** Companies "Edit" sends a change request even when nothing changed; User Management blocks this. The request was intercepted, so the backend response is untested. Departments and Job Roles have the same code (review only, 26 Dec 2026). See B5 handoff, A3.
- [x] **F5 — Payslip details, accuracy and printing (fixed 24 Dec 2026, awaiting product acceptance):** payroll rows do not store staff ID, department or job role. The API now adds `employeeAtPayroll`, worked out for the moment the row was generated from approved employee-change drafts and assignment history. Current details are used only when no change was recorded after that; otherwise an unproven value shows "Not recorded". Also fixed: the NHF line was missing although NHF was in the total; printing put the payslip over the greyed-out app; the payslip dialogs had no title. HR and employee payslips and the Payroll page use the same component. **Evidence:** 5 new unit tests (`tests/payslip-details.test.cjs`), 88/88 backend unit tests, 7/7 Staff Movement completion tests, type-check, changed-file lint and production build passed. Frontend `tests/payslips.live.mjs` passed 8 scenario groups in installed Edge with the real backend and MySQL: the F1 defect, paging, historical details, every amount against MySQL, A4 PDF output, approved-only and own-record access, failed load and retry, and the HR view. Exported PDFs were inspected; a physical printer and other browsers were not tested.
- [ ] **F5a — Payroll staff-details snapshot. Product design approved 24 Dec 2026; implementation deferred until the payroll owner approves:** store the employee's name, staff ID, department name and job role title on each payroll row when it is generated. Until then, edits made outside the approval flow cannot be detected, renamed departments or job roles show their new name, and employee names are always current.
  - [ ] **Migration:** one additive migration adds four nullable text columns to `payrolls`: `employee_name`, `staff_id`, `department_name`, `job_role_title`. Text rather than foreign keys, so later renames cannot change a payslip. Existing rows stay empty; amounts, statuses and IDs are untouched. Rolling back drops the stored details permanently.
  - [ ] **Write paths (both must save the details through one shared helper):** (1) `PayrollService.generateBatch` → `processChunk` → `PayrollRepository.bulkCreate`, for first generation and regeneration: load names with each employee chunk, inside the existing transaction. (2) Single-row create, `PayrollController.create` and `PayrollRepository.create`: no route or caller uses it today, so remove it or make it use the helper; it must not be routed without the details. Calculations, batching, approval and notifications do not change.
  - [ ] **Approved record immutability:** the four saved details are written only on insert and never by an update. Approval, rejection and override status changes leave them as they are. Approved rows must also refuse direct edits (see F9).
  - [ ] **Regeneration:** only where the workflow permits it. Documented path: `APPROVED` → `PENDING_OVERRIDE_APPROVAL` → `OVERRIDE_APPROVED`, then regenerate; a rejected period can be generated again. Regeneration replaces the rows and saves fresh details in one transaction, so a failure keeps the old rows. A pending batch is refused. The code does not enforce the override step (see F9), which must be resolved first.
  - [ ] **Reading:** `attachEmployeeDetails` uses the stored details when `employee_name` is present, otherwise the current F5 lookup. It adds the name to `employeeAtPayroll`, and the payslip shows that name. A blank stored value shows "Not recorded", never today's value.
  - [ ] **Existing rows:** no backfill. Inferred values must not be saved as if they had been recorded at the time.
  - [ ] **Tests:** details saved for every row across chunks; rename, transfer and staff ID or name change after generation leave the payslip unchanged; permitted regeneration refreshes, refused regeneration changes nothing; approval, override and edit attempts leave approved details unchanged; both write paths covered; older rows still use the lookup; amounts identical before and after; migration up and down on a disposable database; `payslips.live.mjs` extended.
  - [ ] **Release order:** back up, run the migration, then deploy the backend, then the frontend. The new backend cannot read payroll before the migration has run.
- [x] **F7 — Payslip paging (fixed 24 Dec 2026):** HR and employee payslips use the shared `TablePagination` with API paging, 10 per page, newest period first.
- [ ] **F8 — PRODUCTION RELEASE BLOCKER, payroll owner to resolve:** payroll must not go live until this is decided and verified. `calculateNHF` ignores the employee's `nhfApplicable` setting, so NHF is deducted from employees marked as not applicable (seen for `test-employee@gmail.com` and `test-supervisor@gmail.com`, ₦416.67 each). Payslips now show this deduction. The calculation was not changed.
- [ ] **F9 — High, payroll owner to decide (found by code review 24 Dec 2026, not exercised; not changed):** approved payroll is not protected as the documented workflow implies. (a) `generateBatch` with `overwrite=true` deletes and replaces an `APPROVED` period without checking for `OVERRIDE_APPROVED`, and does not refuse `PENDING_OVERRIDE_APPROVAL`; it needs only `MANAGE_PAYROLLS`. The replacement still needs normal approval, but the approved payslips are gone meanwhile. (b) `PUT /payrolls/:id` changes `basicSalary` on any row, including approved ones, using a value the validator does not check. Resolve before F5a.
- [ ] **F10 — PRODUCTION RELEASE BLOCKER (financial accuracy), assigned to the payroll owner (26 Dec 2026):** loans and payroll loan deductions must not go live until this is decided, corrected and verified. No calculation was changed.
  - **Responsibilities:** the payroll owner resolves F10. The loan owner confirms the interest method and the repayment schedule.
  - [ ] **Owner notification pending:** neither owner has been told yet.
  - **Interest method:** payroll and the loan's monthly deduction use flat interest (`payroll.utils.ts`); the downloadable repayment schedule (`components/cooperative/repayment-schedule.js`, shared by the employee and HR pages since B4) splits the same payment on a reducing balance. Example, ₦120,000 at 12% over 3 months: ₦3,600 interest is charged, but the schedule shows ₦2,396, and its principal payments add up to ₦121,204.
  - **One deduction too many:** payroll deducts in every month from the start month to the end month inclusive, and the end date is the start date plus the tenure. Running `calculatePayroll` on the same loan (15 Jan to 15 Apr 2026) deducts ₦41,200 in January, February, March and April: ₦164,800 against ₦123,600 owed. This applies while the loan stays `active`; nothing in the payroll calculation checks what has already been paid.
  - **To decide:** the interest method, the first deduction month, and how a loan closes when fully repaid. Then correct payroll, the loan screens and both schedules together, and add tests that total deductions equal total repayment.
  - [ ] **Historical reconciliation (required before release):** compare recorded loan deductions with the agreed repayment for every loan that may be affected, including closed ones, and agree how any over-deduction is corrected. Whether any real loan was over-deducted has not been checked.
- [ ] **F11 — High, payroll owner to decide with F9 (found by code review 26 Dec 2026, not exercised; not changed):** "Regenerate" on the Payroll page does not send the SBU, so the API should refuse it. It was left alone because making it work would let approved payroll be replaced before F9 is decided.
- [ ] **F12 — Medium, payroll and loan owners (found by code review 26 Dec 2026; not changed):** the employee edit form looks for loans with status `active`, but the database stores `ACTIVE`. Active loans are therefore never listed there and its net salary preview leaves them out. The API's employee record also omits the loan type. Fixing it changes a displayed salary figure, so decide it with F10.
- [ ] **F13 — RECRUITMENT PRODUCTION RELEASE BLOCKER (security, High; classified 26 Dec 2026): Recruitment must not go live until this is fixed and verified. Recruitment developer to fix, lead developer to review (found 26 Dec 2026; not changed):** in `src/features/recruitment/recruitment.routes.ts`, only creating, approving and rejecting a posting check a permission. Every other route needs only a sign-in: listing, editing, closing and deleting postings, and all applicant routes (read, add, change status, schedule, offer, hire, reject, delete).
  - Checked on the local API as an ordinary employee: the application list returned 200. Edit, close and delete posting, and status, hire and delete application, returned 404 for an ID that does not exist instead of 403, so nothing stopped the request before the lookup. No record was changed.
  - Editing is also allowed on an active posting, so an approved posting can be changed without new approval (code review only).
  - **To decide:** see "Proposed recruitment permissions and scope" in the B5 handoff. It is a proposal, not an approved rule.
  - **Done when:** each route has an approved permission; employees without it get 403 on every applicant route and posting change; HR Officer and HR Manager flows still work; automated API tests cover allowed and refused cases.
- [ ] **F6 — Existing:** several sign-ins received no response within 12–40 seconds during parallel sessions, then recovered. This resembles the recorded local connection stall; the cause remains unknown.

**Recommended batches**

- [x] **B1 — Shared accessibility and mobile fixes (24 Dec 2026):** S2, S3, S4, M5, M8. Lint and build pass; checked in Edge against the local backend at 1440, 768, 390 and 320px, including keyboard use. M10, found during B1, was fixed on 25 Dec 2026. Product acceptance is outstanding.
- [x] **B2 — Honest page states (25 Dec 2026):** S1, plus S5, S10 and S12 for the pages in scope; the Recruitment and administration parts move to B5. Verified by `orbit360-FE/tests/page-states.live.mjs` in Edge (slow, success, empty, failed, offline and denied; success states use the real backend, the rest are intercepted responses; leave audit uses intercepted responses only, because no test account holds its permission). `hr-analytics.live.mjs` was not run: its `sm.fixture` accounts are missing from the local database. Product acceptance is outstanding.
  - Also corrected: Exit Management used the user ID as an employee ID when the employee lookup failed; Exit Review said "Access Denied" when the profile failed to load and read only the first page of exits; Payroll kept its page number when the period or SBU changed and did not refresh uploaded reports after an upload or deletion. Payroll calculations and workflow were not changed.
  - [x] **Exit Request API authorization (25 Dec 2026; not yet reviewed by the lead developer):** any signed-in user could read, change or delete anyone's exit request and submit one for someone else; HR Managers could approve without HR review, HR staff could review their own exit, and lists and queues ignored the SBU assignment. Now: only the employee submits or deletes (deletes only before a decision); reads need ownership, or `MANAGE_EXITS`/`APPROVE_EXITS` plus an HR organizational assignment covering the employee; clearance updates and review need `MANAGE_EXITS`, final approval needs `APPROVE_EXITS`, both in scope and never on your own exit; the order is review, approval, completion, and each decision is made once. It uses the existing `hr-workflow-scope` helpers (as Loans and Training do), not the paused shared authorization work. The Authorization Center exits queue and count follow the same scope.
    - Tests: `src/features/exit/__tests__`, and `tests/integration/exit-access-mysql.test.cjs` (real app and local MySQL, own fixtures, opt-in with `ORBIT_EXIT_ACCESS_MYSQL=1`).
    - [ ] **Lead developer to decide:** whether supervisors may see or clear their direct reports' exits (no approved rule or permission exists, so they have no access); whether employees may edit a submitted request; whether one person holding both exit permissions may both review and approve.
    - [ ] `tests/integration/authorization-decision-routes.test.cjs` already failed before this change, at its employee-rejection step, and is not part of `npm test`; its exit mocks also need updating to the review order and scope.
  - [x] HR loans requested 10 loans and had no paging, so later loans were not shown (fixed in B4, 26 Dec 2026).
- [x] **B3 — Employee and supervisor forms and tables (26 Dec 2026):** S6, S7, S8, S11 and M4 for leave, loans, training, complaints and exits. API payload fields, permissions and approval steps are unchanged. Product acceptance is outstanding.
  - Shared additions: `FormSheet`, `MultiFileField`, `DetailList`, `PriorityBadge`, `fieldAria`, `rowOpenProps`. Dialogs and sheets now return focus to what opened them, and pressing Enter on a row no longer opens and immediately closes its dialog (also applied to Leave Approvals and Employees).
  - Also corrected: the employee's repayment schedule download failed on every active loan; loans that the API refuses to edit no longer offer editing; training now checks delivery method, cost and team size before sending, as the API requires them; an unused training approval dialog that reported success without calling the API was removed.
  - Verified in Edge against the local backend by `orbit360-FE/tests/employee-forms.live.mjs` at 1440, 768 and 390px, as Employee and Supervisor, including keyboard use. Leave, training and loan requests were saved to MySQL and removed. Exit submission, update and deletion used intercepted responses, because the backend emails approvers; the complaint form was checked up to its field errors. `page-states.live.mjs` (employee, manager and officer groups) and `employees-pagination.live.mjs` pass; lint has no errors and the build passes.
  - [ ] **Not run:** `leave-security`, `loan-reviewer-scope`, `notification-workflows` and `staff-movement` live tests. Their steps were updated for the new screens, but the `sm.fixture` accounts they need are missing from the local database. Screen readers were not tested.
  - **Functional defects found (not changed unless stated):**
    - [x] The HR loans "Schedule" download failed because `loan.loanType` is an object, not text (fixed in B4, 26 Dec 2026). `employee-form-loans-section.jsx` had the same mistake and is corrected in code, but F12 keeps active loans from appearing there, so it was not checked live.
    - [ ] **Release blocker, owner notification pending:** loan interest and deduction figures disagree. See F10.
    - [ ] **Policy approval needed: leave notice periods.** Today the API applies one rule to every type: leave cannot start today or earlier, so same-day sick leave cannot be requested. The table is a proposal for HR to confirm or change; nothing is implemented and backend validation is unchanged.

      | Leave type | Proposed minimum notice | Same-day start |
      | --- | --- | --- |
      | Sick | None | Yes |
      | Emergency (not a leave type today) | None | Yes |
      | Compassionate | None | Yes |
      | Annual | 14 calendar days | No |
      | Study | 14 calendar days | No |
      | Unpaid | 14 calendar days | No |
      | Maternity | 28 calendar days | No |
      | Paternity | 14 calendar days | No |

      HR to decide: the figures above; whether emergency becomes its own type (with its own balance) or is covered by compassionate; whether sick leave may be backdated, by how long and with what evidence; whether a supervisor may accept shorter notice; whether days are calendar or working days; and the rule for `vacation` and `personal`, which the API accepts but the form does not offer. Once approved, change `validateLeaveDates` and the form's date limit together, with tests per type.
    - [x] **Leave approving supervisor (fixed 26 Dec 2026):** the form let employees pick a supervisor, but approval always went to the recorded one. It now shows the recorded supervisor as read-only, or says none is assigned and to ask HR. The request still sends `selected_supervisor_id`, now always the recorded supervisor; the API and approval routing are unchanged. Verified in Edge at 1440, 768 and 390px, with the saved ID checked in MySQL; the unassigned case used an altered response.
    - [ ] **Low:** the leave form asks for files up to 5 MB, but the API accepts 50 MB and nothing checks the smaller limit.
    - [ ] **Low:** an exit request accepts a last working day in the past and records a positive notice period for it.
    - [ ] **Low:** Exit Management still shows clearance controls to `admin` and `admin_officer` users on their own request; the API now refuses these updates.
- [x] **B4 — HR operations (26 Dec 2026):** S9, M3, M7 and the HR parts of S7, S8 and S11 (M6 was already fixed). Payroll and loan calculations, permissions and approval steps are unchanged. Product acceptance is outstanding.
  - HR loans: paging, clickable rows, `⋯` menu, working schedule download, and a review sheet that shows the employee's note. The schedule still shows the disputed interest split (F10).
  - Payroll: upload form that checks name, period, file type and size (5 MB) before sending and keeps the values if it fails; report list with paging and confirmed deletion. The CSV reads every page and fails rather than saving a partial file. The on-screen bank details column was removed because it was always empty.
  - Exit Review is a table; its requests and payloads are unchanged. `PageHeader` actions move below the title when space is short.
  - Backend: loans, payroll and payroll report lists sort by ID after their main order, so rows are not repeated or skipped between pages.
  - Verified in Edge by `orbit360-FE/tests/hr-operations.live.mjs` (loans, payroll, authorization, exits; layout at 1440, 768, 390 and 320px, including keyboard use of tabs). Loans, one loan review and a payroll report (upload, download, delete) were saved for real and removed. Payroll generation and regeneration, Authorization Center decisions, exit reads and updates, and the multi-page CSV used intercepted responses.
  - Also pass: `page-states`, `employees-pagination`, `payslips`, `document-management` and `employee-forms` (loan and training groups) live tests; backend unit tests and type check; frontend lint (no errors) and build.
  - [ ] **Not run:** `loan-reviewer-scope`, `notification-workflows`, `staff-movement` and `leave-security` (missing `sm.fixture` accounts), and `employee-onboarding`. Steps in the first two and `employee-onboarding` were updated for the new screens. Screen readers were not tested.
  - [ ] **Payroll live acceptance is still open:** real generation and approval need the safe pay-period/SBU fixture listed in section C.
  - **Defects found (code review only, not changed):** F11, F12, and:
    - [ ] **Medium:** the payroll API sends no bank name or account number, so those CSV columns are blank.
    - [ ] **Low:** uploading an unsupported payroll file type directly to the API returns a general 500 error instead of a clear message.
    - [ ] **Low:** the API stores a payroll report file before checking its name and period, so a refused upload can leave an unused file.
    - [ ] **Low:** the tax and salary sections of the employee form keep legacy colours, and Authorization Center detail labels are still in title case.
- [ ] **B5 — Developer-owned pages:** M1, M2, F2, F4 and F13 (F3 is resolved). **Handoff document: complete (26 Dec 2026). Owner notification: pending. Implementation: not started.** This item stays open until the work below is implemented and accepted.
- [x] **B6 — Cleanup (26 Dec 2026):** audit and safe cleanup complete; four unused files removed. Remaining removals are deferred pending owner confirmation and integration. M9 stays unchanged pending payroll owner confirmation. See [B6 legacy cleanup](#b6-legacy-cleanup-26-dec-2026).

#### B5 developer handoff (26 Dec 2026)

**Status**

- [x] Handoff document written: findings, priorities, files, proposals and acceptance criteria.
- [ ] Owners confirmed by the lead developer.
- [ ] Owners notified (nobody has been told yet).
- [ ] Decisions below approved.
- [ ] Implementation (R1–R10, A1–A7), then verification and product acceptance.

**How to read this section:** "Recommendation" and "proposed" mean not approved; do not implement them until the named owner approves. The approved decision so far is F3: only HR Managers approve job postings.

Paths are in `orbit360-FE` unless they start with `BE:`. Line numbers are as of frontend commit `27cbb0a`. Findings come from code review on that date, except the 390px layout faults, which come from the original audit and were not rechecked. Follow `DESIGN.md` and the shared components used in B1–B4.

**Ownership**

| Area | Provisional owner (not confirmed) | Basis |
| --- | --- | --- |
| Recruitment, Recruitment Approvals, applicant forms, recruitment API | Zoe | Most frontend Recruitment commits; Oluwaseun also contributed |
| Companies, Departments, Job Roles, User Management | Oluwaseun | Frontend commit history |
| Shared components, navigation and `DESIGN.md` | Orbit 360 UX work (Amelia) | |
| F2, F13 and other access rules | Lead developer or product owner decides; module developer implements | |

- [ ] **Lead developer to confirm Zoe and Oluwaseun.** Until then, "Recruitment developer" and "User Management developer" below mean these provisional owners.
- [ ] **Owner notification pending:** send each confirmed owner this section, F13 (Zoe) and F4 (Oluwaseun).

**Resolved: do not redo**

- [x] **F3:** Recruitment Approvals appears in the sidebar only with `APPROVE_JOB_POSTINGS`. Tested in Edge as HR Officer (hidden, direct address shows "Access denied") and HR Manager (shown) by `tests/hr-operations.live.mjs`.
- [x] **Approval API:** approve and reject require `APPROVE_JOB_POSTINGS`. Rechecked on the local API: Employee and HR Officer get 403; HR Manager passes the check. This does not cover the other recruitment routes (F13).
- [x] **Administration API:** the management, change-request and user routes require a User Admin (code review). Company management and the user list returned 403 to Employee, HR Officer and HR Manager.
- [x] **Staff Movement:** filters and table alignment fixed; not part of B5.

**Integration coordination: files already changed on `amelia/phase-2` (frontend commit `27cbb0a`)**

| File | Change | When merging |
| --- | --- | --- |
| `src/pages/RecruitmentApprovals.jsx` | A user without the permission gets the shared `AccessDenied` page instead of a toast above an empty list (new `denied` state). Loading and approval requests are unchanged. | Recruitment developer: keep the `denied` state and early return. Do not bring back the toast. |
| `src/pages/Layout.jsx` | The `recruitmentApprovals` menu item has `permissions: ['APPROVE_JOB_POSTINGS']`. | Shared by every module: keep this line when resolving conflicts, and do not replace the whole file. |

- [ ] Both developers to update from `amelia/phase-2` before starting, then rerun `tests/hr-operations.live.mjs layout` after merging.

**Pending: Recruitment developer**

| ID | Priority | Finding | Files | Done when |
| --- | --- | --- | --- | --- |
| R1 | High | API routes without a permission check (F13). | `BE:src/features/recruitment/recruitment.routes.ts` | See F13. |
| R2 | High | Any load failure is titled "Access Denied" with no retry. In Recruitment Approvals a failed load shows a toast above "No pending approvals". (M2, S5, S12) | `Recruitment.jsx:84-117`, `RecruitmentApprovals.jsx:29-57` | A 403 shows `AccessDenied`; any other failure shows `LoadError` with "Try again"; a failure never looks like an empty list or zero totals. |
| R3 | High | "Add applicant" accepts a résumé and confirms the file, but never sends it. | `ApplicantForm.jsx:55-73,98-104,138` | The résumé is saved and can be opened from the application, or the field is removed until upload is supported. |
| R4 | Medium | The `Recruitment` menu item has no permission, so it follows HR status only. | `Layout.jsx` (`NAV.recruitment`) | The item uses the permission approved in F13. Agree the `Layout.jsx` edit with the UX owner. |
| R5 | Medium | Approve and Reject on the Recruitment page show by job title (`isMD`), while the API checks `APPROVE_JOB_POSTINGS`. | `Recruitment.jsx:49,306,402` | The page matches the approval roles the product owner confirms (see Decisions). No change before then. |
| R6 | Medium | Job posting errors appear one at a time in a banner; applicant errors are toasts; the applicant form uses the browser file control. (S6, S7) | `JobPostingForm.jsx:38-88`, `ApplicantForm.jsx:35-50,138` | `FormField` errors under each field, focus on the first, values kept after a failure, `FileField` for files. |
| R7 | Medium | Many buttons per row, with separate share icons; `window.confirm` to close a role; `alert` when moving an applicant fails. (S8) | `Recruitment.jsx:192`, row actions from line 396, `ApplicationPipeline.jsx:102` | One `⋯` menu per row, `ConfirmDialog` for closing, red only in confirmations, no browser pop-ups. |
| R8 | Medium | The shared job link opens a page whose API call needs a sign-in: without one the API returns 401. | `PublicJobView.jsx`, `Recruitment.jsx:137-150` | As decided below: the link works for its intended audience, or sharing is hidden. |
| R9 | Low | Coloured statistic icons, shadows, a gradient button, full-page spinners, and approvals as cards rather than a table. (M2, S10) | `Recruitment.jsx:205,257-307,508`, `RecruitmentApprovals.jsx:92-180` | `StatCard`, `DataPanel` with skeleton rows, shared table; no sideways page scroll at 1440, 768, 390 and 320px. |
| R10 | Low | Salaries in Recruitment Approvals show "$", and the summary rounds to millions. | `RecruitmentApprovals.jsx:164,229` | Amounts use the shared `formatCurrency` (₦). |

**Pending: User Management developer**

| ID | Priority | Finding | Files (`src/pages/user-management/`) | Done when |
| --- | --- | --- | --- | --- |
| A1 | High | At 390px the Companies and Departments primary buttons are partly off screen, and the Job Roles dialog scrolls sideways. (M1) | `companies.jsx:109-122`, `departments.jsx` and `job-roles.jsx` (same header), `job-roles.jsx:306` | All buttons and dialogs fit at 390 and 320px. |
| A2 | High | A failed load shows an error above "No … found" (in Job Roles, only in the requests table), with no retry. (S5, S10) | All four pages | `DataPanel` with skeleton rows, `LoadError` and retry; a failure never looks like an empty list. |
| A3 | Medium | Edit sends a change request when nothing changed. (F4) | `companies.jsx:84`, `departments.jsx:118`, `job-roles.jsx:123` | Unchanged forms send nothing and say so, as User Management does, with a test. Check whether the API should refuse them too. |
| A4 | Medium | Gradient icon tiles, 30px titles, shadows and separate local pagination controls. (M1) | All four pages | `PageHeader`, `DataPanel`, shared table and pagination. |
| A5 | Medium | Raw codes and "Maker ID" numbers instead of readable labels and names. (S11) | All four pages | `StatusBadge`, readable labels and the requester's name. The API may need to send the name. |
| A6 | Medium | Errors sit in a page banner and the dialog, not by the field; the permission list in Job Roles is long, shows raw codes and has no search. | All four pages, `job-roles.jsx` | Inline field errors with focus on the first; permissions grouped or searchable with readable names. Reserved permissions stay locked. |
| A7 | Low | Access denied uses a local layout and talks about "users and roles" on every page. (S12) | `user-access-denied.tsx` | Shared `AccessDenied` with text for each page. |

**Proposed recruitment permissions and scope (recommendation for F13, R1 and R4; not approved)**

Uses permissions already in `BE:src/features/permissions/index.ts` and the existing `hasRequiredPermission` / `hasAnyRequiredPermission` checks. No new permission is needed.

| Action | Routes under `/recruitment` | Proposed permission | Today |
| --- | --- | --- | --- |
| Read postings and dashboard figures | `GET /postings`, `/postings/:id`, `/dashboard/stats` | Any of `MANAGE_JOB_POSTINGS`, `APPROVE_JOB_POSTINGS`, `MANAGE_RECRUITMENT` | Sign-in only |
| Create a posting | `POST /postings` | `MANAGE_JOB_POSTINGS` | Already enforced |
| Edit, close or delete a posting | `PUT /postings/:id`, `POST /postings/:id/close`, `DELETE /postings/:id` | `MANAGE_JOB_POSTINGS` | Sign-in only |
| Approve or reject a posting | `POST /postings/:id/approval`, `/rejection` | `APPROVE_JOB_POSTINGS` | Already enforced |
| Read applicants and the pipeline | `GET /applications` and its sub-routes | `MANAGE_RECRUITMENT` | Sign-in only |
| Add an applicant, change status, schedule, offer, hire, reject, delete | `POST`, `PUT` and `DELETE` under `/applications` | `MANAGE_RECRUITMENT` | Sign-in only |
| Show the Recruitment menu item | `Layout.jsx` (`NAV.recruitment`) | Same as "Read postings" | HR status |

- **Offer and hire:** `MANAGE_RECRUITMENT` keeps today's HR Officer flow. Requiring `APPROVE_RECRUITMENTS` instead would add a manager step; that is a workflow change for the product owner.
- **Editing after approval:** recommended that changing an active posting returns it for approval, or that active postings cannot be edited.
- **Check the grants first:** the local HR Manager role holds `APPROVE_RECRUITMENT`, but the code and seeds use `APPROVE_RECRUITMENTS`. The check needs an exact name, so confirm grants in every environment before relying on it.

**Organizational scope (proposed):** permission decides the action; the HR organizational assignment decides whose records. Reuse `HrOrganizationalScopeService` (`require` and `covers`, in `BE:src/dashboard/hr-dashboard/`), as Loans, Training and Exits do through `hr-workflow-scope.ts`. Do not create a second assignment store or use the paused shared authorization work.

- Postings and their applicants would be limited to the SBUs in the user's assignment; a group-wide assignment sees all. Apply it to lists, single records, changes, dashboard figures and the Authorization Center queue and count.
- **Prerequisite:** a posting stores its department as text and has no SBU, so scope cannot be applied yet. It needs an SBU link (additive migration) and a rule for existing postings. Applicants take their scope from the posting.
- Permission checks do not depend on this and should ship first.

**Recommended public access (needs product approval; R8)**

- Without an account, a person may only: read one or more **published** postings (status `ACTIVE`), and submit an application to one of them.
- Use separate public endpoints; keep every existing `/recruitment` route behind sign-in. Public responses leave out reviewer comments, creator, approver and internal status. A posting in any other status reads as not found and refuses applications.
- Applicants cannot read, change or list applications. The response does not reveal whether an email has applied before.
- Submission needs rate limiting, spam protection, validated private résumé upload and a privacy notice. Product owner to decide whether salary is shown and how long applicant data is kept.

**Recommended HR navigation for User Admins (needs product approval; F2)**

- Cause: `BE:src/features/authentication/auth.controller.ts` marks every User Admin as HR (`isHR`), so the sidebar lists HR pages that the API then refuses.
- Recommendation: give every HR menu item the permission its API needs, as Recruitment Approvals and Onboarding already do. A User Admin then sees an HR page only when their account holds that permission; Administration stays as it is. Hiding a link is not security, so the API must still refuse.
- In the frontend, `isHR` is read only in `Layout.jsx`, where it also hides one Team management item. Keep that in mind before changing `isHR` itself.

**Decisions**

| Decision | Status | Owner | Recommendation |
| --- | --- | --- | --- |
| Only HR Managers approve postings (F3) | **Approved 26 Dec 2026**, implemented | Product owner | None |
| Permission per recruitment route and menu item (F13, R1, R4) | Pending | Lead developer | Table above |
| Recruitment organizational scope and SBU link | Pending | Lead developer | As above |
| Whether the Managing Director has a role in posting approval (R5) | **Pending owner confirmation** | Product owner | None. The Recruitment page still shows the MD approval buttons, while F3 and the API permission point to HR Managers. Keep the buttons unchanged until this is confirmed. |
| Public job links and applications (R8), including the unused `PublicApplicationForm.jsx` | Pending | Product owner | Published jobs and submission only. B6 kept the unused file until this is decided. |
| User Admin access to HR pages (F2) | Pending | Product owner | Permission-based navigation |

**Acceptance for every item:** existing approval steps, permissions and API payloads stay the same unless a decision above changes them; keyboard use, visible focus and accessible names work; checked in Edge at 1440, 768, 390 and 320px as each affected role, with success, empty, failed and denied states; functional fixes have automated tests; lint and build pass; product acceptance is recorded separately.

**Suggested order:** owner confirmation and notification, then decisions and F13, then R2, R3, A1 and A2, then the medium items, then the low ones.

#### B6 legacy cleanup (26 Dec 2026)

**Method:** import tracing from `src/main.jsx` (static and dynamic imports, routes, re-exports, tests), then the same trace on `dev`, `famous-orbit360`, `oluwaseun`, `gbenga/phase-2`, `zoe`, `test`, `main` and the local recovery and review branches. Remote branch tips were confirmed current. Work that has not been pushed, including Gbenga's reported local work, could not be checked.

This replaces the earlier count of 42: 68 frontend source files (67 code files and one image) were unreachable; 64 remain. Lint reports no unused imports in the frontend.

**Removed (frontend; unused on every branch checked)**

| File | Reason |
| --- | --- |
| `src/components/ui/toast.jsx`, `toaster.jsx`, `use-toast.jsx` | Second toast system, never mounted. `DESIGN.md` allows Sonner only. |
| `src/pages/employee-portal/dashboard/metric-card.jsx` | Old Employee Dashboard card with retired shadow and hover styling. |

**Needs developer confirmation (kept)**

Owners are provisional, based on commit history. "Old branches" means `main` and `test`, which still use the file.

| Candidates | Confirm with | Note |
| --- | --- | --- |
| `src/components/`: `ClientGate`, `ImageLibrary`, `Logo`, `PWAInstallContext`, `PWAInstallPrompt`; folders `dashboard` (4), `email` (3), `expenses` (2), `issues` (2), `projects` (1), `scrollboard` (4), `sprints` (1) | Oluwaseun | 22 files from the original app; most are used only on old branches |
| `payroll/PayrollCalculator.jsx`, `payroll/PayrollGenerator.jsx`, `pages/HRDashboard.jsx`, `pages/login/Login copy.jsx`, `user-management/new-user-form.tsx`, `utils/route-guard.tsx`, `src/orbit360_logo.png` | Oluwaseun | `new-user-form.tsx` is also listed in `jsconfig.json` |
| `authorization-center/request-details-view/shared/status-badge.jsx`; `formatDateSafe` and `formatEnum` in `shared/formatters.js` | Oluwaseun | Wrapper and helpers with no callers |
| `pages/ApprovalQueue.jsx`, `pages/RequestTraining_NEW.jsx`, `selfservice/LeaveRequestForm.jsx`, `api/jobberman.service.js`, `templates/emailTemplates.js`; `isValidLeaveType` and `calculateRemainingDays` in `utils/leaveCalculator.js` | Zoe and Oluwaseun | Both contributed |
| `pages/TaxCalculator.jsx` (M9) | Payroll owner | Not unused: `/TaxCalculator` still works but has no navigation link. Keep unchanged until confirmed; no navigation link or restyling |
| `package.json`: `@radix-ui/react-toast`, `framer-motion`, `next-themes` | Lead developer | No imports here. `next-themes` is still used by `sonner.jsx` on `dev`, `main` and `test` |
| BE: `src/archived/role` (5 files); `src/features/job-application` controllers and routes (4 files) | Oluwaseun | Not mounted. Keep the models: they are loaded by file pattern, and recruitment imports `job-application.model` |
| BE: `payroll-reports/1769281897541-…csv` | Lead developer | Potential data exposure; see [Security remediation](#security-remediation) |

**Deferred until integration (kept)**

| Candidates | Reason |
| --- | --- |
| `src/components/performance` (8 files) | Owned by Gbenga; work not yet pushed |
| `leave/EmployeeLeaveRequests.jsx` | Used on `famous-orbit360` and `oluwaseun` |
| `hr-portal/dashboard/metric-card.jsx` | Ours, but the dashboard on `dev` still imports it |
| `recruitment/PublicApplicationForm.jsx` | Waits for the R8 decision |
| 18 unused `src/components/ui` primitives | Shared kit; `alert`, `alert-dialog`, `chart` and `progress` are used on other branches, and unpushed work may use the rest |
| `showToast` (`utils/toast.js`), `NotificationContext` | Duplicates Sonner, but Recruitment pages still call it (B5). `setNotificationCallback` is used on `dev` |
| BE: `zod` import in `payroll.controller.ts` | Unused here, but other branches use it; removing it now risks a broken merge |
| BE: `utils/email.ts`, `db/purge.ts` | Used on `zoe/BE` and `zoe/Backend`. `purge.ts` drops all tables outside production |

`loan-audit-log.model.ts` and the `src/types/*.d.ts` files look unused but are loaded by file pattern or by TypeScript. Keep them.

**Verification**

- Production builds before and after removal both pass, and the application JavaScript is identical. The CSS lost only classes that no remaining file uses.
- Frontend lint: 0 errors, 16 warnings, unchanged. Frontend unit tests: 11 of 11 pass.
- Edge page-state live tests (`tests/page-states.live.mjs`) pass for all four groups: directory, HR Manager, HR Officer and Employee. Sign-in and success states used the real backend and MySQL; other states were intercepted. The first runs overlapped and hit a time limit, with two browser crashes; every group then completed with no failures.
- Not run: other live suites and backend tests (no backend code changed). Backend lint already reports 1,129 errors; they were not touched.

**Git status at closeout** (branch `amelia/phase-2`, nothing staged, committed or pushed)

```text
orbit360-FE  (HEAD 27cbb0a)
 M DESIGN.md
 D src/components/ui/toast.jsx
 D src/components/ui/toaster.jsx
 D src/components/ui/use-toast.jsx
 D src/pages/employee-portal/dashboard/metric-card.jsx
Orbit360-BE  (HEAD e39c5a1)
 M docs/PROJECT-TODO.md
```

### C. Functional Verification and Integration

- [ ] Retain and execute the outstanding cases in [FULL-REGRESSION-TEST-PLAN.md](FULL-REGRESSION-TEST-PLAN.md) under the evidence rules in [REGRESSION-TEST-PLAN.md](REGRESSION-TEST-PLAN.md).
- [ ] Preserve the Performance/Appraisal authentication and record-level authorization blocker under Gbenga's ownership.
- [ ] Complete owned live state-changing verification for Payroll/Payslips; Employee Management, Onboarding and Document Management passed the owned local cycle on 22 Dec 2026.
- [ ] Verify non-local migrations, role grants, permissions, organizational assignments and environment configuration.
- [ ] Resume shared HR organizational-authorization adoption only after lead-developer coordination, D2/isolation decisions and an approved contract; do not adopt the preserved review branch.
- [ ] Integrate Recruitment, User Management and Gbenga-owned modules only from published, owner-verified checkpoints with approved security/workflow contracts.
- [ ] Preserve completed feature statuses and product acceptance; do not reopen them without an identified defect, dependency or approved improvement.

### Flexible execution sequence

Current sequence: **UX2-UX5 coordinated cycle -> G2 -> G3 -> G4 -> UX6**. G1 and UX1 are complete; engineering-governance milestones remain unstarted during the active UX cycle. Coordinate UX7 and functional regression with developer availability and architectural dependencies. Conclude with G5, UX8 and full system acceptance. This is a flexible priority order, not a rigid dependency chain or authorization to start the next item automatically.

## Phase 2 integration closeout and next workstreams

### Shared HR organizational authorization — paused for lead-developer coordination

**Status:** Paused. Specification decisions D1 and D3-D10 remain approved; D2 and dedicated database isolation remain unresolved. **Implementation ownership:** the lead developer intends to implement the shared mechanism and user/employee organizational scope fields; Amelia's preserved review work must not continue until coordination is complete. Each feature owner adopts the eventual approved contract in their module. See [the shared authorization specification](SHARED-HR-ORGANIZATIONAL-AUTHORIZATION.md).

- [x] Approve D1-B: HR Officers may access all and only explicitly assigned SBUs.
- [x] Approve `sm_hr_scopes` as the initial authoritative physical store behind a neutral shared model/service; preserve the separately applied `hr_organizational_scopes` history until forward reconciliation is approved.
- [x] Verify the integrated identity mechanism: nullable unique `users.employee_id` FK, exact linked identity in authentication/current-user handling, provisioning linkage, and Staff Movement relationship preservation.
- [ ] D2: confirm whether one deployment/database is one tenant/group or introduce an explicit tenant/group boundary. All-SBU interpretation must fail closed until bounded.
- [ ] Reconcile both applied assignment stores and non-local grants through an approved forward-only process; do not silently broaden access.
- [ ] Implement Staff Movement and HR Analytics adoption, then publish the developer integration contract.
- [ ] Integrate assignment administration with the assigned User Management work; do not create a third assignment store.
- [ ] Define production all-SBU grant safeguards, permanent unlinked-account policy, environment reconciliation reports and system-wide organizational-security adoption/audit.

The local closeout audit found no rows in either assignment table after fixture cleanup and therefore no local conflict or all-SBU grant to reconcile. Non-local state remains unknown. The loan-specific integration gap is corrected at the current D1-A checkpoint: review/authorization recipients and Authorization Center queues now compose feature permission, account/employment eligibility, workflow stage, maker/checker and exact existing `hr_organizational_scopes` coverage. This does not implement D1-B, reconcile the two stores or authorize the planned shared service.

### Engineering and architecture governance — G1 complete; G2-G5 planned

**Status:** G1 documentation foundation completed on 15 Dec 2026; no enforcement, CI or repository governance was implemented. G2 is the next engineering-governance stage after UX1. Proposed central integration branch: `famous-orbit360`; Amelia's personal branch is not the permanent integration branch and the permanent policy remains unapproved.

- [x] Establish permanent architecture/engineering documentation and align `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` in both repositories while preserving frontend `DESIGN.md` authority.
- [ ] Publish the lead-developer-approved shared authorization/infrastructure contracts and add architecture validation scripts in G2; G1 does not publish the paused review implementation.
- [ ] Add automated security/regression coverage in G2, GitHub Actions in G3, and branch protection/CODEOWNERS/pull-request standards in G4 with repository-owner authorization.
- [ ] Enforce changed-source backend lint against a verified baseline and paired frontend/backend compatibility checks.
- [ ] Establish shared regression coverage, staging configuration/deployment verification and developer synchronization/adoption.

Current proposed CI baseline: backend automated tests, TypeScript check and build; frontend lint with zero errors and production build; changed-source backend lint with no new violations; migration-integrity verification; security regression; paired API/UI compatibility; and architecture validation once the shared foundation exists. Repository-wide backend lint debt remains visible: `npm run lint` reported 967 findings and `npx eslint "src/**/*.ts"` reported 92 inherited source errors at the integration baseline.

### Enterprise employee registration and account provisioning — assessment

- [ ] Assess bulk basic employee registration, account provisioning and secure activation for organizations with hundreds of employees.
- [ ] Separate employment, account, profile and payroll-readiness states; support progressive profile completion and employee self-service personal data.
- [ ] Assess restricted compensation/financial configuration, compensation templates/imports, bank verification, benefits/deductions/tax readiness and audit controls.
- [ ] Include permanent user-to-employee identity, organizational assignment at registration, batch authorization and maker/checker controls.

This is an assessment item only. It does not authorize bulk registration or Employee Management redesign.

### Legacy phase mapping

- **Phase A — integration stabilization:** G0 and the recorded integration closeout establish the preserved baseline; outstanding functional verification remains active.
- **Phase B — shared architecture:** paused under lead-developer coordination; D2 and dedicated database isolation remain unresolved, and the review branch is not an approved baseline.
- **Phase C — engineering governance:** represented by G1-G5 above.
- **Phase D — team integration:** owner-verified checkpoints integrate through the future approved branch/review process.
- **Phase E — product/production readiness:** represented by UX8, G5 and final system acceptance.

This mapping preserves earlier references; the coordinated three-workstream roadmap is the current sequencing authority.

## Stabilization ownership and workstreams

Both repositories remain on `amelia/phase-2`; this ownership reconciliation does not rename or create branches. There is no separate Phase 2 feature-development assignment for Amelia.

**Amelia:** Staff Movement (completed and product-owner accepted), Notification Center (completed for approved scope), Design System foundation (completed), Employee Dashboard (development-complete and product-owner accepted), HR Analytics Dashboard (development-complete and product-owner accepted), existing functional bug fixes, cross-module UI/UX consistency, navigation and responsive improvements, and product acceptance/integration oversight.

**Gbenga:** Disciplinary Action, KPI Management, Performance Management and Appraisals. Gbenga reports that his latest local merge reconciliation is complete, but it has not been pushed and its commit state is not independently confirmed. Disciplinary Action has substantial reported local implementation; KPI, Performance and Appraisals remain under development. None is centrally integrated or accepted. The urgent Performance authentication and record-level authorization findings remain assigned to Gbenga and must not be remediated through Amelia's implementation scope.

**Other developers:** the Recruitment developer reports assigned work complete, but integration, regression and product acceptance are unverified. User Management remains under development with its assigned developer and depends on the shared organizational-assignment administration contract.

### Security remediation

- [x] Close Leave cancellation cross-record deletion and related Leave read IDORs without adding permissions or migrations; 12 focused tests, TypeScript, lint and isolated Edge/MySQL verification passed. See the [security record](LEAVE-MANAGEMENT-SECURITY-REMEDIATION.md).
- [ ] Gbenga: secure Performance Management routes and enforce record-level ownership/permissions before exposure.
- [ ] **Potential data exposure — lead developer to investigate (found 26 Dec 2026):** the payroll file `payroll-reports/1769281897541-f82b66797_Payroll_2026-01_2026-01-13.csv` has been tracked in Git since commit `d3e021e` (24 Jan 2026). It is on `amelia/phase-2`, `dev`, `famous-orbit360`, `oluwaseun`, `gbenga/phase-2`, `zoe/BE` and `zoe/Backend` on GitHub. Its contents were not opened, so whether it holds real employee data is unknown. Until the lead developer decides, do not open or remove it, or rewrite Git history. Deleting the file alone would leave it in the history. Related: the web exposure blocker for `payroll-reports/` near the top of this document.

### Functional stabilization

- [ ] Amelia: investigate and fix verified existing functional bugs, with focused regression and ownership checks.
- [ ] Verify the outstanding loan, training and approval-transition follow-ups listed below; do not reopen completed Staff Movement or Notification Center scope without a confirmed dependency.

### UI/UX improvements

- [ ] Amelia: complete cross-module consistency, navigation and responsive improvements using the approved Design System. The 18 Dec UX2-UX5 cycle corrected Authorization placement and personal/HR Leave separation, shared Leave states and attachment removal; broader legacy-module review remains active.
- [x] Complete Employee Dashboard development and product-owner acceptance; Amelia's visual/product review relies on the recorded technical evidence and did not independently repeat every automated or live scenario.
- [x] Amelia: assess the HR Analytics Dashboard, current calculations, available data and access risks without implementing the enhancement.
- [x] Approve D1–D5 and implement the HR Analytics scope, metric and security decisions.
- [x] Amelia: HR Analytics Dashboard product-owner acceptance completed on 18 Dec 2026; non-local deployment remains separate.

### Parallel developer completion

- [ ] Gbenga: complete Disciplinary Action, KPI Management, Performance Management and Appraisals after their approved requirements and security controls are established.
- [ ] Other developers: complete Recruitment requisitions and the partial User Management implementation.

### Integration and product acceptance

- [x] Complete the controlled local integration of the latest `famous-orbit360` changes, including conflict reconciliation, auto-merge review, migration audit, automated regression and real Edge/MySQL acceptance. Developer merge commits, pushes and product acceptance remain separate.
- [ ] Amelia: coordinate integration and product acceptance of completed existing modules, preserving module-owner boundaries and reporting blockers or unverified behavior.

Outstanding live acceptance remains owned by each assigned feature developer, with Amelia coordinating integration verification:

- [x] **Employee Management (local development verification):** the disposable Edge/MySQL harness proved organization, job-role and supervisor selection, creation request persistence, separate HR Manager authorization, linked account creation, password-setup issuance and exact cleanup. Amelia's product acceptance and non-local role configuration remain pending.
- [x] **Onboarding (local development verification):** the same owned harness proved private upload persistence across reload, secured scoped review, notification-backed versioned approval, rejected invalid terminal reversal and exact file/row cleanup. There is still no distinct assigned reviewer; changing that workflow requires a product decision.
- [x] **Document Management (local development verification):** the owned Edge/MySQL harness proved private upload, download, persistence across reload and a later session, the confidential-access matrix, sharing changes, deletion request, rejection, approval with file removal, notifications and exact cleanup. Amelia's product acceptance and production storage configuration remain pending.
- [ ] **Payroll/Payslips:** verify disposable payroll generation/authorization and salary/report boundaries without altering existing payroll rows. Prerequisite: a safe synthetic pay-period/SBU fixture and module-owner-approved cleanup.

### Production readiness

- [ ] Verify deployment migrations, role grants, HR scopes, onboarding permissions and environment configuration.
- [ ] **Financial accuracy blockers:** F8 (NHF deduction) and F10 (loan interest and deductions, including historical reconciliation) must be resolved by the payroll owner before release; the loan owner confirms the F10 interest method and schedule.
- [ ] **Recruitment security blocker:** F13 (missing permission checks on recruitment routes) must be fixed, reviewed by the lead developer and covered by API tests before Recruitment is released.
- [ ] Resolve the Staff Movement authoritative-organization-data, statutory and confidential-document prerequisites without reopening its accepted workflow.

## Notification Center and workflow recipients

**Status:** Completed for the approved in-app scope; external environments still require migration/configuration verification. **Owner:** Amelia. **Priority:** High. **Documentation:** [NOTIFICATIONS.md](NOTIFICATIONS.md), [workflow map](NOTIFICATION-WORKFLOW-MAP.md), [role-based notifications plan](ROLE-BASED-NOTIFICATIONS-PLAN.md), [Revision 5 result](STAFF-MOVEMENT-REVISION-5.md).

Product has approved the role-notification D1–D5. Training HR-stage enforcement, reviewer event delivery, new categories, workflow occurrence dedupe and focused tests are implemented. Revision 5 A–H records representative cross-role browser verification against the actual frontend, backend and MySQL. Performance/appraisal notifications remain deferred behind their separate authorization work.

Regression follow-up: the loan form reads the newly selected loan type's tenure; the authorization view exposes pending decisions from the scope- and maker/checker-filtered queue and selects an available initial tab. Exact-SBU installed-Edge/MySQL verification on 12 December 2026 proved eligible-only `LOAN_REVIEW`/`LOAN_AUTHORIZATION` delivery, unrelated-recipient exclusion, list/detail/decision denial, Authorization Center alignment, final approval and requester outcome. Both notification migrations were applied to local `orbit360_dev` on 25 November 2026; other environments have not been verified.

Historical verification includes the 162-test checkpoint and the later Revision 5 full result of 213/213 backend tests plus live scenarios A–H. Authenticated local loan return cycles confirmed `PENDING_REVIEW` and occurrence-specific reviewer notifications; the misleading final-rejection response was corrected and retested. The remaining notification work is deployment/configuration verification outside local development and separately approved reliability or new-event scope, not completion of the approved in-app Notification Center.

Implemented: central registry, service and recipient resolution; owner-facing leave, loan, training, complaint and exit events; reliever on approved leave; channel preferences, polling and acknowledgement. Frontend has notification history, preferences and central self-toast suppression. These are implementation observations, not a new acceptance test.

- [x] Deliver supervisor, HR Officer/Manager and eligible reviewer/approver workflow events through the central Notification Center.
- [x] Resolve recipients from a persisted supervisor or active existing-permission queue, with maker/checker and account eligibility exclusions.
- [x] Align loan reviewer/approver delivery and Authorization Center counts/queues with exact existing organizational coverage; fail closed when the subject employee or effective scope is unavailable.
- [x] Preserve after-commit dispatch, preferences, polling acknowledgement, self-toast suppression, and complaint confidentiality.
- [x] Apply `20261126120000-extend-workflow-notification-categories.cjs` and `20261126120100-onboarding-decision-version.cjs` to local development with explicit approval.
- [x] Complete representative browser delivery checks with supervisor, HR Officer, HR Manager and requester accounts.

**Product decisions:** no durable notification outbox is documented. Background/offline reliability work and any future category or recipient changes need separate approval.

## Employee dashboard

**Status:** Completed for the approved scope on 5 Dec 2026; development-complete and product-owner accepted. **Owner:** Amelia. **Priority:** Closeout. **Dependencies:** deployed owner-scoped APIs and notification feed. **Documentation:** frontend `src/pages/employee-portal/dashboard/PersonalDashboard.jsx`, `tests/employee-dashboard.live.mjs`, `DESIGN.md`; [employee dashboard specification](EMPLOYEE-DASHBOARD-UX.md); [NOTIFICATIONS.md](NOTIFICATIONS.md).

Implemented: personal dashboard summary endpoint, owner-scoped request counts and recent requests, annual leave balance, active loans, latest approved payslip, personal profile, designation, department, SBU, reporting manager, quick actions and existing notification feed. Final verification passed the real UI/API/MySQL role and isolation matrix, live status refresh, all quick actions, 1440/1024/768/390/320 layouts, keyboard focus and separately identified error/retry fault injection. Backend passed 221/221 tests and TypeScript; frontend build and targeted dashboard/live-script lint passed. Desktop and mobile evidence and retained manual accounts are recorded in the [employee dashboard specification](EMPLOYEE-DASHBOARD-UX.md).

- [x] Define and implement owner-only activity summaries and consolidated My Requests using the authenticated personal-dashboard endpoint.
- [x] Add approved quick actions, recent notifications and relevant personal employment information.
- [x] Verify loading, empty, error/retry, access control, account switching and responsive states; company-wide HR analytics and other employees' private information remain excluded.

**Product-owner acceptance:** Amelia accepted the existing implementation after completing her visual and product-owner review on 5 Dec 2026. The acceptance relies on the recorded technical evidence and does not represent an independent repetition of all automated or live scenarios. No outstanding Employee Dashboard product decision was inferred or introduced during development acceptance.

## HR Analytics dashboard

**Status:** Completed for the approved development and UX1 product-acceptance scope on 18 Dec 2026. **Owner:** Amelia. **Priority:** Deployment readiness. **Dependencies:** migration, approved role grants and explicit organizational assignments in each environment; paused shared organizational authorization remains subject to lead-developer coordination, D2 and dedicated database-isolation decisions. **Documentation:** [specification](HR-ANALYTICS-DASHBOARD.md), frontend `src/pages/hr-portal/dashboard/Dashboard.jsx`, backend `src/dashboard`, frontend `tests/hr-analytics.live.mjs`, frontend `DESIGN.md`.

Implemented: explicit `VIEW_HR_ANALYTICS` plus effective-dated group/SBU assignments; current-SBU-locked HR Officer analytics; group-wide and cross-SBU HR Manager filtering; current total/active/suspended/on-leave snapshots; scoped/group hiring and zero-filled trend; gender, manager-only SBU, employee-backed department and tenure distributions; tenure bars; four-card wrapping; actionable leave, loan, training, onboarding and Staff Movement cards; department/date/reset filters; responsive/error/access states; HR Manager-only Authorization Center navigation; and the directly related department, loan, training and onboarding security remediation. Exit, attrition, historical headcount, assignment-at-hire history, employment type and compensation remain deferred.

UX1 corrections: the reporting period cannot be cleared; operational backlogs precede analytical charts; hiring and tenure values have labelled summaries; chart SVGs no longer create sequential keyboard stops; missing gender remains `Unknown` with concise completeness context; all-SBU department dependency is explained; zero hiring uses the shared empty state; and mobile hiring labels remain readable with every monthly value discoverable. The registered training-request employee alias was also restored so real HR Officer/Manager permissions cannot break operational backlog loading.

- [x] Review the existing UI, API, metric calculations, data models, filters, permissions and organizational access behavior; record per-metric feasibility and definitions.
- [x] Approve and implement D1–D5: analytics audience, explicit SBU/group scope, workforce status semantics, reliable history boundary, actionable backlog rules and security remediation.
- [x] Secure the organization dashboard and department filter dependencies, remove salary aggregates and enforce server-side filter scope.
- [x] Implement reliable current-assignment metrics and clearly bounded scoped/group hiring while preserving the accepted Employee Dashboard and Staff Movement workflow.
- [x] Pass six focused analytics tests, the complete 227-test backend regression suite, TypeScript, targeted frontend lint/build and real Edge/MySQL role/scope acceptance at 1440/1024/768/390/320.
- [x] Implement and verify the approved UX1 corrections with seven focused HR Analytics tests, current full backend regression, backend/frontend builds, full and focused frontend lint, installed-Edge role/security checks, retained-account verification and updated desktop/mobile evidence.
- [x] Amelia: product-owner review and acceptance of wording, hierarchy and retained desktop/mobile evidence completed on 18 Dec 2026; existing technical evidence remains authoritative and was not independently rerun as part of acceptance.
- [ ] Other environments: apply the migration, grant the permission to approved job roles and provision explicit assignments through the admin API.

**Schema/permission impact:** migration `20261205120000-hr-organizational-scopes.cjs` and permission `VIEW_HR_ANALYTICS` are implemented. Fresh seed definitions grant the capability to HR Operations and HR Manager roles but create no implicit data scope. Administrators provision effective-dated assignments separately.

**Deferred data gates:** exit workflow and employee exit fields are not synchronized; pre-30-Nov-2026 assignment history is incomplete; employee employment type is not stored. These gaps block exit/attrition/historical/scoped-hiring metrics and must not be filled with inferred records.

## KPI management

**Status:** Pending. **Owner:** Gbenga. **Priority:** Medium. **Dependencies:** approved KPI specification, ownership/permissions and performance model. **Documentation:** `src/features/performance`, frontend `src/components/performance`.

Implemented: no dedicated KPI library or assignment workflow was identified in the inspected feature inventory; goals exist, but are not evidence of a KPI product.

- [ ] Define KPI library, creation, management, assignment, tracking and reporting.
- [ ] Establish the data model and integration with goals/appraisals; verify any existing reusable capability.
- [ ] Implement and verify only after an approved specification and plan.

**Product decisions:** ownership, measures, targets, scoring, review periods, access and approval rules.

## Performance management

**Status:** Partially implemented. **Owner:** Gbenga. **Priority:** Urgent security remediation, then Medium feature completion. **Dependencies:** security review and KPI/appraisal decisions. **Documentation:** `src/features/performance/performance.routes.ts`, frontend `src/components/performance`, [workflow map](NOTIFICATION-WORKFLOW-MAP.md).

Implemented: backend goal CRUD/progress and dashboard routes; frontend goal and feedback components exist. Check-in, recognition, analytics and development-planning components include coming-soon placeholders. Dedicated performance routing and functional integration require verification.

- [ ] Verify goals/OKRs and feedback persistence, routes and permissions end to end.
- [ ] Specify and implement check-ins, recognition and performance reports; do not count placeholders as functionality.
- [ ] Audit access and ownership enforcement for performance endpoints before exposure; workflow map notes routes lack local authentication middleware, and app-level protection must be checked.
- [ ] High priority: secure performance routes and enforce record-level ownership/permissions. Local code inspection found no global or route authentication; an unauthenticated HTTP request reached a mocked goal lookup and returned 200. The probe hit a Windows libuv shutdown assertion after its assertion passed, so repeat it in a stable test environment and verify deployment controls. Do not expose performance/appraisal notifications before remediation.
- [ ] Remediation proposal: authenticate the performance router, define explicit permissions for cycle administration and reporting, and enforce owner or assigned-manager checks on each goal and appraisal read and mutation. Confirm manager identity and approval policy before implementation; add unauthenticated, cross-employee, unauthorized-manager and permitted-role regression tests. Current controllers look up records by ID and mutate them without a requester ownership check, so authentication alone is insufficient.

**Product decisions:** goal/OKR ownership, visibility, feedback privacy, review and reporting audiences.

## Appraisal management

**Status:** Partially implemented. **Owner:** Gbenga. **Priority:** Medium. **Dependencies:** performance security, manager identity mapping and approved cycle policy. **Documentation:** `src/features/performance/performance.routes.ts`, `appraisal.model.ts`, [workflow map](NOTIFICATION-WORKFLOW-MAP.md).

Implemented: backend cycle and appraisal create/update/submit/review routes. Employee UI, quarterly rules and reporting are not established by route existence.

- [ ] Verify cycle lifecycle and appraisal permissions/end-to-end behavior, including employee and manager identity mapping.
- [ ] Specify quarterly cycles, employee/manager goal agreements, employee appraisal screens, review and reporting.
- [ ] Assess approval, return and notification requirements against real transitions.

**Product decisions:** cycle cadence, agreement and review sequence, scoring, manager identity, confidentiality and reporting access.

## Staff movement

**Status:** Completed for the approved development scope and accepted by the product owner on 4 Dec 2026. **Owner:** Amelia. **Final approved workflow:** current supervisor selects an existing direct report and initiates → HR Officer authorizes → HR Manager authorizes → receiving supervisor accepts → receiving supervisor confirms actual resumption → the system atomically completes reassignment and notifications. Production readiness remains separate. **Priority:** Closeout. See the [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md), [Revision 6](STAFF-MOVEMENT-REVISION-6.md), [requirements](STAFF-MOVEMENT-REQUIREMENTS.md) and [technical specification](STAFF-MOVEMENT-SPEC.md).

- [x] Record approved D1?D9 and implement organizational configuration, effective-dated assignments and Staff Movement notification category.
- [x] Register company-scoped configuration APIs, implement principal and delegate checks for all six authority roles, append transactional audit, enforce persisted state guards and protect historical workflow versions and stages.
- [x] Verify the four backend controls with 13 focused tests, 179 full-suite tests, TypeScript and both repository diff checks.
- [x] Recover `20261126161000-staff-movement-active-request-constraint.cjs` on local `orbit360_dev`. The generated slot and unique employee/slot index passed real competing-transaction, rollback, status and recovery tests. All four Staff Movement migrations are recorded. Final verification passed 27 focused tests, 193 backend tests, six frontend notification tests, TypeScript and both repository diff checks. See the specification for deployment compatibility and the separate path for an already-applied trigger migration.
- [x] Implement Phase 2 request intake, review queues, independent approvals, corrections, audit and notification dispatch. See the [Phase 2 implementation and verification record](STAFF-MOVEMENT-PHASE-2.md).
- [x] Build HR and employee Staff Movement intake, personal and assigned queues, request details, revisioned decisions and configuration. See the [Phase 3 implementation and acceptance record](STAFF-MOVEMENT-PHASE-3.md).
- [x] Product-owner acceptance of the restored Revision 6 workflow and user experience recorded on 4 Dec 2026. This acceptance reused existing verification evidence and did not independently repeat every automated or manual scenario.
- [ ] Before production, replace synthetic organization data with authoritative organization data and publish the approved approval matrices. Confidential supporting files require movement-scoped storage and access checks before enablement.
- [ ] Other developers: specify and implement Request New Staff and replacement requisitions under Recruitment, linked to approved positions and headcount when available.
- [x] Integrate review, correction and outcome notifications for submission and approval.
- [ ] Implement downstream events and scheduled reminders with their respective workflow phases.

**Approved:** D1–D9, including explicit scoped assignments, protected letters, separate consent, effective-date processing and Recruitment ownership of new-staff requisitions. Remaining external inputs include authoritative organization data, approver assignments, approved letter templates and consent policy. KPI, Performance and Appraisal integrations remain deferred; existing regression and security release blockers remain unchanged.

### Staff Movement requirements revision (completed and accepted)

**Status:** Revisions 1–6 are implemented, development-verified and accepted by the product owner. Final canonical workflow: current supervisor initiates for an existing direct report -> HR Officer authorizes -> HR Manager authorizes -> receiving supervisor accepts -> Awaiting Resumption -> receiving supervisor confirms -> atomic reassignment and completion notifications.

- [x] Revision 1: audit existing implementation, reuse and remediation matrix, permission matrix, state machine, database and cross-module impact, phased plan (29 Nov 2026). No code, migration or data changes.
- [x] Product approval of the plan and the 20 decisions D1–D20 (29 Nov 2026; revision plan §12). Cross-SBU movement is approved (D10).
- [x] Rev 2: backend supervisor-only initiation, same- and cross-SBU destination validation, HR Officer and HR Manager authorization with explicit `sm_hr_scopes` scope (D20), return/resubmit, cancellation (D4), legacy freeze and read-only legacy drafts with audited HR withdrawal (D13, D14), amendment conflict guard (D19). Migrations `20261129100000` and `20261129101000` applied locally. 203/203 backend tests, 37/37 live API checks. See [STAFF-MOVEMENT-REVISION-2.md](STAFF-MOVEMENT-REVISION-2.md). Backend only; no browser acceptance.
- [x] Approved D21–D26 (30 Nov 2026): supervisory eligibility, payroll-safe cross-SBU completion, SBU structure, HR Manager payroll readiness, independent SBU payroll, automatic payroll eligibility.
- [x] Rev 3: receiving supervisor acceptance and decline, Awaiting Resumption, early-date authorization and late reasons, transactional completion (employee, user, assignment history, resumption evidence), D18/D19 checks, cross-SBU payroll guard and readiness, independent payroll generation, Employee Management payroll guard and history, event and recipient contracts, fixture script. Migrations `20261130100000` and `20261130101000` applied locally. See [STAFF-MOVEMENT-REVISION-3.md](STAFF-MOVEMENT-REVISION-3.md) and the [Codex handover](STAFF-MOVEMENT-CODEX-HANDOVER.md).
- [x] Revision 3 closeout (30 Nov 2026): payroll generation, cross-SBU completion and Employee Management SBU changes serialize on the SBU rows (`lockPayrollCompanies`); verified in both operation orders on MySQL. Local test-role grants applied with `npm run seed:staff-movement:test-access` (approved); synthetic fixtures via `npm run seed:staff-movement:fixtures`.
- [ ] Other environments: apply the seed grants (`REVIEW_STAFF_MOVEMENT`, `APPROVE_STAFF_MOVEMENT`, `SUPERVISE_EMPLOYEES`) and explicit HR scope grants through the configuration API after approval.
- [x] Revision 4 frontend ownership — Codex. Implemented and live-verified 1 Dec 2026 with isolated Playwright/Edge against the real frontend, backend and `orbit360_dev`; A–G passed and desktop/mobile screenshots were inspected.
- [x] Revisions 5 and 6 implemented and development-verified; product-owner acceptance recorded 4 Dec 2026. The developer retains all staging, commit and push ownership.
- [ ] Confirm SBU legal-employer and statutory reporting requirements (PAYE remittance, pension employer codes, registration) before production cross-SBU payroll transfers (D23); not modelled.
- [x] Revised frontend replaces the legacy form, paths and actions and is compatible with the revised API. `/staff-movement` passed supervisor, HR, receiver and negative-access live acceptance.
- [ ] Staff Movement code complexity: refactor `staff-movement.requests.ts` (`applyCommand`, `access`), `completion.ts`, `intake.ts` and `events.ts` into smaller handlers; several functions exceed the lint complexity threshold.
- [x] Rev 4: supervisor and HR views, fixed movement wizard, action dialogs, HR scope configuration, Authorization Center inline list, role navigation, isolated Playwright automation and live A–G verification. Full frontend lint was run but remains red on the unrelated repository baseline (123 errors, 22 warnings); focused changed-file lint, build, focused tests and mocked browser pass.
- [x] Rev 5: notification events (resumption due, completion), approved recipient matrix and employee-final-only delivery. See [Revision 5](STAFF-MOVEMENT-REVISION-5.md).
- [x] Rev 6 development: navigation, actor audit/timeline, action-specific confirmations, resumption validation, targeted regression and manual fixture preparation. See [Revision 6](STAFF-MOVEMENT-REVISION-6.md).
- [x] Final product-owner acceptance completed 4 Dec 2026. Existing evidence was reviewed; this closeout does not claim every prior scenario was rerun. Preserve or remove the local manual fixture only through an explicitly authorized, exact-ownership cleanup.
- [ ] Dispose of the two local legacy `EMPLOYEE_VOLUNTARY` drafts (ids 874 and 875) through the audited HR withdrawal when explicitly authorized (D14). They are read-only and still hold their employees' active slots.

### Employee maintenance enhancement (separate from Staff Movement)

- [ ] Payroll regeneration for rejected or cancelled batches: `payroll_batches` is unique per (`pay_period`, `company_id`), so a rejected or cancelled period cannot be regenerated for that SBU (pre-existing; found in the Revision 3 audit).
- [ ] Replace full-record amendment snapshots with field-level amendments (changed fields plus prior values) so unrelated edits need not be blocked while a Staff Movement request is in progress. Revision 2 uses a conservative whole-record guard (D19).

- [x] Navigation: Staff Movement removed from ordinary employee navigation and placed under HR resources › Workforce management (29 Nov 2026, frontend `docs/NAVIGATION-RESTRUCTURE.md`).
- [x] Supervisor entry under Team management is enabled only when authoritative capabilities allow initiation; ordinary employees have no entry and direct-route access is denied.
- [x] Legacy `EMPLOYEE_VOLUNTARY` initiation is frozen outside the revised flow; revised routes enforce server-side capability, participant and scope checks.
- [x] Role-specific Outgoing, Incoming, Drafts/History, authorization, resumption and closed/completed views are contained inside the module without extra sidebar links.
- [x] Revised specification was approved and Revisions 2–4 were implemented.

## Navigation and information architecture

**Status:** UX2 corrections implemented and development-verified on `amelia/phase-2`; awaiting Amelia's product acceptance. **Owner:** Amelia. **Priority:** High. **Documentation:** frontend [`docs/NAVIGATION-RESTRUCTURE.md`](../../orbit360-FE/docs/NAVIGATION-RESTRUCTURE.md), `DESIGN.md` §10.

- [x] Audit existing navigation, routes and visibility rules for employee, supervisor, HR Officer, HR Manager and admin.
- [x] Restructure `Layout.jsx`: Dashboard first, section headings, Staff Movement relocated, HR Manager title detection fixed, nested-route active state.
- [x] Restrict Authorization Center navigation to HR Managers; preserve supervisor direct-report behavior through notifications/secured routes and HR Officer review work through HR Resources.
- [x] Remove personal Leave Management approval/employee-wide tabs; retain the page header, request action, balance and personal history, with HR employee review under **HR resources → Leave Approvals**.
- [x] Audit employee/HR pairs for loans, training, documents, complaints, exits and payslips; no equivalent cross-workspace tab duplication was found, so their separated routes were preserved.
- [ ] Product review of the hierarchy and of the kept existing labels (Leave Management, My Payslips, Document Hub, Exit Management, Exit Review, Leave Approvals, Payrolls, Training Requests Review).
- [ ] Decide whether Install App keeps its link: `/installapp` has no route (pre-existing).
- [x] HR Managers manage onboarding (product decision, 29 Nov 2026). Every onboarding endpoint requires `MANAGE_ONBOARDING`, which only the HR Officer job role held, so HR Managers received 403 errors. `MANAGE_ONBOARDING` was added to the Chief Human Resource Manager job role in local `orbit360_dev` (`INSERT IGNORE`, 31 → 32 rows) and in both seed scripts for fresh databases. Other environments need the same row added. The sidebar shows Onboarding only with this permission; without it the page shows "Access denied" (admins still lack it).
- [ ] Add KPI Management, Performance, Appraisals and Disciplinary Action entries only when their modules ship.

## Disciplinary action

**Status:** Substantial implementation reported on Gbenga's local reconciled work; not pushed, independently verified, integrated or accepted. **Owner:** Gbenga. **Priority:** Medium. **Dependencies:** published checkpoint, approved policy, confidentiality and access-control design. **Documentation:** [workflow map](NOTIFICATION-WORKFLOW-MAP.md) (historical inventory only).

The historical inventory found no dedicated feature in Amelia's inspected branch. That finding predates Gbenga's reported local implementation and must not be read as “no implementation.” Outstanding: confirm local commit state, publish verified checkpoints to `gbenga/phase-2`, synchronize with the future `famous-orbit360` foundation, adopt shared organizational authorization, complete feature work, run feature/integrated regression and obtain product acceptance.

- [ ] Specify case creation, investigation, review, verdicts and case history.
- [ ] Define retention, audit, access and notification requirements; implement and verify after approval.

**Product decisions:** sensitive-case visibility, participant roles, process, appeals and retention.

## User management

**Status:** Under development; integrated code is partial and not accepted. **Owner:** assigned User Management developer. **Priority:** High. **Dependencies:** shared organizational-assignment administration contract, authorization/security review and approved account-lifecycle policy. **Documentation:** `src/features/users/user.router.ts`, frontend `src/pages/user-management/*`.

Implemented: admin-gated backend list/create/update/get routes and frontend listing/create/update controls for access level, job role and status. Job-role permissions are represented in the interface. Existing status controls are not proof that every suspension requirement works end to end; no user-delete route appears in the inspected router.

- [ ] Verify listing, role/job-role changes, permission enforcement, account suspension and self-protection end to end.
- [ ] Define deletion/deactivation and permission administration; implement only approved missing capabilities.
- [ ] Adopt the neutral shared HR organizational-assignment administration API; do not introduce a separate assignment store.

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

**Status:** Completed for product designer's visual sign-off on Steps 1–4; UX2-UX5 verification and legacy adoption are in progress. **Owner:** Amelia. **Priority:** Ongoing. **Dependencies:** frontend `DESIGN.md` and shared components. **Documentation:** frontend `DESIGN.md`, `AGENTS.md`.

Implemented: tokens, shared patterns and documented designer sign-off. Sign-off is not evidence that every interaction has been automated or browser-tested.

- [ ] Follow `DESIGN.md` for every future frontend feature; reuse tokens, components and formatting.
- [ ] Create a Markdown implementation plan only for genuinely new or unresolved feature/UX scope; reuse approved specifications and include design-system compliance in verification.
- [ ] Document reusable pattern additions centrally and verify responsive and role-specific behavior.
- [x] Adopt shared page-header, statistic and data-panel loading/empty/error patterns in personal Leave Management; add labelled balance progress values and correct selected-attachment removal.

**Product decisions:** approve new patterns or departures where requirements are unclear.

## Proposed sequence

1. Gbenga: remediate the Performance route authentication and record-authorization exposure before release. Leave authorization remediation is complete.
2. Verify required migrations, role grants, HR scopes and onboarding permission deployment in each non-local environment.
3. HR Analytics product-owner acceptance is complete; deploy its migration, role grants and explicit assignments separately in each environment.
4. Resolve Staff Movement production data, legal/statutory and confidential-document prerequisites without reopening the accepted workflow.
5. Other developers: continue Recruitment and User Management completion as their policy decisions are resolved.
6. Gbenga: continue KPI, Performance/Appraisal and Disciplinary Action only after their specifications and security dependencies are approved.

**Dependency on Gbenga's implementation:** Performance security is a release dependency for Performance/Appraisal exposure and related notification expansion. KPI and Appraisal also depend on the approved Performance model. Amelia's stabilization work must report these dependencies and must not modify Gbenga's Performance, KPI, Appraisal or Disciplinary Action implementations on `amelia/phase-2`.

### Staff Movement production readiness

- HR and Finance must supply and validate the official branches, office locations, grades, approved positions and department mappings, cost centres, legal entities and subsidiaries, reporting hierarchy and approved headcount allocations. The local Test records are solely for development.
- Obtain business approval for the scoped reviewer appointments and workflow matrix, then publish and test by category. Record product-owner portal acceptance separately.
- Keep confidential attachments and protected movement letters disabled until storage, retrieval and issuance enforce request-level access. Public HR document references cannot provide that protection.
