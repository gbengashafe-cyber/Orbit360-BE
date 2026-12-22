# Leave Management security remediation

**Completed:** 4 Dec 2026
**Scope:** authenticated Leave Management access, record ownership and existing supervisor authorization.

## Findings and remediation

`DELETE /api/v1/leaves/:id` previously loaded a leave by primary key and deleted every non-approved record without checking the caller. An employee, supervisor or HR user who knew another record ID could therefore delete it.

The endpoint remains behind the existing token/fingerprint middleware and now also rejects missing controller user context. Cancellation is limited to the authenticated user's employee record. Supervisor and HR permissions do not imply cancellation authority. The existing status rule is unchanged: an owner may delete a non-approved request, while an approved request remains protected. The delete itself rechecks owner and non-approved status atomically so a concurrent approval cannot be deleted.

The related Leave mutations were reviewed. As of 22 Dec 2026, creation derives the employee exclusively from the authenticated user's verified `employeeRecord.id`/`users.employee_id` relationship; there is no email fallback. Approval/rejection requires the employee's current reporting supervisor and a pending request. No other mutation with the same missing owner/authority check was found.

The review also confirmed the same record-authorization pattern in Leave reads. The list endpoint exposed all employees' leave rows, and employee history, balance and day-calculation endpoints accepted an arbitrary employee ID. They now reuse the existing Leave visibility rule: the authenticated employee may read their own information and a current supervisor may read a direct report's information. HR roles receive no implicit access. Leave types remain available to every authenticated user.

No migration, permission, shared-role or application-policy change was introduced.

## Verification evidence

- Backend focused tests: `node -r ts-node/register/transpile-only --test --test-force-exit --test-concurrency=1 src/features/leave/__tests__/leave.notifications.test.ts` — 12/12 passed.
- Backend type check: `npx tsc --noEmit` — passed.
- Focused backend lint: `npx eslint src/features/leave/leave.controller.ts src/features/leave/__tests__/leave.notifications.test.ts` — passed; only the existing package-module warning was emitted.
- Live test: set `BROWSER_BIN` to the installed Microsoft Edge executable, then run `node tests/leave-security.live.mjs` from the frontend — passed against the actual frontend, backend and local `orbit360_dev` MySQL database.
- Live HTTP results: unauthenticated `401`; cross-employee `403`; supervisor cancellation `403`; HR Officer cancellation `403`; approved owner request `400`; eligible owner cancellation through rendered UI `200`; legitimate direct-report supervisor rejection `200`.
- MySQL checks confirmed every denied record remained unchanged, the authorized deletion persisted after browser reload, and another employee's leave did not appear in the owner's rendered list.
- Desktop and 390 px mobile screenshots are in ignored `Orbit360-FE/test-results/leave-security/`. The mobile table remains horizontally scrollable for its action column; no unrelated responsive redesign was included.

The live script uses active synthetic accounts `sm.fixture.employee@example.invalid`, `sm.fixture.subject.same@example.invalid`, `sm.fixture.initiator@example.invalid` and `sm.fixture.hr.officer@example.invalid`. It creates uniquely tagged leave rows, tracks their primary keys, deletes only those exact remaining rows and newly created exact-entity notifications, closes Edge and removes its isolated temporary profile in `finally`.

Expected browser console errors corresponded to the deliberate `400`, `401` and `403` negative requests. No `5xx` response occurred.

## HR workflow regression verification

Targeted live verification on 4 Dec 2026 found that the secured list endpoint correctly returned an HR employee's own records plus their direct reports, but the frontend Leave Approvals table initially rendered the signed-in HR employee's own pending leave with Approve and Reject controls. The backend would deny self-approval, but the table presentation was invalid.

`Orbit360-FE/src/pages/LeaveApprovals.jsx` now derives the signed-in employee through the existing employee API and retains only records whose persisted supervisor is that employee. It excludes the reviewer's own requests and does not grant HR-wide access.

The focused isolated Edge rerun against the actual frontend, backend and `orbit360_dev` confirmed:

- the HR Officer's approvals table was empty because the account had no direct reports; their own leave remained available only through employee self-service;
- the HR Manager, acting as the HR Officer's persisted supervisor, saw the direct report's pending rows, opened details and completed both approval and rejection through rendered controls;
- the authorized HR Manager received `200` for the direct report's detail, history and balance endpoints;
- the HR Officer retained `200` access to their own detail, history and balance but received `404` for the manager's unrelated record, history and balance;
- after the decisions, the employee retained access to their own approved/rejected history and received `404` for the manager's record;
- MySQL stored the approved and rejected outcomes, and the harness then removed its exact leave/notification fixtures and restored the employee's prior status.

Focused frontend lint and the production build passed. The build retained the existing stale Browserslist-data and large-chunk warnings. Screenshots are under ignored `Orbit360-FE/test-results/leave-hr-authorization/`.

## UX2 navigation and personal-workspace correction

On 18 Dec 2026, personal Leave Management was corrected to show only the signed-in employee's page header and request action, leave balance summary and personal leave history. The permission-dependent **My Leave**, **Employee Leave** and embedded approval tabs were removed. HR Officer and HR Manager employee review remains under **HR resources → Leave Approvals**; supervisor direct-report decisions remain available through the existing secured route and notifications.

This is a navigation and presentation correction only. The ownership, direct-report authorization and record-level rules above remain authoritative. No backend route, permission, migration or database data changed. The focused installed-Edge/MySQL rerun preserves the existing authorized cancellation and supervisor-decision evidence and adds role/navigation, responsive and loading/empty-state coverage.

## Employee/Onboarding stabilization follow-up

On 22 Dec 2026, supervisors with persisted direct reports gained **Team management → Leave Approvals**, so pending decisions are discoverable without relying only on a notification link. The review page now renders the already server-authorized leave collection and its embedded limited employee summary instead of calling the HR-only employee directory. It shows decision actions only when the signed-in employee is the requester's persisted supervisor; backend record authorization remains decisive. Installed Edge/MySQL verification approved an exact direct-report fixture through the rendered 390px view and removed the leave and notifications afterward. This introduced no permission, migration or organizational-scope mechanism.

## Remaining security ownership

Performance Management route authentication and record-level authorization remain urgent and are owned by Gbenga. This assignment did not modify Performance, KPI, Appraisal or Disciplinary Action code. Deployment environments still require their ordinary configuration and regression validation before release.
