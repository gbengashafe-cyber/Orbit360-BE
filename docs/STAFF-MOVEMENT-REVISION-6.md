# Staff Movement Revision 6: final UX refinement and acceptance

**Status:** implemented and verified on `amelia/phase-2`; accepted by the product owner on 4 Dec 2026. No migration, shared-permission change, staging, commit or push was performed during closeout.

**Final acceptance (4 Dec 2026):** the product owner reviewed the restored workflow and user experience and confirmed satisfaction. The restored Revision 6 sequence is final: current supervisor initiates for a direct report, HR Officer authorizes, HR Manager authorizes, receiving supervisor accepts, receiving supervisor confirms resumption, then the system completes reassignment and notifications. This acceptance relies on the development, automated and live evidence below; it does not claim every scenario was independently rerun during final review. Documented production limitations remain open.

**Recovery verification (3 Dec 2026):** the temporary Business Workflow Correction was reversed to this exact Revision 6 baseline. The current supervisor again selects a direct report and destination, HR Officer and HR Manager authorize sequentially, the receiving supervisor accepts, and the receiving supervisor confirms resumption. Revision 6 audit, CTA, navigation and resumption-date UX remained intact. Receiving acceptance and on-time resumption now show no generic optional comment field; mandatory decline, cancellation and late-resumption reasons remain. Focused backend tests passed 17/17, TypeScript and frontend build/tests/lint passed, and isolated-Edge live acceptance completed request `1819` against the actual services/MySQL before exact cleanup. Completion rows were verified for HR Officer, HR Manager, previous supervisor and employee. Manual request `ORB/SM/2026/1511` remains available.

## Implementation checklist

- [x] Restore Staff Movement navigation for explicitly authorized fixture HR users without exposing unrelated HR destinations.
- [x] Return and render actual persisted actor names for decisions and HR audit history, with a truthful fallback when the user no longer exists.
- [x] Replace technical decision rows with human-readable actor, action, Lagos timestamp and authorized comments; group only when multiple cycles exist.
- [x] Remove request revision numbers from the primary UI while retaining revision concurrency in the API and database.
- [x] Use action-specific CTAs and direct confirmation dialogs for straightforward authorization actions.
- [x] Keep payroll, early-resumption and actual-resumption inputs in structured forms.
- [x] Show the expected resumption date, disable future actual dates and explain early/late rules.
- [x] Preserve the existing future-date product-owner movement and prepare a separate immediately actionable manual record.
- [x] Restrict automated cleanup to explicitly owned records and record the permanent rule in both repositories' `AGENTS.md` and `CLAUDE.md`.
- [x] Complete focused live Edge acceptance, automated regression and documentation reconciliation.

## Findings and resolution

| Finding | Result |
| --- | --- |
| R6-01 navigation | Root cause: `/api/auth/me` classifies HR by the exact production department name `GROUP - HUMAN RESOURCES`; fixture users belong to `Fixture HR`, so they had valid movement permission/scope but entered the employee navigation branch. The frontend now treats explicit Staff Movement HR permission as movement-only HR navigation authority. Restricted fixtures see `HR resources > Staff Movement` and the collapsed Employee portal, but no unrelated HR destinations. Standard HR users retain the full interface. Supervisors retain direct navigation and ordinary employees remain denied. |
| R6-02 audit actors | Movement details batch-resolve persisted `actor_user_id` values, including soft-deleted users, and return `actorName`. Audit history is still HR-only; decision notes remain HR-only. Missing users display `Actor unavailable`; identities are never inferred from current job-role assignments. |
| R6-03/04 timeline | Decisions now read `Authorized by HR Officer`, `Authorized by HR Manager`, `Accepted by Receiving Supervisor`, and equivalent human copy, followed by the actual actor, `DD/MM/YYYY · h:mm AM/PM` in Africa/Lagos, and authorized comments. Internal request revisions are hidden. Multiple cycles are grouped; a single cycle is not repeated on each entry. |
| R6-05 CTA copy | HR Officer: `Authorize request`; HR Manager: `Approve request`; receiver: `Accept movement` / `Decline movement`; resumption: `Confirm resumption`; cancellation and other actions use their specific approved labels. Backend command identifiers are unchanged. |
| R6-06/07 interaction | Straightforward actions open their confirmation modal directly. Optional comment or mandatory reason is inside that modal. Cancellation was live-verified not to change status or revision. Cross-SBU payroll readiness and date-based actions remain structured forms. |
| R6-08 resumption CTA | The form and dialog both use `Confirm resumption`; the form states the assignment and payroll consequences. |
| R6-09 date UX | The expected date is visible; the shared date picker receives the current Africa/Lagos date as `maxDate`; explicit validation blocks future submission; late reason appears only for a valid date after the expected date; early dates explain the existing HR authorization prerequisite. Backend restrictions are unchanged. |
| R6-10 manual fixture | Existing `ORB/SM/2026/1483` was preserved unchanged. `ORB/SM/2026/1511` was created separately and left at `AWAITING_RESUMPTION`, expected 02/12/2026, ready for the receiver to confirm immediately. |

## Live acceptance

Tracked `tests/staff-movement.rev6.live.mjs` launched installed Microsoft Edge through Playwright Core with an isolated OS-temporary profile against the real frontend, backend and `orbit360_dev`. It used no personal browser session, response interception or mocked API.

- Navigation passed for fixture HR Officer/Manager, standard HR Officer/Manager, narrow-scope HR Officer, supervisor and ordinary employee on desktop; the movement-only HR drawer passed on mobile.
- HR Officer cancellation did not mutate the request; authorization then advanced it. HR Manager used `Approve request`; receiver acceptance and same-day resumption completed sequentially.
- The completed disposable movement persisted the new department/supervisor and the employee `COMPLETED` notification before exact owned-record cleanup.
- Actor timeline and HR audit history displayed real names, actions, Lagos timestamps and comments without request revision numbers.
- The preserved future-date request displayed the expected date, early-authorization explanation and disabled 10 Dec future date.
- Expected-date resumption was completed live. Valid late-resumption enforcement remains covered by the real-MySQL backend suite because a newly submitted request cannot legitimately have an expected date in the past. Early authorization and future rejection remain covered by backend tests and were represented in the live UI.
- The only browser console failures were the expected 403 responses from the ordinary-employee direct-route denial.

Screenshots: `orbit360-FE/test-results/staff-movement-rev6/01-hr-officer-desktop-navigation.png` through `09-manual-acceptance-ready.png`.

## Automated verification

- Full backend regression: **214/214 passed**, 26 suites (Revision 5 baseline: 213 tests).
- Backend TypeScript: passed.
- Focused Staff Movement backend: **10/10 passed**.
- Relevant frontend tests: **11/11 passed**.
- Frontend production build: passed; existing stale Browserslist and large-chunk advisories remain.
- Frontend focused changed-file ESLint: passed. Backend focused changed-file ESLint remains red on four pre-existing findings in the touched files: three documented Staff Movement cognitive-complexity findings and the existing synthetic test-password finding. No new R6 lint finding was introduced; unrelated cleanup was not performed.
- Swagger YAML: parsed successfully after documenting actor identity visibility.
- `git diff --check`: passed in both repositories (line-ending warnings only on frontend).

## Manual acceptance record

All accounts use local `TEST_PASSWORD` (`password`).

| Purpose | Account | Employee | Next action |
| --- | --- | --- | --- |
| Initiator/history | `sm.fixture.initiator@example.invalid` | Initiating Supervisor | View outgoing request |
| HR history | `sm.fixture.hr.officer@example.invalid` | HR Officer Both SBUs | Review timeline/audit |
| Receiving supervisor | `sm.fixture.receiver.same@example.invalid` | New Supervisor Same SBU | Open `ORB/SM/2026/1511` and select **Confirm resumption** |
| Employee completion | `sm.r6.manual.subject@example.invalid` | Manual Resumption Subject | Sign in after completion to verify the final notification and updated profile |

`ORB/SM/2026/1511`: expected resumption `02/12/2026`, status `AWAITING_RESUMPTION`, revision 8. The separate earlier request `ORB/SM/2026/1483` remains at `AWAITING_RESUMPTION` with expected resumption `10/12/2026`.

## Data integrity and remaining limitations

The Notification workflow live cleanup now deletes exact owned entity type/id rows; broad dedupe-pattern deletion was removed. One external execution-host reset occurred after the disposable live movement completed; the follow-up removed that record and account using exact owned request, employee and user IDs. Database verification found no modification to the preserved manual records.

No new product rule was introduced. Actor roles come from persisted decision stages, not current employee roles. Existing production considerations remain: SBU legal/statutory clarification, payroll regeneration limits, code complexity/lint debt, best-effort notification delivery without a durable outbox, unresolved employee completion-preference policy, and unrelated security findings. Development is verified; production readiness and final product-owner acceptance remain separate.
