# Staff Movement revision plan

**Revision 1: requirements, implementation audit and technical planning.** Prepared 29 Nov 2026 on `amelia/phase-2` (backend and frontend).

**Status:** Approved decisions D1–D26 and Revisions 2–6 are implemented and development-verified. The exact Revision 6 workflow was restored and reverified on 3 Dec after a superseded correction, then accepted by the product owner on 4 Dec 2026. Staff Movement development is complete for the approved scope; production readiness remains separate. Final acceptance reviewed the existing evidence and did not rerun every recorded scenario. Records: [Revision 2](STAFF-MOVEMENT-REVISION-2.md), [Revision 3](STAFF-MOVEMENT-REVISION-3.md), [Revision 4](STAFF-MOVEMENT-REVISION-4.md), [Revision 5](STAFF-MOVEMENT-REVISION-5.md), [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

> **Decision numbering.** §12 now lists the approved decisions D1–D20. The Revision 1 draft used D-1 to D-16 for open questions; those recommendations are superseded where they differ. In particular, cross-SBU movement is **approved** (D10), and HR scope is **explicit and permission-based**, not group-wide by default (D20).

**Sources:**
- [STAFF-MOVEMENT-SPEC.md](STAFF-MOVEMENT-SPEC.md) (approved D1–D9 and Phases 1–3)
- [STAFF-MOVEMENT-PHASE-2.md](STAFF-MOVEMENT-PHASE-2.md) and [STAFF-MOVEMENT-PHASE-3.md](STAFF-MOVEMENT-PHASE-3.md)
- [STAFF-MOVEMENT-REQUIREMENTS.md](STAFF-MOVEMENT-REQUIREMENTS.md) and [STAFF-MOVEMENT-TECHNICAL-DISCOVERY.md](STAFF-MOVEMENT-TECHNICAL-DISCOVERY.md)
- [NOTIFICATIONS.md](NOTIFICATIONS.md)
- [STAFF-MOVEMENT-REVISION-4.md](STAFF-MOVEMENT-REVISION-4.md) (implemented frontend and live acceptance evidence)
- A read-only audit of `src/features/staff-movement/`, the employee, leave, training, payroll, dashboard, auth and notification modules, the frontend `src/pages/staff-movement/` and `Layout.jsx`
- A read-only inventory of local `orbit360_dev`

---

## 1. Executive summary

The business has replaced the original HR-led, multi-path, configurable movement workflow with a **supervisor-led transfer with a fixed sequence**:

> Current supervisor initiates → HR Officer authorises → HR Manager authorises → receiving supervisor accepts → **Awaiting resumption** → receiving supervisor confirms resumption → system updates the employee record in one transaction → **Completed** → HR and the employee are notified.

**What the existing implementation (Phases 1–3) already provides:**
- Request and draft persistence
- One active request per employee, enforced by MySQL
- Revision-based optimistic concurrency
- Locked, audited state transitions
- Protected history
- Assignment snapshots
- Reference numbers
- The Notification Centre category and three events
- Review UI building blocks: Stepper, Combobox, detail and decision panels
- An Authorisation Centre tab

All of this is reusable.

**What it does not provide, and must change:**
1. **Who initiates:**
   - The employee self-service path (`EMPLOYEE_VOLUNTARY`) is still accepted, and any authenticated user can call the request API.
   - Initiation is based on HOD assignments, not on the `employees.supervisor_id` reporting line.
   - Nothing checks "own team member".
2. **The approval chain:**
   - Today there are five mandatory configurable stages (HR preliminary, current HOD, receiving HOD, HR recommendation, Head of HR).
   - The new chain is fixed: HR Officer, HR Manager, receiving supervisor.
3. **No resumption step exists.** The flow ends at `APPROVED`, and the UI shows "Approved. Implementation is pending."
4. **No code updates the employee record.** There is also no employment history table.
5. **The employee is notified and can see requests at every stage.** The revision restricts the employee to the completion notice.
6. **Tests and UI** encode the old employee-initiated flow.

**Main risks:**
- **Cross-module side effects of changing department and supervisor:**
  - Pending leave and training approvals move to the new supervisor automatically.
  - The `users` row must be kept in sync, or the HR dashboard and permissions drift.
  - A pending employee maintenance draft would silently revert the transfer.
  - A cross-SBU move can break payroll generation. Cross-SBU movement is approved (D10), so cross-SBU **completion** stays blocked until the payroll questions in Revision 2 §8 are resolved.
- **Legacy data:** two existing `EMPLOYEE_VOLUNTARY` drafts in local `orbit360_dev` hold the employees' active slots.
- **Group HR scoping:** current actor scoping limits HR to their own company, but group HR sits in Famous Holdings while staff are in other SBUs. D20 requires explicit, permission-based organisational scope.

**Recommended approach:** add a new fixed-sequence **supervisor transfer flow** alongside the existing engine, distinguished by `path = 'SUPERVISOR_TRANSFER'`.
- Reuse the persistence, concurrency, audit and notification layers.
- Retire `EMPLOYEE_VOLUNTARY` and the other legacy paths for new requests.
- Freeze, but do not delete, the configurable workflow tables.
- Add only additive migrations: resumption record, employment history, supervisor columns, decision stage code.
- Phases run Rev 2 to Rev 6 (§13).

---

## 2. Confirmed revised business requirements

These requirements are confirmed by the product owner (29 Nov 2026) and **supersede** the conflicting parts of the original requirements and D1/D2 (see §12 for what remains open).

| # | Requirement |
|---|---|
| R1 | Only the employee's **current supervisor** (the employee's `supervisor_id` resolves to the initiator's employee record) may initiate a movement, and only for a member of their own team. |
| R2 | The initiating supervisor may save **drafts** and submit later. Drafts send no notifications. |
| R3 | After submission, an **HR Officer** authorises. |
| R4 | Then an **HR Manager** authorises. Nobody can bypass the HR Manager, including HR Officers, admins and the initiator. |
| R5 | Then the **receiving supervisor** accepts the employee. |
| R6 | Acceptance sets status **Awaiting Resumption**. Acceptance **must not** change the employee's department or supervisor. |
| R7 | The receiving supervisor **confirms resumption**. The system records the actual resumption date, the confirming person and a timestamp. |
| R8 | On confirmation, the system **automatically and transactionally** updates the employee's department and reporting supervisor, plus other fields only if they are explicitly part of the approved movement. Previous values are preserved in history. |
| R9 | Only after a successful update does the request become **Completed**. |
| R10 | Completion notifications go to **HR** and to the **employee**. |
| R11 | The employee receives **no internal stage notifications** and cannot see confidential comments. |
| R12 | Ordinary employees cannot initiate, authorise, accept or confirm. |
| R13 | Every transition is audited with actor, time and the change. |

**Superseded (historical, kept for record):**
- The five initiation paths: EMPLOYEE_VOLUNTARY, HR_PLANNING, EXECUTIVE_DIRECTED, CURRENT_HOD and RECEIVING_HOD.
- The HOD-based authority model from D1, for initiation and acceptance.
- The mandatory HR preliminary → current HOD → receiving HOD → HR recommendation → Head of HR stage order.
- Conditional executive and financial stages.
- `APPROVED` → `SCHEDULED` → `COMPLETED` by effective-date processing (D7). Resumption confirmation replaces it.
- Employee outcome notifications at every terminal state.

D3 (controlled cancellation and reversal), D4 (no fabricated organisation data), D5 (protected letters), D6 (Recruitment owns requisitions), D8 (central Notification Centre) and D9 (single role-appropriate entry, contextual tabs) remain valid unless a §12 decision changes them.

---

## 3. Existing implementation audit

### 3.1 Backend (`src/features/staff-movement/`)

| Area | Today | File evidence |
|---|---|---|
| Routes | `/api/v1/staff-movement/requests`: `GET /options`, `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/actions`. **Authentication only**; eligibility is decided in the service. `/configuration` is gated by `MANAGE_STAFF_MOVEMENT_CONFIGURATION`. | `staff-movement.routes.ts`, `app.ts:153-154` |
| Statuses | 17 string statuses. `status` is `VARCHAR(40)`, so adding values needs no DDL. | `staff-movement.foundation.ts:13-31` |
| Stage chain | `REQUIRED_APPROVAL_STAGES` = HR_PRELIMINARY, CURRENT_HOD, RECEIVING_HOD, HR_RECOMMENDATION, HEAD_OF_HR, with optional EXECUTIVE and FINANCIAL. `validateApprovalStages` rejects any workflow without all five. | `foundation.ts:59-94` |
| Initiation | `paths` enum with five paths. `validateInitiator`: EMPLOYEE_VOLUNTARY lets **only the subject** initiate, with no permission; the HOD paths use `sm_hod_assignments`; the HR paths use HR_OFFICER approver assignments. | `intake.ts:22,157`, `participants.ts:148-178` |
| Supervisor use | `employees.supervisor_id` is used **only for display**: it is copied into the CURRENT snapshot as `managerId` and shown in portal options. There is no own-team check. | `intake.ts:338`, `portal.ts:66,86` |
| Authority | `identity()` maps user to employee by exact email (status ACTIVE or ON_LEAVE). `principalFor` requires exactly one active, date-overlapping HOD or approver assignment. Delegations are bound to that assignment. Permissions: `REVIEW_STAFF_MOVEMENT` (HOD, HR_OFFICER) and `APPROVE_STAFF_MOVEMENT` (HEAD_OF_HR, EXECUTIVE, FINANCIAL). | `authority.ts:226-289` |
| Actor scope | Actors only see requests in their own live `companyId`. | `participants.ts:39` |
| Transitions | `persistMovementTransition` runs a compare-and-swap `UPDATE … WHERE status=:from AND revision=:rev`, requires one affected row, and writes an `sm_audit_events` TRANSITION row. `loadCase` takes a `LOCK.UPDATE`. Model hooks block generic update and destroy. | `transitions.ts:81-135`, `models.ts:162-224` |
| Decisions | `sm_approval_decisions.stage_id` is NOT NULL and references configurable `sm_approval_stages`. Evidence is stored as JSON. | migration `20261127120000` |
| Drafts | `createDraft` allows nullable category, version and effective date. A draft **takes the active slot**. Discard is `WITHDRAW`, which is audited and releases the slot. There is no hard delete. | `requests.ts:112-156` |
| Submit | Resolves and freezes the workflow version, captures CURRENT and PROPOSED snapshots, and assigns reference `ORB/SM/YYYY/NNNN`. HOD initiators automatically record their own endorsement. | `requests.ts:228-267` |
| End of flow | The final `next()` returns `APPROVED`. `SCHEDULED`, `COMPLETED` and `IMPLEMENTATION_FAILED` are structural only, and nothing drives them. **Nothing writes to `employees`.** | `requests.ts:193-196` |
| Resumption | Exists only as an evidence date on the RECEIVING_HOD stage, and is never processed. | `intake.ts:189-227` |
| Notifications | `notify()` sends `MOVEMENT_REVIEW_REQUIRED` to the eligible stage actors and `MOVEMENT_CORRECTION_REQUIRED` to the maker. `MOVEMENT_OUTCOME` goes to the maker **and the subject employee**, plus HODs on approval. WITHDRAW sends nothing. If no recipient is found, the transition fails with 409. All sends go through `notifyAfterCommit`. | `requests.ts:290-325`, `notification.events.ts:277-299` |
| Tests | foundation, database, constraint-migration, concurrency, configuration, service and workflow. `workflow.test.ts` relies on EMPLOYEE_VOLUNTARY and the five-stage order. | `__tests__/` |

**Active-request constraint:**
- `active_slot` is generated as `CASE WHEN status IN ('COMPLETED','REJECTED','WITHDRAWN','CANCELLED') THEN NULL ELSE 1 END`, with a unique index on `(employee_id, active_slot)`.
- New **non-terminal** statuses such as `AWAITING_RESUMPTION` automatically hold the slot, so no migration is needed for them.
- A new **terminal** status, such as `NOT_RESUMED` or `REVERSED`, needs a reviewed forward migration that redefines the expression. The migration's `down` is blocked by design.

### 3.2 Frontend (`src/pages/staff-movement/`)

| Area | Today |
|---|---|
| `MovementPage.jsx` | HR tabs: accessible, assigned, initiated, drafts. Non-HR tabs: initiated, incoming, drafts, assigned; plus configuration. The **"New request" button is unconditional** (line 204). Line 68 shows "Approved. Implementation is pending." |
| `RequestForm.jsx` | Four steps: Employee, Movement details, Justification, Review. The path selector **defaults to EMPLOYEE_VOLUNTARY**. Fields include category, department, designation, position, manager, branch, location, grade, cost centre, legal entity, duration, effective and end dates, reason, justification, directive reference and five flags. |
| `Decision.jsx` | Generic action form with evidence and a confirmation step. |
| `Configuration.jsx` | Workflows and versions, master data, HOD and approver assignments, delegations. |
| `contract.js` | Statuses, paths, stages, 18 actions, `tabs()`, `validate()`, evidence rules. |
| Authorisation Centre | The `staffMovement` tab is **link-only** and opens `/staff-movement?view=assigned`. |
| Notifications | `destination.js` routes the three events to `/staff-movement/:id`. |
| Navigation | HR: HR resources › Workforce management › Staff Movement. Supervisor entry under Team management exists but is switched off (`SUPERVISOR_STAFF_MOVEMENT_READY = false`). |
| Reusable components | `Stepper {steps, current, onRevisit}`, the shared `Combobox`, `fields.jsx` (Field, Comparison, Facts), `StatusBadge`, `PageHeader`, `FilterSelect`, tabs. |
| Tests | `tests/staff-movement.browser.mjs` (mocked) and `tests/staff-movement.live.mjs` (real) encode the old five-stage employee flow. |

### 3.3 Local data (`orbit360_dev`, read 29 Nov 2026)

- `sm_requests` and `sm_request_details` each have **2 rows**. Both are `DRAFT` with path `EMPLOYEE_VOLUNTARY`, self-initiated and revision 2, and each holds the subject's active slot:
  - id 874: the test HR Manager account
  - id 875: the test HR Officer account
- `sm_audit_events` has 4 rows (CREATE_DRAFT ×2, TRANSITION ×2).
- No workflows, workflow versions, stages, decisions, snapshots, HOD or approver assignments, or delegations exist.
- Master data: 6 branches, 8 categories, 6 cost centres, 10 grades, 4 headcounts, 4 legal entities, 4 locations, 4 positions (development test data).
- **No job role holds any `*_STAFF_MOVEMENT*` permission.**
- Reporting lines:
  - The test supervisor (employee 2) has 4 direct reports.
  - The test employee (4, ON_LEAVE) supervises employee 6.
  - The test HR Manager (1) supervises the test HR Officer (3).

### 3.4 Employee data model

- **Employee columns:**
  - `employees` has `company_id` (SBU), `department_id`, `job_role_id` (designation), `supervisor_id` (a self-FK, nullable), `status` and salary fields.
  - There are **no** branch, location, grade, position or cost-centre columns. Those exist only as Staff Movement lookup tables.
- **No employment or assignment history table exists.**
- **The `users` row is separate:**
  - `users` holds its own `department_id` and `job_role_id` (both NOT NULL) and has no company.
  - It is linked to employees **by email only**.
  - Permissions come from `users.job_role_id`. The HR dashboard guard reads `users.department_id`.
- **Employee maintenance** (maker-checker):
  - Initiation snapshots the **whole** record into `employee_drafts` and sets the employee to `PENDING_APPROVAL`.
  - Approval copies every draft field back, including department and supervisor, and syncs the `users` row.
  - The record is **not suitable** for the completion step: it needs a second human, and setting `PENDING_APPROVAL` removes the employee from payroll and loans.

---

## 4. Reuse and remediation matrix

Legend: **Reuse** = unchanged. **Adapt** = change in place, keeping compatibility. **Replace** = new logic for new requests, with the legacy logic kept read-only. **Build** = new.

| Component | Current behaviour | Required behaviour | Proposed change | Files | Dependencies | Risks |
|---|---|---|---|---|---|---|
| Request table, details, reference | Request, details row, `ORB/SM/YYYY/NNNN` | Same | **Reuse.** Set `path = 'SUPERVISOR_TRANSFER'` for new requests. | `requests.ts`, `models.ts` | — | None |
| Revision compare-and-swap and audit | `persistMovementTransition` | Same, for new edges | **Adapt:** extend the allowed-edge map with the new transitions only for `SUPERVISOR_TRANSFER` | `transitions.ts`, `foundation.ts` | State machine §6 | Legacy edges must keep working for historical rows |
| Active-slot unique index | Hard-coded terminal list | New non-terminal statuses hold the slot | **Reuse** (no migration). D7 uses cancellation, so no new terminal status is needed | migration `…161000` | D5–D7, D15 | A new terminal status would need a reviewed forward migration |
| Status set | 17 statuses | Add `PENDING_HR_OFFICER_AUTHORIZATION`, `PENDING_HR_MANAGER_AUTHORIZATION`, `PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE` (Rev 2) and `AWAITING_RESUMPTION` (Rev 3); reuse DRAFT, RETURNED, WITHDRAWN, CANCELLED, COMPLETED | **Adapt** `MOVEMENT_STATES` | `foundation.ts`, FE `contract.js` | — | Reusing old names (for example `PENDING_HR_VALIDATION`) would mix semantics; use new names |
| Initiation paths | Five paths, including EMPLOYEE_VOLUNTARY | Supervisor only (D1) | **Replace:** create and submit accept only `SUPERVISOR_TRANSFER`. Legacy paths are rejected for new drafts and remain readable. | `intake.ts`, `requests.ts` | D1 | Breaks old tests; must be rewritten |
| Initiator check | HOD or approver assignment | `subject.supervisor_id === initiator.employeeId`; initiator ACTIVE; subject ACTIVE or ON_LEAVE; not self | **Build** `validateSupervisorInitiator`, rechecked at submit inside the lock | `participants.ts` | `identity()` | Supervisor may change between draft and submit, so revalidate at submit |
| HR Officer and HR Manager authority | `principalFor` with explicit approver assignments, company-scoped actor | Officer, then Manager, independent of each other and of the initiator, within explicit organisational scope (D20) | **Build:** permission (`REVIEW_STAFF_MOVEMENT` = HR Officer, `APPROVE_STAFF_MOVEMENT` = HR Manager) **plus** an explicit `sm_hr_scopes` grant per SBU or group-wide. Cross-SBU requests need scope over both SBUs. Legacy approver assignments are not used. | `authority.ts`, new `staff-movement.scope.ts`, new migration | D13, D20 | No scope rows means no HR access; grants must be administered |
| Receiving supervisor | Receiving HOD by `sm_hod_assignments` | A named employee chosen at initiation | **Build:** store `receiving_supervisor_id`; actor = the user mapped by email to that employee | `intake.ts`, `requests.ts`, new migration | §7 | Receiving supervisor without a user account cannot act, so validate at submit |
| Workflow configuration engine | Versioned workflows, mandatory stages, publish and retire | Fixed sequence | **Freeze:** no workflow version needed for `SUPERVISOR_TRANSFER`. Keep tables and endpoints read-only; hide the Workflows sub-tab. | `configuration.ts`, `Configuration.jsx` | D13 | Configuration tests stay; no destructive removal |
| `sm_approval_decisions` | `stage_id` NOT NULL FK | Fixed stage codes | **Adapt (migration):** add `stage_code VARCHAR(40) NULL` and make `stage_id` nullable | new migration | §7 | Altering nullability is a new migration, not an edit of the applied one |
| Snapshots | CURRENT and PROPOSED at submit | Same; plus capture at completion | **Reuse.** CURRENT already holds `managerId`. Add kind `COMPLETED` with before and after values. | `requests.ts` | — | `kind` is `VARCHAR(12)`, so `COMPLETED` fits |
| Resumption | Evidence date only | Actual date, confirmer, timestamp | **Build:** `sm_resumptions` table | new migration, `requests.ts` | D5, D6 | — |
| Employee update | None | Transactional update of department and supervisor (and approved extras), `users` sync, history | **Build:** `applyMovement()` in one transaction with the final transition | new `staff-movement.completion.ts` | §8, D11 | Lost update via a pending employee change request; payroll on SBU change |
| Employment history | None | Preserve previous values | **Build:** `employee_assignment_history` | new migration and model | — | New source of truth for "when did they move" |
| Notifications | 3 events; subject told at every outcome | Stage notices to HR and the receiving supervisor; employee only at completion | **Adapt** `notify()`; add events `MOVEMENT_RESUMPTION_DUE` and `MOVEMENT_COMPLETED` | `requests.ts`, `notification.events.ts`, FE `destination.js` | §10 | No-recipient 409 if no one holds the permission |
| Request routes | Authentication only | Read: participants only. Create: eligible supervisors only. | **Adapt:** service-level gate; `/options` returns `canInitiate` and the supervisor's own team only | `routes.ts`, `portal.ts` | — | Employees must lose the `employee` and `incoming` subject views |
| Legacy employee-created drafts (874 and 875 locally) | EMPLOYEE_VOLUNTARY, holding slots | Read-only; audited HR withdrawal (D14) | **Adapt:** a general rule for every non-`SUPERVISOR_TRANSFER` record: read-only, not submittable, visible only to scoped HR; scoped HR can withdraw a legacy draft with a mandatory reason. Never deleted, reassigned or converted. | `requests.ts`, `MovementPage.jsx` | D14 | They block new requests for those two employees until withdrawn |
| FE wizard | Four steps, path selector, many fields | Four steps: Employee (own team), Destination, Reason, Review | **Adapt** `RequestForm.jsx`, reusing `Stepper`, `Combobox` and `FormField` | FE | §9 | Remove unused master fields from the form, not from the database |
| FE page and tabs | Generic view tabs | Role tabs (§9) | **Adapt** `MovementPage.jsx` and `contract.js` `tabs()` | FE | `/auth/me` `isSupervisor` | — |
| FE decision panel | Generic actions with evidence | Authorise, return, cancel, accept, decline, confirm resumption | **Reuse** `Decision.jsx`; add a resumption form | FE | — | — |
| Authorisation Centre | Link-only tab | Inline list for HR Officer and HR Manager queues | **Adapt** to a list with a count | FE `AuthorizationCenter`, BE `pending-authorization` | — | Badge count must use new statuses |
| Navigation | Supervisor flag off | Supervisor entry on in Rev 4 | **Implemented:** capability-driven supervisor entry; ordinary employees remain excluded | FE `Layout.jsx` | Rev 4 done | Live role and direct-route checks passed |
| Tests | Old flow | New flow | **Rewrite** workflow, concurrency ("approved states"), foundation stage tests and FE browser tests. **Keep** migration, database and configuration tests. | `__tests__`, FE `tests/` | — | Do not edit tests to hide failures |

---

## 5. Role and permission matrix

**Role mapping:**
- **Employee:** any user mapped to an employee record.
- **Current supervisor:** the user whose employee id equals `subject.supervisor_id` at the time of the action (D1).
- **Receiving supervisor:** the user mapped to the request's `receiving_supervisor_id`.
- **HR Officer:** holds `REVIEW_STAFF_MOVEMENT` **and** an active `sm_hr_scopes` grant with authority `HR_OFFICER` covering the request's SBUs (D20).
- **HR Manager:** holds `APPROVE_STAFF_MOVEMENT` **and** an active `HR_MANAGER` scope grant covering the request's SBUs (D20).
- **Super Admin or configuration admin:** `role = admin` and/or `MANAGE_STAFF_MOVEMENT_CONFIGURATION`. No request access or decision authority by default.

These are relationships and explicit grants checked on every action, not job-title matches.

| Capability | Employee | Current supervisor | Receiving supervisor | HR Officer | HR Manager | Super Admin / configuration |
|---|---|---|---|---|---|---|
| See Staff Movement module | No (D9) | Yes (Team management) | Yes | Yes (Workforce management) | Yes | Configuration only |
| Create or edit draft | No | Own direct reports only | No (unless also current supervisor of the subject) | No (D1) | No (D1) | No |
| Submit, discard draft | No | Own drafts | No | No | No | No |
| Read request | No (D9) | Own initiated (drafts only while still the supervisor) | Requests naming them, from `PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE` onward | Submitted requests in scope | Submitted requests in scope | No |
| HR Officer authorise or return | No | No | No | Yes, if in scope and not conflicted | No | No |
| HR Manager authorise or return | No | No | No | No | Yes, if in scope, not conflicted and not an HR Officer authoriser of the same request | No |
| Accept or decline (Rev 3, D2) | No | No | Yes | No | No | No |
| Confirm resumption (Rev 3) | No | No | Yes | No | No | No |
| Authorise a revised early resumption date (Rev 3, D6) | No | No | No | Yes | Yes | No |
| Cancel (D4, D7) | No | Before any HR Officer authorisation | No | No | After HR Officer authorisation, before completion | No |
| Withdraw a legacy employee-created draft (D14) | No | No | No | Yes, in scope, with reason | Yes, in scope, with reason | No |
| See confidential comments | No | Return reasons addressed to them | No decision notes | Yes | Yes | No |
| Receive notifications (Rev 5) | Completion only (D9) | Return, cancellation, acceptance (D12), completion | Acceptance required, resumption due | Queue arrival, acceptance (D12), completion | Queue arrival, acceptance (D12), completion | None |
| Manage master data and HR scope grants | No | No | No | No | No | Yes (group-wide grants need a platform administrator) |

**Separation of duties (fail closed with 403):**
- The subject can never read or act on their own movement.
- The initiator cannot authorise.
- The HR Officer and HR Manager decisions on one request must be made by **different users** (any cycle).
- An HR user who is also the subject's current supervisor or the receiving supervisor cannot authorise, return or cancel that request.
- Admins have no implicit authority to read or decide.

**Scope (D20):** explicit `sm_hr_scopes` grants: one row per SBU (`company_id`) or a group-wide row (`company_id` NULL) that is granted deliberately. A cross-SBU request needs scope over both the source and destination SBUs. Nobody receives group-wide authority automatically.

---

## 6. Revised workflow state machine

New requests use `path = SUPERVISOR_TRANSFER`. Legacy requests are read-only except the audited HR withdrawal of a legacy draft (D14). Revision 2 implements T1–T10 and T14; Revision 3 implements T11–T13.

```
DRAFT ──submit──▶ PENDING_HR_OFFICER_AUTHORIZATION ──authorize──▶ PENDING_HR_MANAGER_AUTHORIZATION ──authorize──▶ PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE
  │                       │                                          │                                                 │      │
  │discard                └──return──▶ RETURNED ◀──return────────────┘            RETURNED ◀──decline (Rev 3, D2)──────┘      accept (Rev 3)
  ▼                                      │                                                                                     ▼
WITHDRAWN                                └──resubmit──▶ PENDING_HR_OFFICER_AUTHORIZATION (new cycle, D3)            AWAITING_RESUMPTION ──confirm──▶ COMPLETED
                         cancel (D4: initiator before HR Officer authorization; HR Manager after it, before completion) ──▶ CANCELLED
```

| # | Transition | Actor | Permission and scope | Relationship | Preconditions | Result | Database changes | Notification recipients (Rev 5) | Audit | Invalid behaviour |
|---|---|---|---|---|---|---|---|---|---|---|
| T1 | create draft | Current supervisor | none | `subject.supervisor_id = actor.employeeId` | Subject ACTIVE or ON_LEAVE; not self; no active slot for subject | DRAFT | `sm_requests` + details (`current_supervisor_id`, `path`); slot taken | None | CREATE_DRAFT | 403 not supervisor; 409 active request exists |
| T2 | edit draft | Initiator | none | Still the supervisor | DRAFT or RETURNED, revision matches | Same status (revision +1) | form, `savedStep`, destination columns | None | TRANSITION (EDIT) | 409 stale revision; 403 |
| T3 | discard draft | Initiator | none | none (a former supervisor may still discard) | DRAFT | WITHDRAWN | Status; slot released | None | TRANSITION | 409 wrong state |
| T3a | withdraw legacy draft (D14) | HR Officer or HR Manager | Permission + scope over the subject's SBU | Not the subject or initiator | Legacy path, DRAFT; reason required | WITHDRAWN | Decision row with reason; slot released | None | TRANSITION | 400 no reason; 403 |
| T4 | submit | Initiator | none | **Rechecked under lock**: still supervisor | Destination SBU, department and receiving supervisor valid (§ Revision 2 §6); department changes; expected resumption date ≥ today; reason; no pending employee amendment (D19) | PENDING_HR_OFFICER_AUTHORIZATION | Snapshots CURRENT and PROPOSED (first), V\<revision\>; reference; category | HR Officers in scope | TRANSITION | 400 field errors; 403; 409 |
| T5 | HR Officer authorise | HR Officer | `REVIEW_STAFF_MOVEMENT` + scope over both SBUs | Not initiator, subject, current or receiving supervisor, or an HR Manager authoriser of this request | PENDING_HR_OFFICER_AUTHORIZATION | PENDING_HR_MANAGER_AUTHORIZATION | Decision (`stage_code = HR_OFFICER`, cycle) | HR Managers in scope | TRANSITION | 403; 409 |
| T6 | HR Officer return | HR Officer | same | same | reason required | RETURNED | Decision | Initiator | TRANSITION | 400 no reason |
| T7 | HR Manager authorise | HR Manager | `APPROVE_STAFF_MOVEMENT` + scope over both SBUs | Not initiator, subject, current or receiving supervisor, or an HR Officer authoriser of this request | PENDING_HR_MANAGER_AUTHORIZATION; HR Officer authorisation exists in the current cycle | PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE | Decision (`HR_MANAGER`) | Receiving supervisor | TRANSITION | 403; 409 |
| T8 | HR Manager return | HR Manager | same | same | reason required | RETURNED | Decision | Initiator | TRANSITION | 400 |
| T9 | resubmit | Initiator | none | Still supervisor | RETURNED; same checks as T4 | PENDING_HR_OFFICER_AUTHORIZATION, cycle +1 (D3) | V\<revision\> snapshot; earlier decisions kept | HR Officers in scope | TRANSITION | 403 |
| T10 | cancel | Initiator before any HR Officer authorisation; HR Manager after it (D4) | HR Manager: permission + scope | Not conflicted | Not terminal, not DRAFT; reason required | CANCELLED | Decision with reason; slot released | Initiator, HR, receiver if handed off | TRANSITION | 403 |
| T11 | accept (Rev 3) | Receiving supervisor | none | `actor.employeeId = receiving_supervisor_id` | PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE; receiver still ACTIVE | AWAITING_RESUMPTION | Decision; **no employee write** | Initiator and HR (D12) | TRANSITION | 403; 409 |
| T12 | decline (Rev 3, D2) | Receiving supervisor | none | same | reason required | RETURNED to initiator | Decision | Initiator and HR | TRANSITION | 400 |
| T13 | confirm resumption (Rev 3) | Receiving supervisor | none | same | AWAITING_RESUMPTION; early date authorised by HR (D6); late date has a reason (D6); no pending amendment (D19); subject has no active direct reports (D18); cross-SBU payroll readiness | COMPLETED | Resumption record; employee and user updated; history; slot released, **one transaction** | HR and employee (D9) | TRANSITION | 409 with reason; full rollback |
| T14 | failure to resume (D7) | HR Manager | permission + scope | Not conflicted | AWAITING_RESUMPTION (Rev 3); reason required | CANCELLED | Decision with reason | Initiator, HR, receiver | TRANSITION | 400 |

`IMPLEMENTATION_FAILED` is **not used** for the new flow: a failed completion rolls back atomically and the request stays `AWAITING_RESUMPTION`. HR rejection is not part of the approved rules; HR returns or (HR Manager) cancels.

---

## 7. Database impact and migration strategy

**Rules:**
- Only **additive, forward** Sequelize `.cjs` migrations.
- Never edit an applied migration (all six `2026112*` Staff Movement migrations are applied locally).
- No `sync()`.
- Do not delete or convert existing rows.
- Each migration names its constraints, is idempotent where practical, and has a `down` limited to its own objects.
- Running any migration needs explicit approval.

| Migration (proposed, Rev 2–3) | Change | Why |
|---|---|---|
| `20261129100000-staff-movement-supervisor-transfer` (**applied, Rev 2**) | `sm_request_details`: `current_supervisor_id`, `receiving_supervisor_id`, `proposed_company_id` (nullable FKs, named indexes). `sm_approval_decisions`: `stage_code`, `approval_cycle`; `stage_id` nullable (FK kept). The expected resumption date uses the existing `sm_requests.effective_date`. | Queues and cross-SBU scope need indexed columns; fixed-sequence decisions have no configurable stage row |
| `20261129101000-staff-movement-hr-scopes` (**applied, Rev 2**) | New `sm_hr_scopes` (user, authority HR_OFFICER/HR_MANAGER, company or NULL for group-wide, effective dates, granted/revoked by) | Explicit organisational scope (D20) |
| `…-staff-movement-resumptions` (Rev 3) | New `sm_resumptions (request_id PK/FK, expected_date, actual_date NOT NULL, confirmed_by_user_id, confirmed_by_employee_id, confirmed_at, late_reason, revised_date_authorized_by, notes, created_at)`, protected from update and delete | Resumption record (D5, D6) |
| `…-employee-assignment-history` (Rev 3) | New `employee_assignment_history (id, employee_id, field VARCHAR(40), previous_value, new_value, effective_date, source VARCHAR(32), source_id, applied_by_user_id, applied_at)`, indexed `(employee_id, applied_at)` and `(source, source_id)` | Preserve previous values (D11) |
| *(not needed)* | D7 handles failure to resume with cancellation, so the active-slot expression is unchanged | — |

**No migration needed** for new non-terminal statuses (`VARCHAR(40)` plus the `ELSE 1` slot), or for a new notification event within the existing `STAFF_MOVEMENT` category.

**Seed and permission changes (Rev 2):**
- Done in both seed scripts: `REVIEW_STAFF_MOVEMENT` for the HR Officer job role and `APPROVE_STAFF_MOVEMENT` for the HR Manager job role. The approved idempotent local test-access grant was applied before Revision 4 browser testing; explicit per-SBU HR scopes remain required in every environment.
- Other environments need the same rows added.

**Existing data:**
- Drafts 874 and 875 (`EMPLOYEE_VOLUNTARY`) stay untouched.
- From Rev 2 they are read-only legacy drafts. Scoped HR may withdraw them through an audited action with a mandatory reason (D14). They are not withdrawn automatically.
- Before deploying Rev 2 elsewhere, run a read-only count of `sm_requests` by `path` and `status` in each environment and report it.

---

## 8. Automatic employee record update design

**Source of truth:**

| Data | Owner after Rev 3 | Notes |
|---|---|---|
| Current department, supervisor, company, job role | `employees` row | Read live by every module |
| Login access (permissions, HR dashboard) | `users.job_role_id`, `users.department_id` | Must be synced in the same transaction |
| When and why it changed | `employee_assignment_history` (source = `STAFF_MOVEMENT`, `source_id` = request id) | New |
| What was approved | `sm_assignment_snapshots` PROPOSED; decisions | Existing |
| Resumption evidence | `sm_resumptions` | New |

**`applyMovement(requestId, actor, actualDate)` runs in a single Sequelize transaction:**
1. `loadCase` takes `LOCK.UPDATE` on the request. Check status `AWAITING_RESUMPTION` and the revision.
2. Lock the employee row (`SELECT … FOR UPDATE`).
3. Run the readiness checks. Each failure returns a 409 with a specific reason, and nothing is written:
   - Subject ACTIVE or ON_LEAVE.
   - Subject's current department and supervisor still equal the CURRENT snapshot. Otherwise HR must review; **no silent overwrite**.
   - Receiving supervisor ACTIVE.
   - Target department exists and belongs to the target company.
   - **No `employee_change_requests` with status `PENDING_APPROVAL` for the subject** (prevents the snapshot-revert lost update).
   - The user account is resolvable by exact email. This is not the fuzzy `LIKE` lookup.
4. Build the change set from the PROPOSED snapshot: `department_id`, `supervisor_id` and, for a cross-SBU movement, `company_id` (D10, D11). Designation is not changed by Staff Movement. No other field is ever written.
5. Update `employees` with the change set.
6. Update `users.department_id` (and `job_role_id` if changed) for the mapped user.
7. Insert one `employee_assignment_history` row per changed field.
8. Insert the `sm_resumptions` row, the COMPLETED snapshot, and the `sm_audit_events` rows (RESUMPTION_CONFIRMED and EMPLOYEE_UPDATED with before and after values, without personal data beyond ids).
9. `persistMovementTransition` to `COMPLETED`, which releases the slot.
10. `notifyAfterCommit` sends the completion events.

On any error the whole transaction rolls back, and the request stays `AWAITING_RESUMPTION`. The step is idempotent: a second confirm finds `COMPLETED` and returns 409 without writing again.

**Reverse guard (D19):** implemented in Revision 2. Employee amendment initiation and approval refuse while the employee has a submitted, unfinished movement, and movement submission refuses while an amendment is pending. Revision 3 re-checks at completion.

**Payroll:**
- A department change has no payroll effect.
- A company (SBU) change after the old company's batch has run for the period causes a unique-key failure in the new company's generation. Cross-SBU movement is approved (D10); cross-SBU **completion** stays disabled until the payroll blockers in Revision 2 §8 are resolved.

---

## 9. Frontend information architecture

All screens follow `DESIGN.md`: PageHeader, existing tab style, filters below tabs, `StatusBadge`, a `⋯` row menu, Lagos date format, Sonner toasts, and field errors under fields.

**Entry points:**
- One per role (D9).
- Supervisors: Team management › Staff Movement (`SUPERVISOR_STAFF_MOVEMENT_READY` turned on in Rev 4).
- HR: HR resources › Workforce management › Staff Movement (unchanged).
- Ordinary employees: no entry. Direct URL access shows "Access denied".

**Supervisor view (`/staff-movement`):**

| Tab | Content | Row actions |
|---|---|---|
| Outgoing requests | Requests they initiated: drafts, in progress, returned. Columns: reference, employee, destination, status, updated. | Continue draft, Edit and resubmit (returned), Withdraw, View |
| Incoming requests | Requests naming them as receiving supervisor: awaiting acceptance and awaiting resumption | Accept, Decline (D2), Confirm resumption, View |
| Movement history | Their terminal requests, both outgoing and incoming | View |

- The **New movement** button shows only when `/staff-movement/requests/options` returns `canInitiate = true` (they have at least one active direct report). The server enforces the same rule.

**New movement wizard:** reuses `Stepper` and `Combobox`.
1. **Employee:** only their own direct reports.
2. **Destination:**
   - Destination SBU (same or another, D10), department in that SBU, then receiving supervisor (active employees of that department, excluding the subject and the initiator).
   - Expected resumption date.
   - Designation is not part of Staff Movement (D11).
3. **Reason:** reason and justification.
4. **Review:** a current versus proposed comparison (`fields.jsx` Comparison), then Save draft or Submit.

The path selector and the branch, location, grade, cost-centre, legal-entity and position fields are removed from this form.

**HR view (HR Officer and HR Manager):**

| Tab | Content |
|---|---|
| Awaiting my authorisation | `PENDING_HR_OFFICER_AUTHORIZATION` (Officer) or `PENDING_HR_MANAGER_AUTHORIZATION` (Manager) |
| In progress | Authorised and awaiting acceptance or resumption |
| Completed | Completed, with the history link |
| Closed | Withdrawn and cancelled; legacy drafts (with Withdraw for HR, D14) |
| Configuration | Configuration admins only: master data and HR scope grants (legacy workflow configuration hidden, D13) |

**Request detail (`/staff-movement/:id`):**
- Summary, current versus proposed, timeline of decisions (the actor sees comments per §5), and the action panel (`Decision.jsx`).
- A new **Confirm resumption** form: actual date (defaulting to today) and an optional note, with a confirmation dialog that explains the record will update.
- Replace "Approved. Implementation is pending." with status-specific text.

**Authorisation Centre:** replace the link-only tab with an inline list of the user's HR queue (reference, employee, destination, submitted, Review). The badge counts `PENDING_HR_OFFICER_AUTHORIZATION` or `PENDING_HR_MANAGER_AUTHORIZATION` within scope. Supervisor acceptance and resumption counts join the supervisor badge.

**Employee profile (D9):** the employee has no Staff Movement module. They see their updated profile after completion and receive the completion notification only.

---

## 10. Notification event matrix

All events use the existing `STAFF_MOVEMENT` category, `notifyAfterCommit`, dedupe `event:recordId:revision`, and minimal messages (no reasons, comments or compensation). Read [NOTIFICATIONS.md](NOTIFICATIONS.md) before Rev 5.

| Trigger | Event | Recipients | Not sent to | Message (summary) |
|---|---|---|---|---|
| T4 submit, T10 resubmit | `MOVEMENT_REVIEW_REQUIRED` | Holders of `REVIEW_STAFF_MOVEMENT`, excluding conflicted users | Employee | "Movement ORB/SM/… awaits HR Officer authorization" |
| T5 HR Officer authorise | `MOVEMENT_REVIEW_REQUIRED` | Holders of `APPROVE_STAFF_MOVEMENT`, excluding conflicted users | Employee | "… awaits HR Manager authorization" |
| T8 HR Manager authorise | `MOVEMENT_REVIEW_REQUIRED` | Receiving supervisor | Employee | "A team member transfer awaits your acceptance" |
| T6, T9, T12 return | `MOVEMENT_CORRECTION_REQUIRED` | Initiator | Employee | "… was returned for correction" |
| T10, T14 cancel | `MOVEMENT_OUTCOME` | Initiator; HR in scope; receiver if handed off | **Employee (changed from today)** | "… was cancelled" |
| T11 accept | `MOVEMENT_RESUMPTION_DUE` (new) | Receiving supervisor | Employee | "Confirm resumption for ORB/SM/… on or after DD/MM/YYYY" |
| T11 accept | `MOVEMENT_OUTCOME` (D12) | Initiator, HR in scope | Employee | "… accepted; awaiting resumption" |
| T13 completed | `MOVEMENT_COMPLETED` (new) | Employee; HR (both permissions); initiator; receiving supervisor | — | "Your transfer to {department} is complete" (employee) or "… completed" |
| Draft create, edit, withdraw | — | None | — | Deliberately excluded (internal working state) |
| Pending leave or training moved to new supervisor at T13 | `LEAVE_REVIEW` or `TRAINING_SUPERVISOR_REVIEW` re-dispatch (D17) | New supervisor | — | Existing messages |

**Behaviour change:** today `notify()` fails the transition with 409 when there is no recipient. Keep this for HR queues, since it catches a missing permission grant, and surface it as a clear configuration error.

**Frontend:** add the two new event types to `destination.js`. The employee's completion notice opens their profile (D9), not a Staff Movement page.

---

## 11. Cross-module dependencies

| Module | Reads | Effect of completion | Plan |
|---|---|---|---|
| Profile and directory | `employees.department_id`, `supervisor_id` | Shows new values immediately | None |
| `/auth/me` | `isSupervisor` (live subordinates), `isHR` (employee department name) | Flips for the old and new supervisor and for HR transfers | Frontend refreshes `/me` on navigation; acceptable |
| HR dashboard guard and permissions | `users.department_id`, `users.job_role_id` | Stale without sync | Sync `users` in the same transaction (§8) |
| HR analytics and dashboards | Live `employees.department_id` | History re-attributed to the new department | Accept for now; history table allows point-in-time reports later |
| Team membership | Live `supervisor_id` | Moves immediately | None |
| Leave approvals | Live `supervisor_id` at decision time | The subject's **pending** leave moves to the new supervisor. The old supervisor gets 403, and the original notification stays with the old supervisor. | D17: transfer and re-notify the new supervisor (Rev 3/5) |
| Training approvals | Same, supervisor stage | Same | Same |
| Subject's own reports (if the subject is a supervisor) | Their reports' `supervisor_id` | Would still point to the moved supervisor | D18: completion is blocked until the reports are reassigned through an authorised process (Rev 3) |
| Employee maintenance | Full-snapshot drafts | Pending draft would revert the transfer | Block both ways (§8) |
| Staff Movement HOD and approver assignments | Live department and company | Moving an assigned HOD or approver stalls legacy requests | Warn at submit if the subject holds an active assignment |
| Payroll | Live `company_id` at generation | Department change is safe; company change can break the batch | Cross-SBU completion blocked until the Revision 2 §8 blockers are resolved |
| Leave balances, loans, exits, complaints | Employee id or permissions | None | None |
| Appraisals | Stored `manager_id` and department text | Stale, not broken | Inform only |
| Notifications | Live supervisor at dispatch | Past notices are not retargeted | As above |
| Pending authorisation badges | Live supervisor and permissions | Recalculated | Add the new statuses to the counts |

---

## 12. Approved product decisions (29 Nov 2026)

These decisions (D1–D20 on 29 Nov 2026, D21–D26 on 30 Nov 2026) are approved and supersede the Revision 1 recommendations and the historical requirements where they conflict.

| ID | Approved decision | Revision |
|---|---|---|
| D1 | Only the employee's current supervisor can initiate. HR cannot initiate on their behalf. | 2 |
| D2 | If the receiving supervisor declines, the request returns to the initiating supervisor with a mandatory reason. | 3 (uses the Rev 2 return mechanism) |
| D3 | Corrected and resubmitted requests restart from HR Officer authorisation. | 2 |
| D4 | The initiating supervisor can cancel before HR Officer authorisation. After HR Officer authorisation, only the HR Manager can cancel, before completion. | 2 |
| D5 | Expected resumption date, actual resumption date and confirmation timestamp are stored separately. | 2 (expected), 3 (actual, timestamp) |
| D6 | Early resumption requires HR authorisation of the revised date. Late resumption requires a recorded reason. | 3 |
| D7 | If the employee fails to resume, the HR Manager can cancel with a mandatory reason. | 3 |
| D8 | Completed movements are reversed through a new authorised Staff Movement request. | 3 (no special reversal action) |
| D9 | Employees receive only the final completion notification and see their updated profile. No Staff Movement module or workflow visibility. | 2 (no access), 5 (notification) |
| D10 | Both same-SBU and cross-SBU movements are supported. | 2 (initiation to handoff), 3 (completion, payroll-gated) |
| D11 | Completion updates department, reporting supervisor and the corresponding employee and user-account associations; cross-SBU completion also updates the authoritative SBU/company association where required. | 3 |
| D12 | Notify the initiating supervisor and authorised HR when the receiving supervisor accepts. | 5 |
| D13 | Freeze and hide the legacy configurable approval workflows; use the mandatory sequential chain. | 2 (backend freeze), 4 (UI) |
| D14 | Preserve legacy employee-created drafts read-only; authorised HR can withdraw them with an audited reason. | 2 |
| D15 | One active Staff Movement request per employee. | Existing constraint |
| D16 | Movement letters are deferred. | — |
| D17 | Pending supervisor-level approvals transfer to the new supervisor, who receives appropriate notifications. | 3, 5 |
| D18 | Employees with active direct reports cannot complete Staff Movement until their reports are reassigned through an authorised process. | 3 |
| D19 | Conflicting employee-record amendments and Staff Movement operations are blocked in both directions. | 2 (submission and amendment guards), 3 (completion recheck) |
| D20 | Group HR access uses explicit permission-based organisational scope, not the HR user's own SBU or role title. | 2 |
| D21 | Only employees with authoritative supervisory eligibility can be receiving supervisors; a login alone is not enough. The mechanism must support newly appointed supervisors without direct reports. | 3 |
| D22 | Cross-SBU movements may be initiated and authorised at any time; completion must occur at a payroll-safe effective date. No mid-period split or proration. | 3 |
| D23 | SBUs are sister companies in one group, each with its own employees. Cross-SBU movement is an internal transfer, not termination and rehire. Identical statutory or legal-employer arrangements are not assumed. | 3 |
| D24 | The HR Manager explicitly confirms destination payroll readiness (audited) before a cross-SBU movement can complete; readiness is revalidated at completion. | 3 |
| D25 | Each SBU generates and manages payroll independently; one SBU's generation never depends on another's. Historical payroll keeps its original SBU. Group access stays permission-based. | 3 |
| D26 | Payroll eligibility follows the authoritative employee SBU automatically after any authorised SBU change (Staff Movement or Employee Management), with no manual membership lists, preserved history, salary, loans and deductions, no duplicate or missed pay, and HR notified (delivery in Rev 5). | 3, 5 |

**Resolution in Revision 3:** D21 adds the `SUPERVISE_EMPLOYEES` eligibility permission; D22, D24, D25 and D26 are enforced through HR Manager payroll readiness, the shared payroll transfer guard and independent payroll generation (see [Revision 3](STAFF-MOVEMENT-REVISION-3.md) §4–§5). Legal-employer and statutory differences between SBUs remain unmodelled (D23).

---

## 13. Phased implementation plan

Each phase ends with an evidence report and documentation update. The developer handles all staging, commits and pushes. Approved phases proceed without a redundant plan or repeated discovery; any new product decision, migration or permission grant still requires the appropriate authority.

| Phase | Scope | Depends on | Checkpoint |
|---|---|---|---|
| **Rev 2: Backend permissions, initiation and authorisation** | Migrations (supervisor and destination columns, decision stage code and cycle, HR scope grants); new statuses; `SUPERVISOR_TRANSFER` path; supervisor initiation at create, edit and submit; same- and cross-SBU destination validation; legacy paths rejected; legacy drafts read-only with audited HR withdrawal; HR Officer and HR Manager authorisation with explicit scope and separation of duties; return, resubmit and cancel; role-scoped read and count APIs; legacy configuration freeze; amendment conflict guard; permission grants in seeds and local database; tests | Approved D1, D3, D4, D9, D10, D13, D14, D15, D19, D20 | `npm test`, `tsc`, migration verification, API exercise against the running backend; report |
| **Rev 3: Acceptance, resumption and automatic update** | Receiving supervisor accept and decline (D2); Awaiting Resumption; `sm_resumptions` and `employee_assignment_history`; early and late resumption rules (D6); failure-to-resume cancellation (D7); `applyMovement` transaction with readiness checks, `users` sync and history (D11); direct-report prerequisite (D18); pending approval transfer (D17); amendment recheck (D19); cross-SBU completion once payroll blockers are resolved; rollback and concurrency tests | Rev 2; payroll decisions | Tests prove atomic rollback and history; report |
| **Rev 4: Frontend — complete and approved 1 Dec 2026** | Supervisor tabs, wizard (same- and cross-SBU), HR tabs, detail and resumption form, Authorisation Centre inline list, legacy draft banner, hide legacy workflow configuration (D13), capability-driven supervisor navigation, access-denied for employees (D9); `DESIGN.md` compliance; lint and build | Rev 3 | **PASS:** isolated Playwright Core/installed-Edge A–G run against the real frontend, backend and MySQL; desktop/mobile screenshots inspected. See [Revision 4](STAFF-MOVEMENT-REVISION-4.md) |
| **Rev 5: Notifications — complete 1 Dec 2026** | Revised stage events, completion/payroll notices; acceptance notices (D12); supervisor-transfer notices (D17); recipients, exclusions and dedupe; destinations, search/read state, preferences and security | Rev 3, Rev 4 | **PASS:** focused real-MySQL tests and isolated-Edge A–H live acceptance. See [Revision 5](STAFF-MOVEMENT-REVISION-5.md) |
| **Rev 6: Final UX and acceptance — implemented 2 Dec 2026** | Permission-aware HR navigation; actor-identified audit/timeline; action-specific CTAs and direct confirmation modals; Lagos-aware resumption validation; targeted regression, safe fixture cleanup and final documentation | Rev 2–5 | **PASS:** 214 backend tests, TypeScript, 11 frontend tests, build, frontend focused lint, Swagger parse, whitespace checks and targeted isolated-Edge live acceptance. Backend focused lint reports only four documented pre-existing findings in touched files. Final product-owner acceptance remains. See [Revision 6](STAFF-MOVEMENT-REVISION-6.md) |

---

## 14. Acceptance criteria

1. An ordinary employee cannot see the module, and every create or action API returns 403 for them.
2. A supervisor can create a draft only for a current direct report. Any other subject returns 403. The draft survives refresh. Submit rechecks the relationship.
3. A second active request for the same employee returns 409 with the existing reference.
4. A submitted request reaches only HR Officers. The HR Officer who authorises cannot also authorise as HR Manager. The initiator, subject and receiver cannot authorise.
5. The HR Manager step cannot be skipped by any API call, including by an admin.
6. Acceptance sets `AWAITING_RESUMPTION` and leaves `employees.department_id` and `supervisor_id` **unchanged** (verified in the database).
7. Resumption confirmation records the actual date, confirmer and timestamp. It updates department and supervisor, syncs `users`, writes history rows and sets `COMPLETED`, all in one transaction. An injected failure leaves everything unchanged.
8. Confirmation is blocked with a clear message when the employee has a pending maintenance change request or the CURRENT snapshot no longer matches.
9. The employee receives only the completion notification. HR and the initiator receive theirs. Confidential comments are never returned to the employee.
10. Legacy drafts are visible, not submittable, discardable by HR with a reason, and never deleted.
11. All transitions appear in `sm_audit_events` with actor and time.
12. After completion: the new supervisor sees the employee on their team, and pending leave and training transfer with notifications (D17). Payroll, loans and leave balances are unaffected for same-SBU moves.
13. The UI follows `DESIGN.md` and works on mobile.

---

## 15. Automated and live browser test strategy

**Backend (Jest):**
- **Unit tests:**
  - State machine edges and invalid transitions.
  - Initiator and conflict-of-interest rules.
  - Readiness checks.
  - Notification recipients and exclusions.
- **Real MySQL tests:**
  - Active slot with the new statuses.
  - Revision races (double authorise, double confirm).
  - `applyMovement` rollback on injected failure.
  - Maintenance guard both ways.
  - History rows.
  - Legacy drafts untouched by the new code paths.
- **Kept:** migration, database and configuration tests.
- **Rewritten:** workflow and concurrency tests.
- Run `npm test` and `npx.cmd tsc --noEmit` every phase.

**Frontend:**
- `npm run lint` and `npm run build`.
- **Mocked browser test:** rewrite `tests/staff-movement.browser.mjs` for supervisor, HR and receiver journeys.
- **Live test:** replace `tests/staff-movement.live.mjs`.

**Live browser verification (Rev 4–6, required):**

**Revision 4 result (1 Dec 2026): PASS and approved.** `tests/staff-movement.live.mjs` used tracked Playwright Core with installed Microsoft Edge and an isolated OS-temporary profile. It completed A–G against ports 5173/3000 and local `orbit360_dev`, then removed synthetic fixtures. No personal browser session or request interception was used. Zero `STAFF_MOVEMENT` notification rows were observed, confirming that notification delivery remains Revision 5 work.

**Revision 5 result (1 Dec 2026): PASS.** `tests/staff-movement.live.mjs` and `tests/notification-workflows.live.mjs` completed the revised A–H matrix using isolated temporary Edge profiles against ports 5173/3000 and local `orbit360_dev`. They verified actual workflow transitions, scoped/sequential delivery, employee privacy, pending supervisor approval reassignment, ownership/deep-link security, database persistence/dedupe, Notification Centre desktop/mobile behaviour and polling/toast suppression. No personal browser session, response mocking or request interception was used. Revision 6 remains separate.

**Revision 6 result (2–4 Dec 2026): PASS and accepted.** `tests/staff-movement.rev6.live.mjs` used Playwright Core, installed Edge and an isolated temporary profile against the actual services and MySQL. Targeted navigation, direct authorisation modals, cancellation non-mutation, sequential completion, actor timeline/audit, future-date UX, persistence and final employee notification passed. The original workflow was restored and reverified on 3 Dec; the product owner accepted the restored workflow and user experience on 4 Dec. Final acceptance reused this evidence and did not repeat every scenario. See [Revision 6](STAFF-MOVEMENT-REVISION-6.md).
- Run the real frontend (5173), backend (3000) and `orbit360_dev`, signing in through the UI as each persona:
  - The test supervisor (initiator, with 4 reports).
  - The test HR Officer.
  - The test HR Manager.
  - Receiving supervisors in another department of the same SBU and in another SBU. Synthetic fixture accounts are created for verification and removed afterwards.
  - An ordinary employee (negative checks).
- **Journeys:**
  - Draft, then submit.
  - HR Officer authorise, then HR Manager authorise.
  - Accept, then confirm resumption.
  - Profile, team and directory show the new values after refresh.
  - Return, decline and cancel.
  - Employee access denied.
  - Notifications in each bell.
- Check desktop and mobile layouts, console errors and failed network requests on each run.
- Note that the test HR Manager supervises the test HR Officer. Use this to verify the conflict-of-interest refusal.

**Reporting:** report backend automated, frontend automated, mocked browser, live browser and product-owner acceptance **separately**, with blockers and pending journeys recorded.
