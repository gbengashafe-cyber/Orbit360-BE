# Employee dashboard implementation specification

Status reviewed 5 Dec 2026: **development-complete and product-owner accepted.** Amelia completed her visual and product-owner review and accepted the existing Employee Dashboard implementation. Her acceptance relies on the technical verification evidence recorded below and does not claim that she independently repeated every automated or live acceptance scenario. The existing `/api/v1/dashboard` contains organization-wide analytics and is not used as a personal summary.

## Sections and data

- Welcome: Lagos time greeting and current date; employee identity from the authenticated profile.
- Employment: name, initials, staff ID, designation, department/business unit and status where available.
- Summary: current-year persisted annual leave balance; pending requests across leave, loan, training, exit and complaints; active loan count; latest approved payroll period. A missing balance is unavailable rather than zero; a missing latest payslip is shown as an em dash.
- Quick actions: existing employee pages for leave, loans, training, payslips, documents and complaints.
- Recent requests: up to five owner-scoped records across those five request types, ordered by creation date. Complaint copy is generic; never return complaint contents or identity beyond the authenticated owner.
- Recent notifications: existing authenticated notification feed, up to five, with existing destination permission checks and no extra polling.

## Backend and authorisation

Add an authenticated employee summary endpoint under the existing dashboard router. Derive employee identity from the authenticated account's linked employee record, never from query input; users without one receive a graceful empty profile response. Queries are scoped by employee ID, counts use database aggregation, and each request source retrieves only its five newest records. No schema change, new notification event or workflow change is required.

Pending states reflect existing workflows: leave `pending`; loan `PENDING_REVIEW`/`PENDING_APPROVAL`; training `PENDING_SUPERVISOR_APPROVAL`/`PENDING_HR_REVIEW`/`PENDING_HR_APPROVAL`; exit `submitted`/`under_review`/`clearance_pending` excluding terminal decisions; complaint `PENDING_REVIEW`/`PENDING_APPROVAL`. Only `ACTIVE` loans count as active. Latest payslip uses existing approved payroll records. Dates are presented in Africa/Lagos; raw timestamps remain UTC.

## UI behaviour and acceptance

Use existing page shell, tokens, `StatCard`, `StatusBadge`, date helpers, responsive grid and existing routes. Summary and notifications load independently with explicit loading, error and empty states; no profile is handled gracefully. Do not provide a dead View All link. Verify authentication, cross-employee isolation, missing/empty records, counts, ordering, notification ownership, destinations, responsiveness and design system compliance through focused tests and build. UI acceptance remains separate from automated checks.

Verification: focused tests cover unauthenticated HTTP access, ignoring a supplied employee ID, exact employee lookup, owner-scoped source queries, missing profile, missing balance and payslip, zero counts, request ordering and generic complaint copy. The existing notification API supplies its own recipient scoping. A local database query returned a complete summary.

An initial historical full backend run reported a dashboard test-file process failure despite passing assertions; later full runs passed. Final acceptance verification passed 221/221 backend tests, backend TypeScript, frontend production build and targeted dashboard/live-script lint.

## Final acceptance evidence — 4–5 Dec 2026

The reusable `orbit360-FE/tests/employee-dashboard.live.mjs` procedure launched installed Microsoft Edge with an isolated OS-temporary profile and used the real frontend, backend and local `orbit360_dev` database without response mocking. It created one uniquely owned disposable employee and leave request, exercised the status change, and removed that employee, request, notification, sessions and temporary profile in `finally`. Existing product-owner fixtures were preserved.

Passed live scenarios:

- unauthenticated access returned 401 and an attempted `employeeId` override still returned the authenticated employee;
- an ordinary employee with no activity received zero counts and the approved request/notification empty states;
- a pending leave appeared in the count and recent requests, then an authenticated supervisor rejection changed the count and status after reload and produced the employee notification;
- ordinary employee, persisted supervisor, HR Officer and HR Manager accounts each received only their own employee profile and personal statistics;
- sequential account changes did not retain the prior employee, and the dashboard now waits for the authenticated user identity before fetching to avoid the earlier account-context reload flicker;
- all six quick actions reached their existing modules, and the recent-notification action reached the existing Notification Centre;
- 1440, 1024, 768, 390 and 320 pixel viewports had no horizontal page overflow, clipped actions or broken stacking; long employee names were included in the disposable mobile fixture;
- keyboard traversal reached named controls with visible focus treatment;
- summary and notification loading states rendered; separately identified browser fault-injection checks aborted each request once, showed the inline error and Retry control, then continued to the live endpoint successfully on retry;
- no unexpected 5xx response or console error occurred. Expected 401 console entries came only from the deliberate unauthenticated probe.

Confirmed fixes:

- employment summary now presents SBU and persisted reporting manager separately from department and designation, with unavailable values rendered as an em dash;
- summary and notification panels have keyboard-accessible Retry controls and labelled loading skeletons;
- unread notifications retain explicit text and now also use the existing neutral surface/font emphasis;
- dashboard data resets and refetches when the authenticated account changes, without briefly rendering a stale account response.
- employee navigation now requires both a current direct-report relationship and `SUPERVISE_EMPLOYEES` authority before showing supervisor-only Authorisation Centre and Staff Movement links; HR and administrator authorisation access is preserved;
- recent-request rows use fixed responsive title, date and status columns so dates and badges align consistently instead of shifting with label length.
- missing latest-payslip data uses an em dash instead of the word `Unavailable`; stat values retain the shared 24px/600 typography;
- the employment summary places the initials avatar beside the employee name, and the sidebar footer reuses the same employee initials avatar beside the logout control.

Evidence screenshots:

- `orbit360-FE/test-results/employee-dashboard/desktop-1440.png`
- `orbit360-FE/test-results/employee-dashboard/mobile-390.png`

Stable local accounts retained for Amelia's manual review (use the configured local `TEST_PASSWORD`):

- `sm.fixture.employee@example.invalid` — ordinary employee;
- `sm.fixture.initiator@example.invalid` — employee supervisor;
- `sm.fixture.hr.officer@example.invalid` — HR Officer employee portal;
- `sm.fixture.hr.manager@example.invalid` — HR Manager employee portal.

## Product-owner acceptance — 5 Dec 2026

Amelia completed her visual and product-owner review and accepted the existing Employee Dashboard implementation. This acceptance closes the approved Employee Dashboard development scope and preserves the technical verification evidence above as the authoritative record. It does not assert that Amelia independently repeated all automated or live acceptance scenarios.

Limitations: the fault-injection error checks are deliberately separate from live integration evidence; their Retry actions returned to the real API. A missing leave balance continues to show `Unavailable`, while a missing latest payslip shows an em dash. No new notification event, permission policy, migration or navigation behaviour was introduced.
