# Staff Movement: Codex handover (after Revision 6)

**Updated:** 4 Dec 2026. **Branch:** `amelia/phase-2` in both repositories.

**Status:** Revisions 2–6 are implemented and development-verified against the actual local frontend, backend and MySQL. The restored Revision 6 workflow and user experience received final product-owner acceptance on 4 Dec 2026. Existing verification evidence remains authoritative; final acceptance did not rerun every scenario. Production-readiness considerations remain separate. The developer handles all staging, commits and pushes. See [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

**3 Dec recovery:** the same-day destination-supervisor correction is superseded and removed. The authoritative workflow is current-supervisor initiation → HR Officer → HR Manager → receiving-supervisor acceptance → receiving-supervisor resumption confirmation. Focused automated and isolated-Edge live verification passed; `ORB/SM/2026/1511` remains the manual acceptance movement. Do not recreate the superseded path or exact staff-ID intake.

Do not recreate approved implementation plans or repeat browser-tool discovery. Reuse the tracked Playwright Core scripts and installed-Edge isolated-profile workflow below.

**Read first:**
- [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) (§12 has decisions D1–D26)
- [Revision 2](STAFF-MOVEMENT-REVISION-2.md)
- [Revision 3](STAFF-MOVEMENT-REVISION-3.md)
- [Revision 4](STAFF-MOVEMENT-REVISION-4.md)
- [Revision 5](STAFF-MOVEMENT-REVISION-5.md)
- [Revision 6](STAFF-MOVEMENT-REVISION-6.md)
- [specification](STAFF-MOVEMENT-SPEC.md)
- [NOTIFICATIONS.md](NOTIFICATIONS.md)
- frontend `DESIGN.md`, `AGENTS.md` and `CLAUDE.md`

## 1. Approved decisions (D1–D26)

| ID | Decision |
|---|---|
| D1 | Only the employee's current supervisor (`employees.supervisor_id`) initiates. HR cannot initiate on their behalf. |
| D2 | A receiving supervisor decline returns the request to the initiator, with a mandatory reason. |
| D3 | A resubmission restarts at HR Officer authorisation, in a new approval cycle. |
| D4 | The initiator can cancel before any HR Officer authorisation. After that, only the HR Manager can cancel, before completion. |
| D5 | The expected date, actual date and confirmation timestamp are stored separately. |
| D6 | Early resumption needs HR authorisation of the revised date. Late resumption needs a reason. |
| D7 | Failure to resume: the HR Manager cancels with a reason. |
| D8 | A completed movement is reversed only through a new request that goes through the full approval chain. |
| D9 | The employee gets only the completion notification and their updated profile. They have no module access. |
| D10 | Same-SBU and cross-SBU movements are both supported. |
| D11 | Completion updates the department, the supervisor, the SBU (when cross-SBU) and the user-account department. |
| D12 | The initiator and in-scope HR are notified on acceptance. |
| D13 | Legacy configurable workflows are frozen and hidden. |
| D14 | Legacy employee-created drafts are read-only. Scoped HR can withdraw them with a reason. |
| D15 | One active request per employee, enforced by the database. |
| D16 | Movement letters are deferred. |
| D17 | Pending supervisor-level approvals move to the new supervisor, and the new supervisor is notified. |
| D18 | Completion is blocked while the subject has active direct reports. |
| D19 | Employee amendments and movements block each other in both directions. |
| D20 | HR access needs explicit, permission-based organisational scope (`sm_hr_scopes`). |
| D21 | A receiving supervisor needs authoritative supervisory eligibility: the job role holds `SUPERVISE_EMPLOYEES`, or the person has at least one active direct report. A login alone is not enough. |
| D22 | Cross-SBU completion happens only at a payroll-safe period. There is no proration or split payroll. |
| D23 | SBUs are sister companies. A transfer is internal, not a termination and rehire. Identical statutory arrangements are not assumed. |
| D24 | For cross-SBU moves, the HR Manager confirms destination payroll readiness during authorisation. It is audited and revalidated at completion. |
| D25 | Each SBU's payroll is independent, and historical rows keep their SBU. |
| D26 | Payroll eligibility follows the authoritative `employees.company_id` automatically. This applies to Employee Management changes too. |

## 2. Implemented backend functionality

**Revision 2:**
- Supervisor-only drafts and submission.
- Same-SBU and cross-SBU destination validation.
- HR Officer, then HR Manager authorisation, with explicit scope and separation of duties.
- Return, resubmit and cancel.
- Legacy freeze, plus read-only legacy drafts with audited HR withdrawal.
- The amendment conflict guard.

**Revision 3:**
- Receiving supervisor eligibility (D21).
- Accept and decline.
- Awaiting Resumption.
- Early-date authorisation and late reasons.
- Transactional completion:
  - updates the employee, the user account and the assignment history;
  - records resumption evidence;
  - releases the active slot.
- The cross-SBU payroll guard and readiness confirmation.
- Payroll generation independence (D25).
- The Employee Management payroll guard and assignment history.
- The D18 and D19 checks at completion.
- Event and recipient contracts for Revision 5.
- The fixture script.

## 3. API contracts (`/api/v1/staff-movement`)

All endpoints require a bearer token plus the fingerprint cookie from `POST /api/auth/login`. Responses use `ApiResponse` (`{ success, message, data }`).

| Method and path | Who | Purpose |
|---|---|---|
| `GET /requests/options` | Anyone with a Staff Movement capability | `capabilities {initiate, hrOfficer, hrManager, configure}`, `hrScope`, `team` (the supervisor's active direct reports with SBU, department and a `hasActiveMovement` flag), `companies` |
| `GET /requests/options/departments?companyId=` | Supervisors | Departments of the destination SBU |
| `GET /requests/options/receiving-supervisors?departmentId=&employeeId=` | Supervisors (`employeeId` must be their direct report) | Eligible receivers under D21: `{id, name, staffId}` |
| `GET /requests?view=&status=&search=&page=&rows=` | Capable users | Views: `outgoing` (alias `initiated`), `drafts`, `incoming` (handed off to me, awaiting acceptance or resumption), `assigned` (my HR authorisation queue), `history` (terminal), `accessible` |
| `POST /requests` | Current supervisor | Body `{employeeId, savedStep?, form}`. Creates a DRAFT and reserves the active slot |
| `GET /requests/:id` | Readers | Summary plus `form` (initiator and HR), `decisions` (notes and evidence for HR only), `returnReason` (initiator), `snapshots`, `history` (HR), `resumption`, `payrollReadiness` (HR), `permittedActions` |
| `PATCH /requests/:id` | Initiator | Body `{revision, form?, savedStep?}`. Same as the `EDIT` action |
| `POST /requests/:id/actions` | Per action (below) | Body `{revision, action, comments?, form?, savedStep?, payrollReadiness?, revisedResumptionDate?, actualResumptionDate?}` |

**Form (`SupervisorMovementForm`):** `destinationCompanyId`, `destinationDepartmentId`, `receivingSupervisorId` (an employee id), `expectedResumptionDate` (YYYY-MM-DD), `reason`, `additionalInformation`. Fields are optional in a draft and all required on submit (except `additionalInformation`).

**Statuses and actions** (`permittedActions` in every response tells the UI exactly what to show):

| Status (label) | Action, actor and rule |
|---|---|
| `DRAFT` (Draft) | `EDIT`, `SUBMIT`, `WITHDRAW` by the initiator while still the supervisor. A former supervisor sees the draft as `stale` and can only `WITHDRAW` it |
| `PENDING_HR_OFFICER_AUTHORIZATION` (Awaiting HR Officer authorisation) | `AUTHORIZE`, `RETURN` (reason required) by an in-scope HR Officer. `CANCEL` by the initiator if no HR Officer authorisation exists yet |
| `PENDING_HR_MANAGER_AUTHORIZATION` (Awaiting HR Manager authorisation) | `AUTHORIZE` (cross-SBU also requires `payrollReadiness {confirmed: true, payrollPeriod: 'YYYY-MM'}`), `RETURN` and `CANCEL` by an in-scope HR Manager |
| `PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE` (Awaiting receiving supervisor acceptance) | `ACCEPT`, `DECLINE` (reason required) by the designated receiver. `CANCEL` by the HR Manager |
| `AWAITING_RESUMPTION` (Awaiting resumption) | `CONFIRM_RESUMPTION {actualResumptionDate, comments if late}` by the receiver. `AUTHORIZE_RESUMPTION_DATE {revisedResumptionDate, comments}` by in-scope HR. `CANCEL` by the HR Manager (D7) |
| `RETURNED` (Returned for correction) | `EDIT`, `RESUBMIT` by the initiator. `CANCEL` per D4 |
| `COMPLETED`, `CANCELLED`, `WITHDRAWN` | Terminal and read-only |

**Error contract** (`message` is user-facing; show it under the form or in an error toast):

| Status | Meaning |
|---|---|
| 400 | Missing or invalid input. Examples: "A reason is required to return the request", "Enter the reason for the late resumption", "The selected employee is not authorized to supervise staff…", "Confirm destination payroll readiness…" |
| 403 | The caller can read the request but this action isn't available to them now, or they have no Staff Movement capability, or they no longer supervise the employee |
| 404 | The request isn't visible to the caller. Use 404 for every unreadable id |
| 409 | One of these blocking states, each with an actionable `message`: stale `revision` (reload and retry); an active movement already exists; a pending employee amendment; a legacy record is read-only; the source assignment changed after approval; direct reports must be reassigned; early resumption needs HR authorisation; payroll readiness is missing; or a payroll guard message ("Payroll for YYYY-MM already includes…", "The destination SBU has already generated payroll for…", "The originating SBU has not yet generated payroll for…") |

**Configuration:**
- `/api/v1/staff-movement/configuration/hrScopes` (list, `POST`, `POST /:id/revoke`) manages D20 grants. It needs `MANAGE_STAFF_MOVEMENT_CONFIGURATION`.
- Group-wide grants, or grants for another SBU, need a platform admin.
- Creating legacy workflows, versions, HOD assignments, approver assignments or delegations returns 409.

Swagger: `src/swagger/index.yaml` (validated).

## 4. Roles and scope

| Role | Requirement |
|---|---|
| Initiator | The live supervisor of the subject |
| Receiving supervisor | D21-eligible, in the destination SBU and department, not the subject or the initiator, no circular reporting line. Rechecked at options, save, submit, both HR authorisations, acceptance and completion |
| HR Officer | `REVIEW_STAFF_MOVEMENT` plus an `HR_OFFICER` scope grant covering **every** SBU the request touches |
| HR Manager | `APPROVE_STAFF_MOVEMENT` plus an `HR_MANAGER` grant covering every SBU |
| Supervisory eligibility | `SUPERVISE_EMPLOYEES` on the job role (granted through existing job-role permissions), or at least one active direct report |
| Employee | No module access, including for their own movement |
| Admin | No implicit request access |

Separation of duties:
- One account can't authorise both HR stages of a request.
- An HR user who is the initiator, the subject, the current supervisor or the receiver can't decide.

## 5. Payroll readiness (cross-SBU)

- The HR Manager confirms readiness and the first payroll period `P` that the destination pays. It is stored in the HR_MANAGER `AUTHORIZE` decision evidence for the current approval cycle. Any return or decline invalidates it.
- Completion passes only when all of these hold:
  - no payroll row exists for the employee in a period ≥ P;
  - the destination SBU has no non-rejected or non-cancelled batch in a period ≥ P;
  - if the employee has payroll history, a row exists for P−1.
- The origin pays through P−1 and the destination pays from P. There is no proration.
- Payroll generation skips employees already paid for that period by another SBU, so batches never fail on uniqueness.
- Employee Management SBU changes use the same guard, with P = the next unpaid period.
- **Serialisation:** payroll generation and SBU transfers (cross-SBU completion and Employee Management SBU changes) lock the SBU rows in `companies` with `lockPayrollCompanies`, in ascending id order. Lock order everywhere: request rows → SBU rows → employee row. Verified in both operation orders (Revision 3 §14). Keep this order in any new code that changes `employees.company_id` or generates payroll.

## 6. Database (local `orbit360_dev`)

**Applied by name** (Revision 2 and 3):
- `20261129100000-staff-movement-supervisor-transfer`
- `20261129101000-staff-movement-hr-scopes`
- `20261130100000-staff-movement-resumptions`
- `20261130101000-employee-assignment-history`

**Still pending and unrelated** (left untouched):
- `20260228142219-add-companyId-to-payrolls.js`
- `20260228180302-rename-payrollBatch--approvedBy-to-reviewedBy.cjs`
- `20260301131200-add-exit-clearance-columns.js`
- the two `[timestamp]-create-hr-document-deletion-requests` files

**Data notes:**
- Legacy drafts 874 and 875 are preserved. Withdraw them only on explicit authorisation (D14).
- Seeds grant `REVIEW_STAFF_MOVEMENT` to the HR Officer role, `APPROVE_STAFF_MOVEMENT` to the HR Manager role and `SUPERVISE_EMPLOYEES` to the supervisor role ("Head - Customer Care").
- **Local:** these grants and explicit per-SBU HR scope for `test-hr@gmail.com` and `test-hr-manager@gmail.com` are applied (approved) by `npm run seed:staff-movement:test-access`.

## 7. Notification contract (Revision 5 — implemented)

`src/features/staff-movement/staff-movement.events.ts` defines:
- `MOVEMENT_EVENT_AUDIENCE`, the event-to-audience map;
- `resolveRecipients(event, ctx, tx)`, which resolves explicit HR scope, excludes conflicted HR, and never includes the employee except for `COMPLETED`.

Each transition's audit row records `changes.event`. Completion also records `changes.events`, for example `["COMPLETED", "PAYROLL_ELIGIBILITY_REASSIGNED", "SUPERVISOR_APPROVALS_REASSIGNED"]`.

| Event | Recipients |
|---|---|
| SUBMITTED, RESUBMITTED | HR Officers in scope |
| HR_OFFICER_AUTHORIZED | HR Managers in scope |
| HR_MANAGER_AUTHORIZED | Receiving supervisor (acceptance required) |
| RETURNED | Initiator |
| ACCEPTED | Initiator, HR Officers and Managers in scope (D12), receiver (resumption due) |
| DECLINED | Initiator and in-scope HR |
| RESUMPTION_DATE_AUTHORIZED | Receiver and initiator |
| CANCELLED | Initiator, in-scope HR, and the receiver if handed off |
| COMPLETED | Employee (the only employee notice), initiator, receiver, in-scope HR |
| PAYROLL_ELIGIBILITY_REASSIGNED (cross-SBU) | In-scope HR Officers and Managers. Payload: employee, origin and destination SBU, previous and new department, effective date, payroll period |
| SUPERVISOR_APPROVALS_REASSIGNED | The new supervisor, when pending leave or training approvals exist |

**Revision 5 implementation:**
- add the event types to `notification.events.ts` under the existing `STAFF_MOVEMENT` category;
- dispatch with `NotificationService.notifyAfterCommit`, deduplicated by `event:recordId:revision`;
- keep messages to ids and names only (no reasons or comments);
- add the routes to the frontend `destination.js`. The employee's `COMPLETED` notice opens their profile;
- remember that delivery failure never rolls back a committed movement.

## 8. Revision 4 frontend implementation (complete and approved)

- **Result:** implemented and approved 1 Dec 2026. Follow `DESIGN.md` and `AGENTS.md`; reuse this approved record rather than creating another implementation plan.
- **Components to reuse:** `PageHeader`, the existing tab style, filters below tabs, `StatusBadge`, the `⋯` row menu, `Stepper {steps, current, onRevisit}`, `Combobox`, `FormField`, `FileField`, `BackButton`, `FilterSelect`, and `fields.jsx` (`Field`, `Comparison`, `Facts`). Use Sonner toasts. Show dates as `02 Dec 2026` (Africa/Lagos).
- **Supervisor view** (`/staff-movement`, Team management; switch on `SUPERVISOR_STAFF_MOVEMENT_READY` in `Layout.jsx` only when it is ready):
  - Tabs: Outgoing, Incoming (accept, decline, confirm resumption), History, and Drafts.
  - Show the New movement button only when `options.capabilities.initiate` is true.
- **Wizard:**
  1. Employee (from `options.team`; disable rows where `hasActiveMovement`).
  2. Destination: SBU, then department (`/options/departments`), then receiver (`/options/receiving-supervisors`), then expected resumption date.
  3. Reason and additional information.
  4. Review, showing a current-versus-proposed `Comparison`.
  - Save each step with `PATCH` and `savedStep`.
- **HR view** (Workforce management):
  - Tabs: Awaiting my authorisation (`view=assigned`), In progress, Completed, and Closed (including legacy drafts with Withdraw and a reason).
  - Cross-SBU HR Manager authorisation needs a readiness checkbox plus a payroll-period month picker.
  - In Awaiting Resumption, HR can authorise an early date.
- **Detail page:**
  - Render actions only from `permittedActions`.
  - The confirm-resumption form has an actual-date field (defaulting to today), and requires a late reason when the date is after the expected date.
  - Show `resumption` and `payrollReadiness`.
- **Authorisation Centre:** replace the link-only tab with an inline list from `/pending-authorization/STAFF%20MOVEMENT`.
- **Configuration:** hide workflow and version management (D13). Add HR scope grant management.
- **Employees:** no module entry. A direct URL shows "Access denied" (the list returns 403).
- **Tests:** `tests/staff-movement.browser.mjs` (mocked) and `tests/staff-movement.live.mjs` (real) now use tracked Playwright Core with installed Edge and isolated temporary profiles.

## 9. Revision 6 regression requirements

Regression run:
- Staff Movement: every persona and both SBU types.
- Leave and training approvals after a supervisor change.
- Payroll generation per SBU, before and after a transfer; payslip history.
- Employee Management amendments with SBU, department and supervisor changes.
- Dashboards and directory.
- Authorisation Centre counts.

Report backend, frontend, mocked browser, live browser and product-owner acceptance separately.

## 10. Local fixtures and commands

**Local setup** (local `orbit360_dev` only; both scripts refuse other databases):

1. Apply the test-role permissions and scope. This is already done locally and is idempotent:

```bash
npm run seed:staff-movement:test-access
```

Revoke with `npm run seed:staff-movement:test-access -- --remove`. It grants nothing to ordinary employee roles.

2. Create the synthetic personas for live journeys (below), and remove them afterwards.

The existing test accounts can also be used: `test-supervisor` (supervises 4 employees), `test-hr`, `test-hr-manager`, `test-employee` (ordinary). Test against synthetic fixtures where data would be changed.

**Fixtures** (synthetic SBUs `SM FIXTURE A` and `SM FIXTURE B`, dedicated job roles, 11 people, HR scope grants; existing data is untouched):

```bash
cd Orbit360-BE
```
```bash
npm run seed:staff-movement:fixtures
```
```bash
npm run seed:staff-movement:fixtures -- --remove
```

All fixture accounts sign in with `TEST_PASSWORD` from `.env`:

| Account (`@example.invalid`) | Persona |
|---|---|
| `sm.fixture.initiator` | Initiating supervisor. Supervises `subject.same`, `subject.cross` and `subject.lead` |
| `sm.fixture.subject.lead` | Has a direct report (D18 block) |
| `sm.fixture.receiver.same` | Newly appointed supervisor in SBU A (holds the permission, no reports) |
| `sm.fixture.receiver.cross` | Supervisor in SBU B |
| `sm.fixture.employee` | Ordinary employee, not an eligible receiver |
| `sm.fixture.hr.officer`, `sm.fixture.hr.manager` | HR scoped to both SBUs |
| `sm.fixture.hr.narrow` | HR Officer scoped to SBU A only |

Use `--remove` only for a disposable automated fixture set after verifying it contains no product-owner manual acceptance record. `ORB/SM/2026/1511` and its `sm.r6.manual.subject@example.invalid` employee are currently preserved for final acceptance.

**Run:**
- Backend: `npm run dev` (port 3000).
- Frontend: `npm.cmd run dev -- --host localhost` in `orbit360-FE` (port 5173; use `localhost`, not `127.0.0.1`, for the configured CORS origin).
- Backend tests: `npm test`, `npx tsc --noEmit`.
- Focused tests: `node -r ts-node/register/transpile-only --test --test-force-exit --test-concurrency=1 src/features/staff-movement/__tests__/staff-movement.completion.test.ts` (and `staff-movement.revised.test.ts`).
- Migrations: apply only by name, with `npx sequelize-cli db:migrate --env development --name <file>`.
- Frontend checks: `npm run lint`, `npm run build`.

**Reusable browser commands** (PowerShell, from `orbit360-FE` after both services and fixtures are ready):

```powershell
$edgeCandidates = @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Microsoft\Edge\Application\msedge.exe')
$edge = $edgeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge executable not found' }
$env:BROWSER_BIN = $edge
node tests/staff-movement.live.mjs
node tests/staff-movement.browser.mjs
```

The tests create `orbit-live-browser-rev4-*` and `orbit-movement-rev4-ui-*` profiles with `mkdtemp()` under the OS temporary directory and remove them in `finally`. They must not attach to a personal browser profile. The real test does not intercept or mock requests. Generated `test-results/` is ignored; test scripts and `playwright-core` dependency files remain tracked.

## 11. Live browser acceptance checklist (Revision 4)

**Result (1 Dec 2026): PASS and product-owner approved.** One isolated Playwright Core/installed-Edge run completed scenarios A–G against the real frontend, backend and `orbit360_dev`. It verified role/scope denials, workflow transitions, duplicate/stale/conflict handling, assignment/history/resumption persistence, desktop/mobile layouts and representative regression routes. Screenshots were visually inspected. The fixture cleanup completed afterwards. The run observed zero `STAFF_MOVEMENT` notification rows; this is the explicit Revision 5 gap, not a Revision 4 blocker.

1. The ordinary employee has no menu entry, and `/staff-movement` shows "Access denied".
2. The initiator creates a same-SBU draft, refreshes, continues from the saved step, and submits.
3. The ordinary employee is not offered as a receiver; the newly appointed supervisor is.
4. HR Officer authorises, then HR Manager authorises. The same account can't do both. `hr.narrow` can't see the cross-SBU request.
5. The receiver declines with a reason. The initiator resubmits, and it restarts at HR Officer.
6. The receiver accepts. The employee profile is unchanged.
7. Early resumption is blocked until HR authorises the date. A late resumption requires a reason.
8. Confirming completes the movement. The profile, directory and team views show the new department and supervisor after refresh.
9. Cross-SBU: the HR Manager enters payroll readiness; completion shows a clear payroll-guard message where applicable.
10. `subject.lead` completion shows the direct-reports message.
11. The HR Manager cancels in Awaiting Resumption.
12. Check desktop and mobile layouts, and confirm there are no console errors or failed requests.

## 12. Revision 6 closeout

Revision 6 corrected movement-only fixture HR navigation, returned persisted actor names, replaced technical decision/audit rows, added action-specific direct confirmation dialogs and improved Africa/Lagos resumption-date guidance. Targeted Edge acceptance and the 214-test backend regression passed. Exact evidence, screenshots and the preserved manual record are in [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

Final manual action: sign in as `sm.fixture.receiver.same@example.invalid`, open `ORB/SM/2026/1511`, and confirm resumption. Then sign in as `sm.r6.manual.subject@example.invalid` to verify the completion notification and updated profile. Both use local `TEST_PASSWORD` (`password`). Do not remove these records before product-owner acceptance.

## 13. Known limitations and open items

| Item | Detail |
|---|---|
| Legal and statutory differences | Differences between SBUs are not modelled (D23). Confirm before relying on cross-SBU moves for statutory reporting |
| Generation race | Resolved: the shared SBU lock serialises generation and transfers (Revision 3 §14) |
| Batch uniqueness (pre-existing) | `payroll_batches` is unique per (`pay_period`, `company_id`), so a rejected or cancelled period can't be regenerated for that SBU. Not changed |
| Designation | `employees.job_role_id` keeps the designation, which belongs to a department, after a cross-department move (D11 scope). Designation changes stay in Employee Management |
| Amendment guard | Whole-record (D19). Field-level amendments are a separate backlog item |
| Code complexity | `requests.ts` `applyCommand` and `access`, `completion.ts`, `intake.ts` and `events.ts` exceed the Sonar complexity threshold. Refactoring into per-action handlers is recommended before further growth |
| Local permissions | Granted to the designated test roles only, with explicit per-SBU scope for the two test HR accounts |
| Legacy drafts | 874 and 875 await an authorised HR withdrawal |
