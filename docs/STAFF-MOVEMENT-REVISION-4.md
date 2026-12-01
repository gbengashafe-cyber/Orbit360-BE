# Staff Movement Revision 4: frontend implementation and backend integration

**Implementation date:** 30 Nov–1 Dec 2026. **Branch:** `amelia/phase-2` in both repositories.

**Status:** Implemented, live-verified on local `orbit360_dev`, and approved by the product owner on 1 Dec 2026. Revision 4 is complete. Staff Movement as a whole is **not complete**: Revision 5 notification dispatch and Revision 6 release acceptance remain. This record relies on D1–D26 in [STAFF-MOVEMENT-REVISION-PLAN.md](STAFF-MOVEMENT-REVISION-PLAN.md), the backend contract in [STAFF-MOVEMENT-CODEX-HANDOVER.md](STAFF-MOVEMENT-CODEX-HANDOVER.md), and [Revision 3](STAFF-MOVEMENT-REVISION-3.md).

## Implementation checklist

- [x] Replace the retired employee-initiated/configurable frontend with supervisor Outgoing, Incoming, Drafts and History views.
- [x] Implement the four-step direct-report movement wizard with dependent SBU, department and receiving-supervisor options.
- [x] Implement capability-driven request details and every action exposed by `permittedActions`.
- [x] Implement HR Awaiting my authorization, In progress, Completed and Closed views.
- [x] Implement cross-SBU payroll-readiness, resumption-date authorization and actual-resumption confirmation.
- [x] Retain only D20 HR-scope configuration and hide the frozen legacy workflow editor.
- [x] Integrate an inline Staff Movement queue into Authorization Center.
- [x] Enable role-appropriate navigation and keep ordinary employees out of the module.
- [x] Update focused frontend contract, mocked-browser and live-browser tests.
- [x] Run build, focused lint/tests and live browser journeys.
- [x] Capture and visually inspect desktop and mobile evidence.

## Technical decisions and API integration

- The frontend treats backend `capabilities`, organizational scope, request visibility and `permittedActions` as authoritative.
- Dates use the shared Africa/Lagos formatter; API payloads remain ISO dates and `YYYY-MM` payroll periods.
- Revision conflicts preserve entered form data and prompt the user to reload current request state.
- `playwright-core` is a frontend development dependency. Both browser tests launch the already-installed Edge/Chromium executable through `BROWSER_BIN` with an isolated temporary profile. No personal Chrome profile is opened.
- The live test uses the real frontend on port 5173, backend on port 3000 and local MySQL `orbit360_dev`. It does not mock or intercept application requests. Direct SQL is limited to verification and synthetic preconditions for conflict/guard scenarios.
- The shared mobile sidebar now supplies a visually hidden dialog title, removing the Radix accessibility console error discovered during mobile acceptance.

## Browser automation investigation

The original Windows browser-access host was unavailable. The project initially had no Playwright, Puppeteer, Selenium/WebDriver package or browser-driver executable. The existing hand-written CDP pipe could launch isolated Chrome/Edge but became unreliable: browser-level commands responded while page-session `Runtime.enable`, `Network.enable` and later `Page.navigate` timed out. The in-app browser also reported `The browser access host is unavailable`.

`playwright-core` 1.65.1 was therefore added without downloading a bundled browser. It successfully launches the installed Microsoft Edge executable headlessly with a temporary user-data directory. The real live run and mocked browser test now use that supported transport.

## Verification record

Verified 1 Dec 2026:

- **Live A–G:** PASS in one isolated Playwright run, using synthetic accounts and real application/API/database traffic. Requests 1367–1372 covered same-SBU completion, cross-SBU completion, decline/correct/resubmit, early-resumption authorization, late-reason validation, D18 report blocking, cancellation, pending-amendment blocking, active-slot exclusion, stale revision handling, payroll conflict, unauthorized access and responsive/regression routes.
- **Permissions and transitions:** HR Manager could not bypass HR Officer; HR Officer could not perform the manager stage; unrelated supervisors and ordinary employees were denied; the narrow HR account was denied outside its scope; duplicate acceptance produced one POST; stale and conflict responses preserved safe state.
- **Persistence:** completed employees had the expected SBU, department and supervisor; each completion wrote one assignment-history row and persisted resumption evidence; cross-SBU completion did not rewrite historical payroll.
- **Notification delivery:** verified as **not implemented** in Revision 4. The live run found zero `STAFF_MOVEMENT` notification rows for the fixture recipients. Notification Center routes still rendered. Revision 5 remains required before end-to-end delivery can pass.
- **Screenshots:** visually inspected [same-SBU desktop](../../orbit360-FE/test-results/staff-movement-rev4/scenario-a-completed-desktop.png), [cross-SBU desktop](../../orbit360-FE/test-results/staff-movement-rev4/scenario-b-cross-sbu-completed.png), [mobile Staff Movement](../../orbit360-FE/test-results/staff-movement-rev4/scenario-g-mobile-staff-movement.png), [mobile navigation](../../orbit360-FE/test-results/staff-movement-rev4/scenario-g-mobile-navigation.png) and [Authorization Center](../../orbit360-FE/test-results/staff-movement-rev4/scenario-g-authorization-center.png).
- **Production build:** PASS. Vite reported only the existing large-chunk advisory and stale Browserslist-data notice.
- **Focused unit tests:** PASS, 6/6 (`contract.test.js` and notification destination tests).
- **Mocked browser:** PASS for supervisor, HR, receiver, ordinary-employee and 1280/390 responsive checks through Playwright Core.
- **Focused lint:** PASS with 0 errors; the pre-existing `react-refresh/only-export-components` warning remains in `sidebar.jsx`.
- **Full frontend lint:** RUN and FAILS on the repository baseline: 123 errors and 22 warnings in unrelated legacy files, including a JSX parse error in `RequestTraining_UPDATED.jsx`. No Revision 4 changed file has a lint error.
- **Synthetic data cleanup:** PASS. `npm run seed:staff-movement:fixtures -- --remove` removed the fixture companies, accounts, requests and related rows after acceptance.

## Remaining work

- Revision 5 must dispatch the approved Staff Movement events, including completion/resumption notifications, and verify each recipient's Notification Center entry.
- Revision 6 must complete product-owner acceptance with representative organization data and record release approval separately.
- Other environments still require the approved role permissions and explicit D20 HR scopes.
- Production cross-SBU transfers still depend on confirmed legal-employer and statutory-reporting rules (D23).
