# Staff Movement Revision 5: Notification Center completion

**Status:** implemented and live-verified on 1 Dec 2026 on `amelia/phase-2`. This is the preserved Revision 5 evidence record; Revision 6 was subsequently completed and received product-owner acceptance on 4 Dec 2026. The developer owns all staging, commits and pushes.

## Implemented

- Added strict `STAFF_MOVEMENT` events for submission/resubmission, both HR authorization stages, receiver acceptance/decline, return, resumption-date authorization, cancellation, completion, payroll-eligibility reassignment and pending supervisor-approval reassignment.
- Resolves recipients from the approved event audience matrix and current explicit HR scopes. Later-stage reviewers are not notified early. The employee receives only the final safe completion notice.
- Schedules delivery after the movement transaction commits, with `event:recordId:revision` occurrence keys. Notification failures remain best-effort and do not reverse a committed movement.
- Added post-commit `EMPLOYEE_SBU_REASSIGNED` delivery for authorized Employee Management SBU changes to scoped HR Officers and HR Managers.
- Completed server-backed Notification Center search, mark-unread support and safe destinations. Staff Movement reviewers open the revised request; an employee completion notice opens the employee dashboard.
- Rechecked notification deep links: leave and training details enforce current ownership/current-supervisor or approved workflow permissions. Historical notices do not preserve authority after a supervisor change.
- Corrected the Training Request form field contract exposed by live acceptance.

No migration, broad permission grant, new external delivery service or workflow redesign was introduced.

## Staff Movement delivery matrix

| Event/stage | Recipients | Exclusions and timing |
| --- | --- | --- |
| Submitted / resubmitted | Eligible HR Officers covering every relevant SBU | HR Managers, receiver and employee excluded; resubmission uses a new revision occurrence. |
| HR Officer authorized | Eligible in-scope HR Managers | Only after the HR Officer transition commits. |
| HR Manager authorized | Designated receiving supervisor | Unrelated supervisors excluded. |
| Accepted / declined / returned | Approved initiator and in-scope participants from the event matrix | Employee excluded; internal reasons remain private. |
| Resumption date authorized | Receiving supervisor and approved participants | No scheduled reminder or invented escalation. |
| Cancelled | Initiator, in-scope HR and a handed-off receiver where applicable | Employee excluded. |
| Completed | In-scope HR, approved workflow participants and affected employee | After assignment/history/resumption commit; employee copy contains assignment/date only. |
| Payroll eligibility reassigned | In-scope HR Officers and HR Managers | Cross-SBU completion only; no historical payroll rewrite. |
| Supervisor approvals reassigned | New current supervisor | Pending leave/training only; old supervisor loses route authority. |

## Notification coverage audit

| Module | Implemented coverage and verification | Destination |
| --- | --- | --- |
| Leave | Owner submission/outcomes, current-supervisor review, final outcome and approved reliever. Live submission/current-supervisor delivery passed; transition integrations passed automated tests. | Employee leave or authorized approval page. |
| Loans | Owner submission/outcomes, sequential review then authorization. Live submit, no-premature-authorizer, reviewer recommendation and final rejection passed. | Employee loan or authorized cooperative queue. |
| Training | Owner submission/outcomes, supervisor, HR review and final queues; TEAM remains submitter-only. Live submission/current-supervisor delivery and direct-toast suppression passed. | Employee training or authorized review queue. |
| Exit | Owner events plus review/authorization queues. Live submit, no-premature-authorizer and reviewer rejection passed. | Employee exit or authorized exit review. |
| Complaints | Owner outcomes and bounded confidential review/authorization events with identity-safe payloads. Live reviewer polling and rejection passed. | Employee complaint or authorized complaint queue. |
| Employee Management | Maker/checker events plus scoped SBU reassignment notice. | Authorization Center when permitted. |
| Recruitment, Payroll, Documents, Onboarding | Existing approved authorization and maker/owner outcomes preserved and covered by integration tests. | Existing permission-gated routes. |
| Payslips | No approved payslip-availability event exists. | Proposed enhancement only. |

## Live acceptance

Both tracked scripts use Playwright Core with installed Microsoft Edge, isolated OS-temporary profiles, the real frontend on 5173, backend on 3000 and local `orbit360_dev`. They use no personal browser session, request interception or mocked API response.

| Scenario | Result | Evidence |
| --- | --- | --- |
| A — Notification Center fundamentals | PASS | Bell/dropdown, feed, search/category/read filters, read/unread, mark-all, persistence, preferences, account isolation and mobile. |
| B — Existing workflows | PASS | Real UI submissions for Leave, Loan, Training, Exit and Complaint; correct next recipient, no premature later-stage event, and representative outcomes. Other variants have real-MySQL integration coverage. |
| C — Same-SBU movement | PASS | Full UI chain, stage notices, employee privacy and persisted assignment. |
| D — Cross-SBU movement | PASS | Scoped HR, receiver, completion/payroll notices and persistence. |
| E — Return/decline/resubmit | PASS | Initiator notice, correction, new cycle and dedupe. |
| F — Pending approval reassignment | PASS | New supervisor notice/access; old supervisor leave/training actions returned 403. |
| G — Security/negative cases | PASS | Ownership/scope isolation, employee denial, failed-completion suppression, rollback/best-effort and duplicate checks. |
| H — Toast/polling | PASS | One reviewer poll toast, no replay after acknowledgement, matching training realtime toast suppressed, account state cleared. |

Screenshots:

- `orbit360-FE/test-results/staff-movement-rev5`
- `orbit360-FE/test-results/notification-rev5`

Screenshot directories and browser profiles are ignored/temporary; the reusable scripts and Playwright Core dependency remain tracked.

## Verification

- Focused backend real-MySQL notification and Staff Movement suite: 116/116 passed.
- Backend TypeScript: passed.
- Frontend production build: passed (existing bundle-size advisory only).
- Relevant frontend tests: 7/7 passed.
- Focused changed-file ESLint: passed.
- Full frontend ESLint: unchanged baseline, 123 errors and 22 warnings; no unrelated cleanup performed.
- Both repositories: `git diff --check` passed.
- Full backend regression: 213/213 tests passed across 26 suites.

## Remaining limitations

- Revision 6 is complete and product-owner acceptance is recorded. Its final workflow and limitations are documented separately; this Revision 5 evidence remains unchanged.
- Delivery is best-effort after commit, not a durable outbox/retry queue. Background push, SMS, scheduled reminders and new external channels remain out of scope.
- Employee completion is the approved mandatory final notice. Ordinary employees do not receive the internal Staff Movement preference because they cannot access that category; making the final notice optional needs product approval.
- No approved payslip-availability event was invented.
- During live-script development, one interrupted-run cleanup initially used an overly broad dedupe pattern and could remove matching rows from local-development `notifications`. It is now restricted to exact synthetic entity/event types and Staff Movement fixtures were regenerated. Any non-fixture local notification history matched by that early cleanup cannot be reconstructed automatically; no production or personal-browser data was involved.
