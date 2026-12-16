# Full application regression test plan

Status: in progress. A build or mocked test does not establish an end-to-end pass. Each row is a test case; record evidence, defects and retests as testing progresses. Untested cases are Not Run; Blocked requires a specific obstacle. Use local isolated records and retain existing data. Avoid external email and destructive actions.

## Database-backed automated tests

Use a dedicated, disposable local MySQL database named `orbit_core_test`, separate from the application database. The Staff Movement tests that create fixture data and exercise migrations require this exact database name and a local host. Apply the required schema migrations and provide the reference data and test accounts required by the relevant suites before running them. Some notification tests require existing matching user and employee records without notifications.

Configure `.env.test` using `.env.test.example`, with test-only credentials and `DB_NAME=orbit_core_test`. The TypeScript suites load configuration from the process environment, so load that file explicitly before starting the suite, for example with Node 22 or later:

```bash
NODE_ENV=development node --env-file=.env.test "$(command -v npm)" test
```

The integration tests in `tests/integration/` are separate from `npm test`; the shared database helper reads `.env.test` directly and rejects database names that do not end in `_test` or match the application database. Some suites create and remove their own rows or temporary tables. Run them only against disposable test data, and prevent external email delivery in the test environment. Historical checkpoints below describe the databases actually used at the time.

**Revision 5 checkpoint (1 Dec 2026):** full backend regression passed 213/213 tests (26 suites) against local MySQL; backend TypeScript, frontend production build, 7 relevant frontend tests, focused changed-file lint, both whitespace checks and live A–H passed. Full frontend lint remains exactly the Revision 4 baseline at 123 errors/22 warnings. This checkpoint does not mark unrelated rows below as exercised or begin Revision 6.

**Revision 6 checkpoint (2 Dec 2026):** full backend regression passed 214/214 tests (26 suites); backend TypeScript, 11 relevant frontend tests, production build, frontend focused changed-file lint, Swagger YAML parse and both whitespace checks passed. Backend focused lint reports only four documented pre-existing findings in the touched files (three Staff Movement complexity findings and one synthetic test-password finding); no unrelated cleanup was performed. Targeted isolated-Edge acceptance passed HR/supervisor/employee navigation, direct authorisation modals and cancellation, actor timeline/audit, same-day completion persistence and employee notification, future-date guidance and mobile navigation. Revision 5 evidence remains authoritative for unaffected A–H behaviour. Full frontend lint was not repeated because its unrelated 123-error/22-warning baseline was unchanged. Final product-owner acceptance remains pending; see [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

**Revision 6 recovery checkpoint (3 Dec 2026):** focused tests passed 17/17 after restoring the canonical current-supervisor → HR Officer → HR Manager → receiving-supervisor acceptance/resumption flow. TypeScript, relevant frontend tests, production build, focused frontend lint and both whitespace checks passed. Isolated Edge completed the actual UI/API/MySQL journey, verified no generic acceptance/on-time-resumption comments, persisted reassignment and the four required completion recipients, then removed only its owned disposable record. `ORB/SM/2026/1511` remains for product-owner acceptance.

Scope sources: frontend `src/pages/index.jsx`, `src/api/apiRoutes.js`, backend `src/app.ts`, mounted feature `*.routes.ts`, `NOTIFICATIONS.md`, `NOTIFICATION-WORKFLOW-MAP.md`, and `ROLE-BASED-NOTIFICATIONS-PLAN.md`. Route files under `src/features/job-application/` are not mounted by the current `app.ts`; verify before treating them as active. Roles derive from authenticated employee relationships and job-role permissions, not job titles alone.

For every applicable case verify permitted and denied roles, validation, API method/payload/status/response, persisted state, reload, error/empty/loading behaviour, notification recipient/content/unread/read/link/preferences/deduplication, and privacy. Exercise approval and rejection using distinct isolated requests. Never modify or delete existing business records.

| ID | Feature / role | Expected workflow | Actual / defect / retest | Status |
| --- | --- | --- | --- | --- |
| 01 | Authentication / all | Login, refresh, logout and denied access | Not exercised | Not Run |
| 02 | Employee dashboard / employee | Own employment details and shortcuts | Not exercised | Not Run |
| 03 | Leave / employee and supervisor | Submit, validate, assigned review, approve/reject, owner and reliever notices | 26 Nov: authenticated create 201, wrong supervisor 403, assigned supervisor reject 200; persisted rejected and requester/supervisor notifications confirmed. Approval, reliever and UI still unverified. | Not Run |
| 04 | Loan / employee, HR reviewer, authoriser | Submit, review, return/reject, authorise and owner notices | QA loan 1 reached PENDING_DISBURSEMENT with expected notifications. QA loan 2 was reviewed and returned twice to PENDING_REVIEW, with occurrence-specific reviewer notifications and no final rejection notice. Corrected misleading return response and retested 200. Final rejection and UI submission remain unverified. | Not Run |
| 05 | Training / employee, supervisor, HR, authoriser | Submit, sequential review, approve/reject and notices | 26 Nov: authenticated submit 201, wrong supervisor 403, assigned supervisor, HR review and final approval 200; APPROVED and all five stage notifications confirmed. Rejection and UI remain unverified. | Not Run |
| 06 | Exit / employee, HR, authoriser | Submit, review, clear/reject, authorise and notify owner | Not exercised end-to-end | Not Run |
| 07 | Complaints / employee, HR, authoriser | Submit and review confidentially, authorize/reject, preserve anonymity | Not exercised end-to-end | Not Run |
| 08 | Documents / employee, HR, authoriser | Scoped list/download, management and deletion authorisation | Not exercised | Not Run |
| 09 | Payslips / employee and HR | Own payslips and authorised HR views | Not exercised | Not Run |
| 10 | Notifications / all | Feed, unread, read, preferences, polling, links and duplicate suppression | 1 Dec Rev 5: isolated-Edge live A/B/H passed against actual FE/BE/MySQL: bell/dropdown, search/category/status, read/unread/mark-all persistence, preferences, mobile, account isolation, polling acknowledgement and matching training-toast suppression. Staff Movement C–G and representative Leave/Loan/Training/Exit/Complaint delivery passed. 2 Dec Rev 6 reverified final Staff Movement completion delivery and safe exact-entity cleanup. | Pass |
| 11 | HR dashboard / HR | Authorised analytics and denial for others | Not exercised | Not Run |
| 12 | Employee management / maker and checker | Create/edit, authorize/reject; maker exclusion | Not exercised | Not Run |
| 13 | HR loans / reviewer and authoriser | List, review, decision, return and authorisation | Not exercised | Not Run |
| 14 | Payroll / HR and authoriser | Generate, approve/reject, overrides, reports and permissions | Not exercised | Not Run |
| 15 | Recruitment / HR and authoriser | Posting create/approval/rejection, candidate pipeline and offers | Not exercised | Not Run |
| 16 | Onboarding / employee and HR | Document submission, review/decision and notification | Not exercised | Not Run |
| 17 | Authorisation Centre / supervisor and checkers | Scoped queue, detail, approve/reject and maker exclusion | Not exercised end-to-end | Not Run |
| 18 | User management / admin | Listing and supported account/permission actions; non-admin denial | Not exercised | Not Run |
| 19 | Companies, departments and job roles / authorised users | Supported listing and management with validation and permissions | Not exercised | Not Run |
| 20 | Tax calculator / applicable user | Calculation, validation and error handling | Not exercised | Not Run |
| 21 | Performance API / security | Authenticated, owner/manager/authorized HR only | Router lacks authentication and record ownership checks; prior unauthenticated mocked probe reached handler. Remediation requires approval. | Fail |
| 22 | Performance and appraisal UI | Verify actual routes and persisted workflows, distinguish placeholders | No dedicated page route found in `src/pages/index.jsx`; backend endpoints exist | Not Run |
| 23 | API contract and schema / all mounted routes | Compare every mounted route, frontend caller, payload, response and authorisation | Inventory started; endpoint-by-endpoint verification incomplete | Not Run |
| 24 | Leave cancellation / unauthorised employee | Cannot cancel another employee's request | Code inspection: `LeaveController.cancel` loads by ID and destroys without checking owner or permission. Browser exploitation has not been attempted. | Fail |

Performance affected endpoints: `/api/v1/performance/dashboard`, `/goals` and `/goals/:id` (including progress), `/cycles` and `/cycles/:id` (including activate/close), and `/appraisals` and `/appraisals/:id` (including submit/review). Proposed remediation: authenticate the router; establish approved employee-owner, assigned-manager and authorised HR/admin rules; scope reads and writes to records; test anonymous, cross-employee, wrong-manager and permitted cases. Authentication alone is insufficient. Obtain product approval for the access matrix before substantial authorisation changes.

Previous verification: local migrations for workflow categories and onboarding decision version applied; backend suite 162/162 passed; frontend production build, targeted lint and five notification tests passed. These do not count as browser workflow passes.

26 Nov additional read-only smoke checks: authenticated employee GET requests returned 200 for dashboard, employee self, employee loans/training, notification unread count/preferences, document and folder lists, own complaints, leave types, authorisation counts and loan types. These status checks do not prove complete module workflows or permission isolation.
