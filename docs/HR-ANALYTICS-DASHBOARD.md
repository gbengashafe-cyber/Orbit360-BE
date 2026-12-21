# HR Analytics Dashboard

**Status:** Approved decisions D1–D5 implemented and development-verified on 7 Dec 2026. The approved UX1 corrections were implemented, development-verified and accepted by Amelia after manual product review on 18 Dec 2026. Non-local deployment and the architectural dependencies below remain separate.

## Delivered scope

The HR Analytics Dashboard now provides secure current-workforce snapshots, hiring activity within the effective organizational view, current organizational distributions, tenure, and actionable workflow backlogs. It preserves the accepted Employee Dashboard at `GET /api/v1/dashboard/me` and does not change Recruitment, User Management, Performance, KPI, Appraisal or Disciplinary Action.

Delivered frontend: `orbit360-FE/src/pages/hr-portal/dashboard/Dashboard.jsx` at `/hr-dashboard`.

Delivered APIs:

- `GET /api/v1/hr-dashboard` — HR analytics, requiring `VIEW_HR_ANALYTICS` and an effective organizational assignment.
- `GET /api/v1/dashboard` — the same protected analytics contract; it is no longer a generally authenticated aggregate endpoint.
- `GET /api/v1/dashboard/me` — unchanged personal Employee Dashboard.
- `GET|POST /api/v1/hr-dashboard/scopes` and `PATCH /api/v1/hr-dashboard/scopes/:id/revoke` — administrator-only assignment administration.

## Approved decisions

- **D1 — Explicit HR organizational scope.** Analytics access requires both the `VIEW_HR_ANALYTICS` capability and effective-dated rows in `hr_organizational_scopes`. A `NULL company_id` is an explicit group-wide HR Manager grant. An HR Officer is locked to the current SBU on the officer's employee record, and that SBU must be covered by an active explicit assignment. Absence or mismatch denies access. Job title, department name, admin role and Staff Movement scope do not implicitly grant analytics.
- **D2 — Workforce eligibility.** Total workforce is `ACTIVE + ON_LEAVE + SUSPENDED`. Active employees are `ACTIVE + ON_LEAVE`. Employment suspension is shown separately. Employee employment status and user account status remain independent.
- **D3 — Filters and history.** HR Managers can filter group-wide data by SBU, dependent department and reporting dates. HR Officers have their current SBU preselected and locked, while department and reporting-period filters remain available. Workforce and scoped hiring use the employee's current SBU/department row; they do not claim historical assignment-at-hire attribution.
- **D4 — Actionable backlogs.** Operational cards use actual capability, organizational scope, supervisor relationship, workflow stage and maker/checker exclusions. Counts link to existing authorized queues.
- **D5 — Security remediation.** The department router now requires authentication and admin authority for writes. Organization-wide dashboard endpoints require analytics capability and scope. Salary aggregates were removed entirely; any future compensation analytics requires a separate explicit permission and design.

## Authorization model and provisioning

Migration `20261205120000-hr-organizational-scopes.cjs` creates effective-dated assignments with grantor/revoker attribution, date integrity, lookup indexes and a uniqueness guard for one active user/SBU assignment. Revoke an existing row before renewing the same user/SBU grant.

Access is fail-closed:

1. Authenticate the account.
2. Require `VIEW_HR_ANALYTICS` through the job-role permission system.
3. Resolve effective rows for the Lagos calendar date.
4. For an HR Officer, require the employee's current SBU to be assigned, force that SBU into the request and reject any attempted SBU override.
5. For a group-wide HR Manager, allow all-SBU or selected-SBU views.
6. Populate departments represented by current workforce records in the effective SBU and verify any requested department belongs to that SBU.

Fresh database seed definitions grant `VIEW_HR_ANALYTICS` to HR Operations and HR Manager job roles, but do not create organizational assignments. An administrator must provision the assignments after business approval. Administrators do not bypass the analytics permission or assignment rules merely because they are administrators.

The local-only `seed:hr-analytics:test-access` command provisions isolated acceptance accounts and scopes. `--remove` deletes its scope rows, permission grants and disposable unscoped account. The retained live screenshots were produced before cleanup; no isolated acceptance-fixture analytics assignments remain in `orbit360_dev`.

The local `seed:staff-movement:test-access` provisioner also prepares the retained manual-review logins: `test-hr@gmail.com` receives an explicit assignment for the SBU on its employee record, and `test-hr-manager@gmail.com` receives an explicit group-wide assignment. Both accounts were verified after disposable-fixture cleanup on 18 Dec 2026 and use the locally configured `TEST_PASSWORD`. This is persisted test provisioning, not an implicit runtime grant based on job title.

## Metric contract

| Output | Definition | Date behavior |
| --- | --- | --- |
| Total workforce | Employees currently `ACTIVE`, `ON_LEAVE` or `SUSPENDED`. | Current snapshot. |
| Active employees | Employees currently `ACTIVE` or `ON_LEAVE`. | Current snapshot. |
| Suspended employees | Employees currently `SUSPENDED`. | Current snapshot. |
| On leave today | Distinct eligible employees with approved leave where `start_date <= Lagos today <= end_date`. | Current snapshot. |
| New hires | Employees in the effective current organizational view with `hire_date` in the inclusive date range, excluding `PENDING_APPROVAL` and `CANCELLED`. | Reporting period; current SBU/department attribution. |
| Hiring trend | Monthly new-hire counts in the effective current organizational view, including real zero months. | Reporting period; current SBU/department attribution. |
| Gender, SBU, department | Current workforce grouped by current employee row; missing gender is `Unknown`. | Current snapshot. |
| Tenure | Current workforce bucketed as `Under 1 year`, `1-2 years`, `3-5 years`, `6+ years`. | Calculated as of Lagos today. |
| Leave approvals | Pending direct-report leaves inside analytics scope. | Current actionable queue. |
| Loan review/approval | Matching permission and stage, excluding own requests and same-user review/approval conflicts. | Current actionable queue. |
| Training review/approval | Matching HR permission and stage inside analytics scope. | Current actionable queue. |
| Onboarding | Distinct employees with submitted items inside analytics scope. | Current actionable queue. |
| Staff Movement | Existing assigned/actionable Staff Movement queue, then current SBU/department filter. | Current actionable queue. |

Attrition, exit analytics, historical headcount, assignment-at-hire history and employee employment type remain deferred. Exit sources are not reconciled, pre-existing assignment history is incomplete, and employees have no authoritative employment-type field.

Dates are strict `YYYY-MM-DD`, `from <= to`, and the reporting window cannot exceed 366 days. Defaults are the six-month window ending on the current Africa/Lagos date. Workforce snapshot cards ignore the reporting-period selection; the interface states this explicitly.

## UX and accessibility

The page uses the approved application shell, shared system components and design tokens. It includes:

- a locked current-SBU control for HR Officers and selectable all-SBU/SBU controls for group-wide HR Managers;
- employee-backed department options for the effective SBU;
- a required default reporting period with no clear action, plus Reset Filters restoration;
- four equal summary cards per desktop row, with the fifth card wrapping at the same dimensions;
- operational backlogs immediately after the summary cards, before analytical charts;
- labelled visible data summaries for hiring and tenure charts, gender values and a concise missing-gender completeness note while preserving `Unknown` values;
- decorative chart SVGs removed from sequential keyboard focus, zero-result hiring rendered with the shared empty state, and compact mobile month labels backed by discoverable monthly values;
- an explicit explanation that department filtering requires one selected SBU because each department belongs to one SBU;
- summary and chart cards without explanatory subtext, manager-only workforce-by-SBU, tenure bars and a scoped hiring trend;
- Authorization Center navigation restricted to the HR Manager in its own group; HR Officer review queues remain under HR Resources;
- loading skeletons, empty states, explicit unavailable states, fail-closed access states and error/retry;
- responsive layouts verified at 1440, 1024, 768, 390 and 320 pixels without horizontal overflow;
- textual values and legends alongside charts, keyboard-operable filters and non-colour-only status meaning;
- permission-gated navigation plus server enforcement for direct navigation and direct API calls.

## Related dependency remediation

Only analytics dependencies were changed:

- `/api/v1/departments` now authenticates all routes and limits writes to admins.
- Loan dashboard/list/detail/decision paths used by the dashboard enforce HR organizational scope; `/loans/dashboard` requires list authority.
- Training HR list/review/final-approval paths enforce employee organizational scope.
- Onboarding list, management, detail and employee reads enforce owner or `MANAGE_ONBOARDING` plus organizational scope.

These statements do not claim that unrelated Exit, Recruitment, User Management, Performance, KPI, Appraisal or Disciplinary endpoints were remediated.

## Notification assessment

No notification event was added. Viewing analytics and administering an authorization assignment are not employee business-workflow transitions. Scope rows retain grantor/revoker and timestamp evidence. A future notification for access changes would require a separate recipient, privacy and delivery decision.

## Verification evidence

- Seven focused HR analytics tests cover missing scope, officer SBU locking, manipulated SBU denial, group and scoped hiring with zero months, workforce status semantics, leave overlap, loan maker/checker exclusions and the registered training-request employee alias.
- The current backend regression passes with zero failures: 68 CommonJS checks followed by 233 TypeScript/database tests across 28 suites. TypeScript production compilation also passes.
- Focused frontend lint passes for the dashboard, shared date-range picker and live test. Full frontend lint passes with zero errors and 20 inherited warnings.
- Frontend production build passes; existing large-chunk and stale Browserslist warnings remain.
- Live Microsoft Edge acceptance passed against the real frontend, backend and local MySQL database: unauthenticated/unauthorized/unscoped denial; locked current-SBU officer, mismatched-officer denial and group-wide manager; employee-backed department options; scoped/group hiring reconciliation; four-card wrapping and equal dimensions; no card hints; tenure bars; manager-only SBU distribution; HR Manager-only Authorization navigation; manipulated filters; employment versus account suspension; immediate revocation; operational cards; account switching; five responsive widths; and absence of compensation fields.
- The UX1 live suite additionally verifies the required period, department guidance, backlog ordering, zero-hiring empty state, labelled chart summaries, gender completeness note, absence of chart keyboard-focus targets and 1440/1024/768/390/320 layouts. After exact disposable-fixture cleanup, retained HR Officer and HR Manager accounts both authenticated and rendered their correct role-specific dashboards.
- Screenshots: `orbit360-FE/test-results/hr-analytics/officer-desktop-1440.png`, `officer-mobile-390.png`, `desktop-1440.png` (manager) and `mobile-390.png` (manager).

**Product-owner acceptance:** Amelia manually reviewed and accepted the HR Analytics Dashboard on 18 Dec 2026. Acceptance preserves the verification evidence above and does not imply that Amelia independently repeated every automated or live scenario, or that non-local deployment prerequisites are complete.

## Production prerequisites

- Apply `20261205120000-hr-organizational-scopes.cjs` through the normal deployment migration process after reconciling each environment's migration ledger.
- Confirm the approved HR Analytics job-role grants, then provision explicit SBU or group-wide assignments through the admin API. Do not copy local fixture grants.
- Verify representative production-like accounts for current-SBU officer, current-SBU assignment mismatch, group-wide manager, unscoped, unauthorized and admin-without-analytics cases.
- Validate authoritative companies/departments and keep assignment grants current when HR responsibilities change.
- Amelia's product-owner review of metric wording, hierarchy and screenshots is complete; preserve that acceptance independently of non-local deployment readiness.
- Keep exit, attrition, historical headcount, scoped hiring history, employment type and compensation analytics disabled until their documented data/security prerequisites are approved and implemented.
