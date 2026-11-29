# Staff Movement revision plan

**Revision 1: requirements, implementation audit and technical planning.** Prepared 29 Nov 2026 on `amelia/phase-2` (backend and frontend).

**Status:** Draft for product approval. No application code, migrations or database records were changed in Revision 1. Staff Movement is **not complete**. Revision 2 starts only after this plan and the decisions in §12 are approved.

**Sources:**
- [STAFF-MOVEMENT-SPEC.md](STAFF-MOVEMENT-SPEC.md) (approved D1–D9 and Phases 1–3)
- [STAFF-MOVEMENT-PHASE-2.md](STAFF-MOVEMENT-PHASE-2.md) and [STAFF-MOVEMENT-PHASE-3.md](STAFF-MOVEMENT-PHASE-3.md)
- [STAFF-MOVEMENT-REQUIREMENTS.md](STAFF-MOVEMENT-REQUIREMENTS.md) and [STAFF-MOVEMENT-TECHNICAL-DISCOVERY.md](STAFF-MOVEMENT-TECHNICAL-DISCOVERY.md)
- [NOTIFICATIONS.md](NOTIFICATIONS.md)
- A read-only audit of `src/features/staff-movement/`, the employee, leave, training, payroll, dashboard, auth and notification modules, the frontend `src/pages/staff-movement/` and `Layout.jsx`
- A read-only inventory of local `orbit360_dev`

---

## 1. Executive summary

The business has replaced the original HR-led, multi-path, configurable movement workflow with a **supervisor-led transfer with a fixed sequence**:

> Current supervisor initiates → HR Officer authorizes → HR Manager authorizes → receiving supervisor accepts → **Awaiting resumption** → receiving supervisor confirms resumption → system updates the employee record in one transaction → **Completed** → HR and the employee are notified.

**What the existing implementation (Phases 1–3) already provides:**
- Request and draft persistence
- One active request per employee, enforced by MySQL
- Revision-based optimistic concurrency
- Locked, audited state transitions
- Protected history
- Assignment snapshots
- Reference numbers
- The Notification Center category and three events
- Review UI building blocks: Stepper, Combobox, detail and decision panels
- An Authorization Center tab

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
  - A cross-SBU move can break payroll generation.
- **Legacy data:** two existing `EMPLOYEE_VOLUNTARY` drafts in local `orbit360_dev` hold the employees' active slots.
- **Group HR scoping:** current actor scoping limits HR to their own company, but group HR sits in Famous Holdings while staff are in other SBUs.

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
| R3 | After submission, an **HR Officer** authorizes. |
| R4 | Then an **HR Manager** authorizes. Nobody can bypass the HR Manager, including HR Officers, admins and the initiator. |
| R5 | Then the **receiving supervisor** accepts the employee. |
| R6 | Acceptance sets status **Awaiting Resumption**. Acceptance **must not** change the employee's department or supervisor. |
| R7 | The receiving supervisor **confirms resumption**. The system records the actual resumption date, the confirming person and a timestamp. |
| R8 | On confirmation, the system **automatically and transactionally** updates the employee's department and reporting supervisor, plus other fields only if they are explicitly part of the approved movement. Previous values are preserved in history. |
| R9 | Only after a successful update does the request become **Completed**. |
| R10 | Completion notifications go to **HR** and to the **employee**. |
| R11 | The employee receives **no internal stage notifications** and cannot see confidential comments. |
| R12 | Ordinary employees cannot initiate, authorize, accept or confirm. |
| R13 | Every transition is audited with actor, time and the change. |

**Superseded (historical, kept for record):**
- The five initiation paths: EMPLOYEE_VOLUNTARY, HR_PLANNING, EXECUTIVE_DIRECTED, CURRENT_HOD and RECEIVING_HOD.
- The HOD-based authority model from D1, for initiation and acceptance.
- The mandatory HR preliminary → current HOD → receiving HOD → HR recommendation → Head of HR stage order.
- Conditional executive and financial stages.
- `APPROVED` → `SCHEDULED` → `COMPLETED` by effective-date processing (D7). Resumption confirmation replaces it.
- Employee outcome notifications at every terminal state.

D3 (controlled cancellation and reversal), D4 (no fabricated organization data), D5 (protected letters), D6 (Recruitment owns requisitions), D8 (central Notification Center) and D9 (single role-appropriate entry, contextual tabs) remain valid unless a §12 decision changes them.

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
| Authorization Center | The `staffMovement` tab is **link-only** and opens `/staff-movement?view=assigned`. |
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
| Active-slot unique index | Hard-coded terminal list | New non-terminal statuses hold the slot | **Reuse** (no migration) unless §12 adds a terminal status | migration `…161000` | D-5, D-6, D-7 | A new terminal status needs a reviewed forward migration |
| Status set | 17 statuses | Add `PENDING_HR_OFFICER`, `PENDING_HR_MANAGER`, `PENDING_RECEIVING_SUPERVISOR`, `AWAITING_RESUMPTION`; reuse DRAFT, RETURNED, REJECTED, WITHDRAWN, CANCELLED, COMPLETED | **Adapt** `MOVEMENT_STATES` | `foundation.ts`, FE `contract.js` | — | Reusing old names (for example `PENDING_HR_VALIDATION`) would mix semantics; use new names |
| Initiation paths | Five paths, including EMPLOYEE_VOLUNTARY | Supervisor only | **Replace:** create and submit accept only `SUPERVISOR_TRANSFER`. Legacy paths are rejected with 422 for new drafts and remain readable. | `intake.ts`, `participants.ts` | D-1 (HR on behalf) | Breaks old tests; must be rewritten |
| Initiator check | HOD or approver assignment | `subject.supervisor_id === initiator.employeeId`; initiator ACTIVE; subject ACTIVE or ON_LEAVE; not self | **Build** `validateSupervisorInitiator`, rechecked at submit inside the lock | `participants.ts` | `identity()` | Supervisor may change between draft and submit, so revalidate at submit |
| HR Officer and HR Manager authority | `principalFor` with explicit approver assignments, company-scoped actor | Officer, then Manager, independent of each other and of the initiator | **Adapt:** permission-based queues (`REVIEW_STAFF_MOVEMENT` = HR Officer, `APPROVE_STAFF_MOVEMENT` = HR Manager), group-wide scope (§5). Approver assignments are optional and decided in D-13. | `authority.ts`, `participants.ts` | Permission grants (seed and local DB, with approval) | Group HR sits in another company, so the current company scope would hide requests |
| Receiving supervisor | Receiving HOD by `sm_hod_assignments` | A named employee chosen at initiation | **Build:** store `receiving_supervisor_id`; actor = the user mapped by email to that employee | `intake.ts`, `requests.ts`, new migration | §7 | Receiving supervisor without a user account cannot act, so validate at submit |
| Workflow configuration engine | Versioned workflows, mandatory stages, publish and retire | Fixed sequence | **Freeze:** no workflow version needed for `SUPERVISOR_TRANSFER`. Keep tables and endpoints read-only; hide the Workflows sub-tab. | `configuration.ts`, `Configuration.jsx` | D-13 | Configuration tests stay; no destructive removal |
| `sm_approval_decisions` | `stage_id` NOT NULL FK | Fixed stage codes | **Adapt (migration):** add `stage_code VARCHAR(40) NULL` and make `stage_id` nullable | new migration | §7 | Altering nullability is a new migration, not an edit of the applied one |
| Snapshots | CURRENT and PROPOSED at submit | Same; plus capture at completion | **Reuse.** CURRENT already holds `managerId`. Add kind `COMPLETED` with before and after values. | `requests.ts` | — | `kind` is `VARCHAR(12)`, so `COMPLETED` fits |
| Resumption | Evidence date only | Actual date, confirmer, timestamp | **Build:** `sm_resumptions` table | new migration, `requests.ts` | D-5, D-6 | — |
| Employee update | None | Transactional update of department and supervisor (and approved extras), `users` sync, history | **Build:** `applyMovement()` in one transaction with the final transition | new `staff-movement.completion.ts` | §8, D-11 | Lost update via a pending employee change request; payroll on SBU change |
| Employment history | None | Preserve previous values | **Build:** `employee_assignment_history` | new migration and model | — | New source of truth for "when did they move" |
| Notifications | 3 events; subject told at every outcome | Stage notices to HR and the receiving supervisor; employee only at completion | **Adapt** `notify()`; add events `MOVEMENT_RESUMPTION_DUE` and `MOVEMENT_COMPLETED` | `requests.ts`, `notification.events.ts`, FE `destination.js` | §10 | No-recipient 409 if no one holds the permission |
| Request routes | Authentication only | Read: participants only. Create: eligible supervisors only. | **Adapt:** service-level gate; `/options` returns `canInitiate` and the supervisor's own team only | `routes.ts`, `portal.ts` | — | Employees must lose the `employee` and `incoming` subject views |
| Legacy drafts 874 and 875 | EMPLOYEE_VOLUNTARY, holding slots | Not submittable | **Adapt:** read-only "Legacy draft" banner; HR can discard (audited WITHDRAW, with reason). Never deleted or converted silently. | `requests.ts`, `MovementPage.jsx` | D-14 | They block new requests for those two employees until discarded |
| FE wizard | Four steps, path selector, many fields | Four steps: Employee (own team), Destination, Reason, Review | **Adapt** `RequestForm.jsx`, reusing `Stepper`, `Combobox` and `FormField` | FE | §9 | Remove unused master fields from the form, not from the database |
| FE page and tabs | Generic view tabs | Role tabs (§9) | **Adapt** `MovementPage.jsx` and `contract.js` `tabs()` | FE | `/auth/me` `isSupervisor` | — |
| FE decision panel | Generic actions with evidence | Authorize, return, reject, accept, confirm resumption | **Reuse** `Decision.jsx`; add a resumption form | FE | — | — |
| Authorization Center | Link-only tab | Inline list for HR Officer and HR Manager queues | **Adapt** to a list with a count | FE `AuthorizationCenter`, BE `pending-authorization` | — | Badge count must use new statuses |
| Navigation | Supervisor flag off | Supervisor entry on in Rev 4 | Flip `SUPERVISOR_STAFF_MOVEMENT_READY` only in Rev 4 (not in this revision) | FE `Layout.jsx` | Rev 2–3 done | Restriction: navigation unchanged in Rev 1 |
| Tests | Old flow | New flow | **Rewrite** workflow, concurrency ("approved states"), foundation stage tests and FE browser tests. **Keep** migration, database and configuration tests. | `__tests__`, FE `tests/` | — | Do not edit tests to hide failures |

---

## 5. Role and permission matrix

**Role mapping:**
- **Employee:** any user mapped to an employee record.
- **Current supervisor:** the user whose employee id equals `subject.supervisor_id` at the time of the action.
- **Receiving supervisor:** the user mapped to the request's `receiving_supervisor_id`.
- **HR Officer:** holds `REVIEW_STAFF_MOVEMENT` (to be granted to the HR Officer job role).
- **HR Manager:** holds `APPROVE_STAFF_MOVEMENT` (to be granted to the Chief Human Resource Manager job role).
- **Super Admin or configuration admin:** `role = admin` and/or `MANAGE_STAFF_MOVEMENT_CONFIGURATION`.

These are relationships checked on every action, not job-title matches. Permission grants need product approval (Rev 2).

| Capability | Employee | Current supervisor | Receiving supervisor | HR Officer | HR Manager | Super Admin / configuration |
|---|---|---|---|---|---|---|
| See Staff Movement module | No | Yes (Team management) | Yes | Yes (Workforce management) | Yes | Configuration only |
| Create or edit draft | No | Own direct reports only | No (unless also current supervisor of another subject) | No (D-1) | No (D-1) | No |
| Submit or withdraw draft | No | Own drafts | No | No | No | No |
| Read request | No (D-9: completed summary only) | Own initiated | Requests naming them as receiver, from `PENDING_RECEIVING_SUPERVISOR` onward (D-2: earlier read-only?) | All submitted | All submitted | Read-only, audit |
| HR Officer authorize, return or reject | No | No | No | Yes, if not initiator, subject or receiver | No | No |
| HR Manager authorize, return or reject | No | No | No | No | Yes, if not initiator, subject, receiver or the HR Officer who authorized | No |
| Accept or decline (D-2) | No | No | Yes | No | No | No |
| Confirm resumption | No | No | Yes | No (D-6: HR fallback?) | No | No |
| Cancel before completion (D-4) | No | Own, before HR Manager authorization | No | Yes, with reason | Yes, with reason | No |
| See confidential comments | No | Own comments plus returns addressed to them | Comments from acceptance onward | Yes | Yes | Audit only |
| Receive notifications | Completion only | Return, rejection, cancellation, completion | Acceptance required, resumption due | Queue arrival, completion | Queue arrival, completion | None |
| Manage master data and permissions | No | No | No | No | No | Yes |

**Separation of duties (fail closed with 403):**
- The subject can never act on their own movement.
- The initiator cannot authorize.
- The HR Officer and HR Manager decisions must be made by **different users**.
- An HR user who is also the current or receiving supervisor cannot authorize that request.
- Admins have no implicit authority to decide.

**Scope:** HR is **group-wide** by default, because group HR sits in the Famous Holdings company while staff are in MFB and Capital. D-10 can restrict this per SBU.

---

## 6. Revised workflow state machine

New requests use `path = SUPERVISOR_TRANSFER`. Legacy requests keep their old edges and are read-only for new actions except discard and cancel.

```
DRAFT ──submit──▶ PENDING_HR_OFFICER ──authorize──▶ PENDING_HR_MANAGER ──authorize──▶ PENDING_RECEIVING_SUPERVISOR
  │                    │  │                              │  │                               │  │
  │withdraw            │  └return──▶ RETURNED ◀──return──┘  │                               │  └decline (D-2)──▶ RETURNED / REJECTED
  ▼                    └reject──▶ REJECTED ◀──reject───────┘                               │
WITHDRAWN                                                                                   accept
                                         RETURNED ──resubmit──▶ PENDING_HR_OFFICER           ▼
                                                                                   AWAITING_RESUMPTION ──confirm resumption──▶ COMPLETED
                                                                                            │   (one transaction: employee update + history)
                                     any non-terminal before COMPLETED ──cancel (D-4)──▶ CANCELLED
```

| # | Transition | Actor | Permission | Relationship | Preconditions | Result | Database changes | Notification recipients | Audit | Invalid behaviour |
|---|---|---|---|---|---|---|---|---|---|---|
| T1 | create draft | Current supervisor | none (relationship) | `subject.supervisor_id = actor.employeeId` | Subject ACTIVE or ON_LEAVE; not self; no active slot for subject | DRAFT | `sm_requests` + details (`current_supervisor_id`, `path`); slot taken | None | CREATE_DRAFT | 403 not supervisor; 409 active request exists (name the reference) |
| T2 | edit draft | Initiator | — | Initiator still the supervisor | DRAFT, revision matches | DRAFT (revision +1) | form, `savedStep` | None | EDIT | 409 stale revision; 403 |
| T3 | withdraw draft | Initiator; HR for legacy drafts (D-14) | — / `REVIEW_STAFF_MOVEMENT` | — | DRAFT or RETURNED | WITHDRAWN (terminal) | Status; slot released | None | TRANSITION with reason | 409 wrong state |
| T4 | submit | Initiator | — | **Rechecked under lock**: still supervisor | Destination department differs from current, or the supervisor changes; receiving supervisor ACTIVE, has a user account, is not the subject; department belongs to the allowed company (D-10); expected resumption date ≥ today | PENDING_HR_OFFICER | Snapshots CURRENT and PROPOSED; reference assigned | HR Officer queue (`MOVEMENT_REVIEW_REQUIRED`) | TRANSITION | 422 field errors; 403; 409 |
| T5 | HR Officer authorize | HR Officer | `REVIEW_STAFF_MOVEMENT` | Not initiator, subject or receiver | PENDING_HR_OFFICER | PENDING_HR_MANAGER | Decision (`stage_code = HR_OFFICER`) | HR Manager queue | DECISION + TRANSITION | 403 conflict of interest; 409 |
| T6 | HR Officer return | HR Officer | same | same | PENDING_HR_OFFICER; reason required | RETURNED | Decision | Initiator (`MOVEMENT_CORRECTION_REQUIRED`) | same | 422 no reason |
| T7 | HR Officer reject | HR Officer | same | same | reason required | REJECTED (terminal) | Decision; slot released | Initiator (`MOVEMENT_OUTCOME`) | same | — |
| T8 | HR Manager authorize | HR Manager | `APPROVE_STAFF_MOVEMENT` | Not initiator, subject, receiver or the T5 actor | PENDING_HR_MANAGER; T5 decision exists for this revision | PENDING_RECEIVING_SUPERVISOR | Decision (`HR_MANAGER`) | Receiving supervisor (`MOVEMENT_REVIEW_REQUIRED`) | same | 403; 409 |
| T9 | HR Manager return or reject | HR Manager | same | same | reason required | RETURNED or REJECTED | Decision | Initiator | same | — |
| T10 | resubmit | Initiator | — | Still supervisor | RETURNED | PENDING_HR_OFFICER (prior authorizations void, D-3) | form; new snapshots | HR Officer queue | TRANSITION | 403 |
| T11 | accept | Receiving supervisor | none (relationship) | `actor.employeeId = receiving_supervisor_id` | PENDING_RECEIVING_SUPERVISOR; receiver still ACTIVE | AWAITING_RESUMPTION | Decision (`RECEIVING_SUPERVISOR`); expected resumption date confirmed. **No employee write.** | Initiator and HR (`MOVEMENT_OUTCOME` "accepted", D-12); receiver (`MOVEMENT_RESUMPTION_DUE`) | same | 403; 409 |
| T12 | decline (D-2) | Receiving supervisor | — | same | reason required | RETURNED to initiator, or REJECTED (D-2) | Decision | Initiator and HR | same | — |
| T13 | confirm resumption | Receiving supervisor (D-6 fallback HR Manager) | — | same | AWAITING_RESUMPTION; actual date within the allowed window (D-5); no pending employee change request; subject ACTIVE or ON_LEAVE; target department and receiver still valid | COMPLETED | `sm_resumptions` row; `employees` updated; `users` synced; `employee_assignment_history` rows; COMPLETED snapshot; slot released. **All in one transaction.** | HR (both permissions) and employee (`MOVEMENT_COMPLETED`); initiator | RESUMPTION + EMPLOYEE_UPDATE + TRANSITION | 409 with the blocking reason; full rollback on any failure (status stays AWAITING_RESUMPTION) |
| T14 | cancel (D-4) | Per D-4 | per D-4 | — | Not terminal; reason required | CANCELLED | Slot released | Initiator, HR, receiver if already notified | TRANSITION | 403 |

`IMPLEMENTATION_FAILED` is **not used** for the new flow, because a failed completion rolls back atomically and the request stays `AWAITING_RESUMPTION`, with the error shown to the confirmer.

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
| `…-staff-movement-supervisor-transfer` | `sm_request_details`: add `current_supervisor_id INT NULL` (FK employees), `receiving_supervisor_id INT NULL` (FK employees), `expected_resumption_date DATE NULL`. Add index `(receiving_supervisor_id)` and `(current_supervisor_id)`. | Incoming and outgoing queues need indexed lookups; the form JSON alone is not queryable |
| `…-staff-movement-decision-stage-code` | `sm_approval_decisions`: add `stage_code VARCHAR(40) NULL`; change `stage_id` to NULL-able (existing FK kept) | Fixed-sequence decisions have no configurable stage row. There are 0 existing decision rows locally; check other environments first. |
| `…-staff-movement-resumptions` | New `sm_resumptions (request_id PK/FK, expected_date, actual_date NOT NULL, confirmed_by_user_id, confirmed_by_employee_id, confirmed_at, notes, created_at)`, protected from update and delete like the snapshots | Resumption record (R7) |
| `…-employee-assignment-history` | New `employee_assignment_history (id, employee_id, field VARCHAR(40), previous_value, new_value, effective_date, source VARCHAR(32), source_id, applied_by_user_id, applied_at)`, indexed `(employee_id, applied_at)` and `(source, source_id)` | Preserve previous values (R8). General table, so maintenance can write to it later. |
| *(only if D-5, D-6 or D-7 adds a terminal status)* `…-staff-movement-active-slot-terminal-v2` | Redefine the generated `active_slot` expression | Must follow the recovery procedure in the spec |

**No migration needed** for new non-terminal statuses (`VARCHAR(40)` plus the `ELSE 1` slot), or for a new notification event within the existing `STAFF_MOVEMENT` category.

**Seed and permission changes (Rev 2, with approval):**
- Add `REVIEW_STAFF_MOVEMENT` to the HR Officer job role and `APPROVE_STAFF_MOVEMENT` to the HR Manager job role, in both seed scripts. Locally, use `INSERT IGNORE`, the same pattern as the onboarding grant.
- Other environments need the same rows added.

**Existing data:**
- Drafts 874 and 875 (`EMPLOYEE_VOLUNTARY`) stay untouched.
- From Rev 2, they display as legacy drafts that cannot be submitted, and HR may discard them through an audited withdrawal (D-14).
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
4. Build the change set from the PROPOSED snapshot: `department_id`, `supervisor_id`, plus `company_id` and `job_role_id` **only if** present and approved (D-10, D-11). No other field is ever written.
5. Update `employees` with the change set.
6. Update `users.department_id` (and `job_role_id` if changed) for the mapped user.
7. Insert one `employee_assignment_history` row per changed field.
8. Insert the `sm_resumptions` row, the COMPLETED snapshot, and the `sm_audit_events` rows (RESUMPTION_CONFIRMED and EMPLOYEE_UPDATED with before and after values, without personal data beyond ids).
9. `persistMovementTransition` to `COMPLETED`, which releases the slot.
10. `notifyAfterCommit` sends the completion events.

On any error the whole transaction rolls back, and the request stays `AWAITING_RESUMPTION`. The step is idempotent: a second confirm finds `COMPLETED` and returns 409 without writing again.

**Reverse guard:** employee maintenance initiation (`employee.service.ts`) should refuse to create a change request that touches department or supervisor while the employee has a movement in `PENDING_RECEIVING_SUPERVISOR` or `AWAITING_RESUMPTION`. This is a small cross-module change in Rev 3, subject to approval.

**Payroll:**
- A department change has no payroll effect.
- A company (SBU) change after the old company's batch has run for the period causes a unique-key failure in the new company's generation. Until D-10 is decided, **block cross-company movement**.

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
| Incoming requests | Requests naming them as receiving supervisor: awaiting acceptance and awaiting resumption | Accept, Decline (D-2), Confirm resumption, View |
| Movement history | Their terminal requests, both outgoing and incoming | View |

- The **New movement** button shows only when `/staff-movement/requests/options` returns `canInitiate = true` (they have at least one active direct report). The server enforces the same rule.

**New movement wizard:** reuses `Stepper` and `Combobox`.
1. **Employee:** only their own direct reports.
2. **Destination:**
   - Department (same company unless D-10), then receiving supervisor (eligible employees, excluding the subject and the initiator).
   - Expected resumption date.
   - Optional designation, only if D-11 allows it.
3. **Reason:** reason and justification.
4. **Review:** a current versus proposed comparison (`fields.jsx` Comparison), then Save draft or Submit.

The path selector and the branch, location, grade, cost-centre, legal-entity and position fields are removed from this form.

**HR view (HR Officer and HR Manager):**

| Tab | Content |
|---|---|
| Awaiting my authorization | `PENDING_HR_OFFICER` (Officer) or `PENDING_HR_MANAGER` (Manager) |
| In progress | Authorized and awaiting acceptance or resumption |
| Completed | Completed, with the history link |
| Closed | Rejected, withdrawn, cancelled; legacy drafts (with Discard for HR, D-14) |
| Configuration | Configuration admins only: master data (workflow versions hidden, D-13) |

**Request detail (`/staff-movement/:id`):**
- Summary, current versus proposed, timeline of decisions (the actor sees comments per §5), and the action panel (`Decision.jsx`).
- A new **Confirm resumption** form: actual date (defaulting to today) and an optional note, with a confirmation dialog that explains the record will update.
- Replace "Approved. Implementation is pending." with status-specific text.

**Authorization Center:** replace the link-only tab with an inline list of the user's HR queue (reference, employee, destination, submitted, Review). The badge counts `PENDING_HR_OFFICER` or `PENDING_HR_MANAGER`. Supervisor acceptance and resumption counts join the supervisor badge.

**Employee profile:** optional (D-9). Show a read-only "Movement history" from `employee_assignment_history` after completion.

---

## 10. Notification event matrix

All events use the existing `STAFF_MOVEMENT` category, `notifyAfterCommit`, dedupe `event:recordId:revision`, and minimal messages (no reasons, comments or compensation). Read [NOTIFICATIONS.md](NOTIFICATIONS.md) before Rev 5.

| Trigger | Event | Recipients | Not sent to | Message (summary) |
|---|---|---|---|---|
| T4 submit, T10 resubmit | `MOVEMENT_REVIEW_REQUIRED` | Holders of `REVIEW_STAFF_MOVEMENT`, excluding conflicted users | Employee | "Movement ORB/SM/… awaits HR Officer authorization" |
| T5 HR Officer authorize | `MOVEMENT_REVIEW_REQUIRED` | Holders of `APPROVE_STAFF_MOVEMENT`, excluding conflicted users | Employee | "… awaits HR Manager authorization" |
| T8 HR Manager authorize | `MOVEMENT_REVIEW_REQUIRED` | Receiving supervisor | Employee | "A team member transfer awaits your acceptance" |
| T6, T9, T12 return | `MOVEMENT_CORRECTION_REQUIRED` | Initiator | Employee | "… was returned for correction" |
| T7, T9 reject; T14 cancel | `MOVEMENT_OUTCOME` | Initiator; HR; receiver if they were already notified | **Employee (changed from today)** | "… was rejected" or "… was cancelled" |
| T11 accept | `MOVEMENT_RESUMPTION_DUE` (new) | Receiving supervisor | Employee | "Confirm resumption for ORB/SM/… on or after DD/MM/YYYY" |
| T11 accept | `MOVEMENT_OUTCOME` (D-12) | Initiator, HR | Employee | "… accepted; awaiting resumption" |
| T13 completed | `MOVEMENT_COMPLETED` (new) | Employee; HR (both permissions); initiator; receiving supervisor | — | "Your transfer to {department} is complete" (employee) or "… completed" |
| Draft create, edit, withdraw | — | None | — | Deliberately excluded (internal working state) |
| Pending leave or training moved to new supervisor at T13 | `LEAVE_REVIEW` or `TRAINING_SUPERVISOR_REVIEW` re-dispatch (D-11b) | New supervisor | — | Existing messages |

**Behaviour change:** today `notify()` fails the transition with 409 when there is no recipient. Keep this for HR queues, since it catches a missing permission grant, and surface it as a clear configuration error.

**Frontend:** add the two new event types to `destination.js` (routing to `/staff-movement/:id`, and the employee's completion notice to their profile or a read-only summary, D-9).

---

## 11. Cross-module dependencies

| Module | Reads | Effect of completion | Plan |
|---|---|---|---|
| Profile and directory | `employees.department_id`, `supervisor_id` | Shows new values immediately | None |
| `/auth/me` | `isSupervisor` (live subordinates), `isHR` (employee department name) | Flips for the old and new supervisor and for HR transfers | Frontend refreshes `/me` on navigation; acceptable |
| HR dashboard guard and permissions | `users.department_id`, `users.job_role_id` | Stale without sync | Sync `users` in the same transaction (§8) |
| HR analytics and dashboards | Live `employees.department_id` | History re-attributed to the new department | Accept for now; history table allows point-in-time reports later |
| Team membership | Live `supervisor_id` | Moves immediately | None |
| Leave approvals | Live `supervisor_id` at decision time | The subject's **pending** leave moves to the new supervisor. The old supervisor gets 403, and the original notification stays with the old supervisor. | D-11b: re-dispatch `LEAVE_REVIEW`, or block completion while pending |
| Training approvals | Same, supervisor stage | Same | Same |
| Subject's own reports (if the subject is a supervisor) | Their reports' `supervisor_id` | **Unchanged**: reports still point to the moved supervisor | D-11c: keep, or require reassignment before completion |
| Employee maintenance | Full-snapshot drafts | Pending draft would revert the transfer | Block both ways (§8) |
| Staff Movement HOD and approver assignments | Live department and company | Moving an assigned HOD or approver stalls legacy requests | Warn at submit if the subject holds an active assignment |
| Payroll | Live `company_id` at generation | Department change is safe; company change can break the batch | Block cross-SBU until D-10 |
| Leave balances, loans, exits, complaints | Employee id or permissions | None | None |
| Appraisals | Stored `manager_id` and department text | Stale, not broken | Inform only |
| Notifications | Live supervisor at dispatch | Past notices are not retargeted | As above |
| Pending authorization badges | Live supervisor and permissions | Recalculated | Add the new statuses to the counts |

---

## 12. Unresolved business decisions

Each decision lists the existing behaviour, the options and **the recommendation**. Approval is needed before the phase that depends on it.

| ID | Decision | Existing behaviour | Options | Recommendation | Impact | Needed by |
|---|---|---|---|---|---|---|
| D-1 | HR initiating on a supervisor's behalf | HR_PLANNING and EXECUTIVE_DIRECTED paths | a) Never. b) HR Officer may initiate, with the supervisor recorded as current supervisor. c) Only when the supervisor is absent or exited. | **a) Never** for Rev 2. Revisit if supervisors are missing. | Simpler permissions; employees whose supervisor has left need a supervisor fix first | Rev 2 |
| D-2 | Receiving supervisor rejection | RECEIVING_HOD may RETURN or DECLINE | a) Decline returns to the initiator. b) Decline rejects (terminal). c) Decline returns to HR Manager. | **a) Return to initiator** with a mandatory reason, so they can pick another receiver | One more RETURNED source | Rev 3 |
| D-3 | Return for correction | RETURNED to the maker; material edits reset completed stages | a) Any return restarts at HR Officer. b) Resume at the returning stage. | **a) Restart at HR Officer**, because the chain is short and avoids stale authorizations | Repeat authorizations | Rev 2 |
| D-4 | Cancellation | CANCEL after APPROVED by reviewer | Who may cancel, and until when | **Initiator** before HR Manager authorization; **HR Officer or HR Manager** any time before COMPLETED; reason required | Slot release; notifications | Rev 2 |
| D-5 | Expected vs actual resumption dates | `effective_date` stored only | a) Expected date set at initiation, editable by HR and receiver. b) Actual only. | **a)** Expected at initiation (required), confirmed at acceptance; actual recorded at confirmation | Columns in §7 | Rev 3 |
| D-6 | Early or late resumption | None | Allowed window; HR fallback confirmer | **Allow actual ≥ acceptance date and ≤ today**, with no future dates. Late is allowed, with a reason if more than 14 days after expected. HR Manager may confirm if the receiver is unavailable, with a reason. | Validation rules | Rev 3 |
| D-7 | Employee fails to resume | None | a) HR cancels with reason. b) New terminal status `NOT_RESUMED`. | **a) Cancel with reason** for now; avoids a slot migration | No new terminal status | Rev 3 |
| D-8 | Reversal after completion | D3 linked reversal request | a) New movement in the opposite direction. b) Dedicated reversal action. | **a) New movement**, linked by reference in the reason; history keeps both | No extra build | Rev 3 |
| D-9 | Employee visibility | Subject sees own requests and all outcome notices | a) Completion notice only. b) Plus a read-only completed summary. | **b)** Completion notice plus a read-only movement history on the profile, with no comments | Employee API | Rev 4 |
| D-10 | Cross-SBU, branch or location moves | Same-company intake check; branch and location are optional lookups not on `employees` | a) Same SBU only. b) Allow cross-SBU, effective at a payroll-period boundary. | **a) Same SBU only** in this revision. Branch and location are not stored on employees, so they are excluded. HR scope stays group-wide. | Payroll safety | Rev 2 |
| D-11 | Fields updated on completion | None | a) Department and supervisor only. b) Plus designation (`job_role_id`) if specified. | **a)** Department and supervisor only; designation via employee maintenance | Smaller change set; no permission side effects from a job-role change | Rev 3 |
| D-11b | Pending approvals when the supervisor changes | Leave and training follow the live supervisor | a) Let them move and re-notify the new supervisor. b) Block completion while pending. | **a) Move and re-notify** | Re-dispatch hooks | Rev 3 |
| D-11c | A moved supervisor's own team | Not handled | a) Team stays with them. b) Require reassignment first. | **a) Stays**, with a warning shown at submit and to HR | Warning only | Rev 3 |
| D-12 | Initiator and HR informed at acceptance | Outcome to maker and HOD | Yes or no | **Yes** (`MOVEMENT_OUTCOME`, not to employee) | One event | Rev 5 |
| D-13 | Keep configurable workflows? | Versioned engine with five mandatory stages | a) Freeze and hide. b) Remove. c) Rebuild as configurable fixed stages. | **a) Freeze and hide.** Keep tables and data for history; no destructive change. Approver assignments are not required (permission queues). | Less UI; tests kept | Rev 2 |
| D-14 | Existing legacy drafts | Two `EMPLOYEE_VOLUNTARY` drafts locally, holding slots | a) Leave; HR may discard (audited). b) Auto-withdraw by migration. | **a)** Show as legacy, not submittable; HR discards with a recorded reason. Never delete or convert. | Two employees blocked until discarded | Rev 2 |
| D-15 | Multiple active requests | One active per employee (database enforced) | Keep or relax | **Keep one** active per employee | None | — |
| D-16 | Movement letters | D5: protected letters, not built | a) Out of scope. b) Build now. | **a) Out of scope** for Rev 2–6; record for later | None now | — |

---

## 13. Phased implementation plan

Each phase ends with a checkpoint: a report to the product owner, a commit message and Git Bash commands per repository (the user commits), and the go-ahead for the next phase. Any migration or permission grant is run only with explicit approval.

| Phase | Scope | Depends on | Checkpoint |
|---|---|---|---|
| **Rev 2: Backend permissions, initiation and authorization** | Migrations (supervisor columns, decision stage code); status additions; `SUPERVISOR_TRANSFER` path; supervisor initiator validation at create and submit; legacy paths rejected for new drafts; legacy drafts read-only plus HR discard; HR Officer and HR Manager permission queues (group-wide) with separation of duties; return, reject and cancel rules; `/options` `canInitiate` and own-team list; read scoping (no employee views); permission grants in seeds and local database; focused and MySQL tests | Approval of this plan and of D-1, D-3, D-4, D-10, D-13, D-14 | `npm test`, `tsc`, API exercise with personas; report |
| **Rev 3: Acceptance, resumption and automatic update** | Receiving supervisor accept and decline; `sm_resumptions` and `employee_assignment_history` migrations; `applyMovement` transaction with readiness checks, `users` sync and history; maintenance guard both ways; leave and training re-notify; real-MySQL rollback and concurrency tests (double confirm, competing maintenance) | Rev 2; D-2, D-5, D-6, D-7, D-8, D-11 | Tests prove atomic rollback and history; report |
| **Rev 4: Frontend** | Supervisor tabs, wizard, HR tabs, detail and resumption form, Authorization Center inline list, legacy draft banner, turn on the supervisor navigation flag, access-denied for employees, optional profile history (D-9); `DESIGN.md` compliance; lint and build | Rev 3; D-9 | **Live browser** run against the real frontend, backend and MySQL for every persona; desktop and mobile; console and network clean |
| **Rev 5: Notifications** | `MOVEMENT_RESUMPTION_DUE` and `MOVEMENT_COMPLETED` events; remove employee stage notices; recipients, exclusions and dedupe; `destination.js` routes; preferences | Rev 3, Rev 4; D-12 | Notification tests; live check of each recipient's bell |
| **Rev 6: Regression and acceptance** | Full regression of leave, training, payroll, dashboard and employee maintenance with completed movements; rewrite the old FE browser tests; update docs; product-owner acceptance | Rev 2–5 | Separate results: backend, frontend, mocked browser, live browser and product-owner acceptance |

---

## 14. Acceptance criteria

1. An ordinary employee cannot see the module, and every create or action API returns 403 for them.
2. A supervisor can create a draft only for a current direct report. Any other subject returns 403. The draft survives refresh. Submit rechecks the relationship.
3. A second active request for the same employee returns 409 with the existing reference.
4. A submitted request reaches only HR Officers. The HR Officer who authorizes cannot also authorize as HR Manager. The initiator, subject and receiver cannot authorize.
5. The HR Manager step cannot be skipped by any API call, including by an admin.
6. Acceptance sets `AWAITING_RESUMPTION` and leaves `employees.department_id` and `supervisor_id` **unchanged** (verified in the database).
7. Resumption confirmation records the actual date, confirmer and timestamp. It updates department and supervisor, syncs `users`, writes history rows and sets `COMPLETED`, all in one transaction. An injected failure leaves everything unchanged.
8. Confirmation is blocked with a clear message when the employee has a pending maintenance change request or the CURRENT snapshot no longer matches.
9. The employee receives only the completion notification. HR and the initiator receive theirs. Confidential comments are never returned to the employee.
10. Legacy drafts are visible, not submittable, discardable by HR with a reason, and never deleted.
11. All transitions appear in `sm_audit_events` with actor and time.
12. After completion: the new supervisor sees the employee on their team, and pending leave and training follow D-11b. Payroll, loans and leave balances are unaffected for same-SBU moves.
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
  - Revision races (double authorize, double confirm).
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
- Run the real frontend (5173), backend (3000) and `orbit360_dev`, signing in through the UI as each persona:
  - The test supervisor (initiator, with 4 reports).
  - The test HR Officer.
  - The test HR Manager.
  - A receiving supervisor in another department of the same SBU. This needs one **synthetic** fixture employee with a user account, created with approval and removed afterwards.
  - An ordinary employee (negative checks).
- **Journeys:**
  - Draft, then submit.
  - HR Officer authorize, then HR Manager authorize.
  - Accept, then confirm resumption.
  - Profile, team and directory show the new values after refresh.
  - Return, decline and cancel.
  - Employee access denied.
  - Notifications in each bell.
- Check desktop and mobile layouts, console errors and failed network requests on each run.
- Note that the test HR Manager supervises the test HR Officer. Use this to verify the conflict-of-interest refusal.

**Reporting:** report backend automated, frontend automated, mocked browser, live browser and product-owner acceptance **separately**, with blockers and pending journeys recorded.
