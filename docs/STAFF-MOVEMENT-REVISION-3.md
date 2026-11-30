# Staff Movement Revision 3: acceptance, resumption, automatic reassignment and payroll safety

**Branch:** `amelia/phase-2` (backend). **Prepared:** 30 Nov 2026. **Status:** implemented and verified on local MySQL (§13). Staff Movement is **not complete** (frontend, notification delivery and regression remain).

Baseline: [revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) (D1–D26 in §12), [specification](STAFF-MOVEMENT-SPEC.md), [Revision 2](STAFF-MOVEMENT-REVISION-2.md). Handover: [STAFF-MOVEMENT-CODEX-HANDOVER.md](STAFF-MOVEMENT-CODEX-HANDOVER.md).

## 1. Approved requirements in scope

| Decision | Revision 3 behaviour |
|---|---|
| D2 | Receiving supervisor `DECLINE` (reason required) → `RETURNED` to the initiator; resubmission restarts at HR Officer in a new cycle |
| D5 | Expected date (`sm_requests.effective_date`), actual date and UTC confirmation timestamp (`sm_resumptions`) are separate |
| D6 | Early resumption needs an HR authorization of the revised date (`AUTHORIZE_RESUMPTION_DATE`); late resumption needs a reason |
| D7 | In-scope HR Manager may `CANCEL` from `AWAITING_RESUMPTION` with a reason |
| D8 | Completed requests are immutable; reversal is a new request through the full chain (no shortcut) |
| D11 | Completion updates department, reporting supervisor, SBU (cross-SBU) and `users.department_id` in one transaction |
| D12 | Acceptance event contract: initiator and in-scope HR |
| D17 | Supervisor-dependent approvals follow the live reporting line (verified); reassignment event contract for Revision 5 |
| D18 | Completion is blocked while the subject has active direct reports |
| D19 | Amendment guard re-checked inside completion |
| D21 | Receiving supervisor eligibility (§4) re-checked at options, draft save, submit, both HR authorizations, acceptance and completion |
| D22–D26 | Payroll-safe cross-SBU completion (§5) |

## 2. Infrastructure reused
Revision 2 request, detail, snapshot, decision (`stage_code`, `approval_cycle`, `evidence`), audit and HR scope tables; `persistMovementTransition` compare-and-swap; `access()` single permission function; `resolveDestination`; amendment guards; `identity()`; `job_role_permissions`; payroll batch and payroll tables. No new approval stage is introduced: payroll readiness is captured in the HR Manager authorization decision.

## 3. SBU architecture findings

| Association | Authoritative source | Notes |
|---|---|---|
| SBU | `companies` | The employee validator calls it "SBU (Company)". Company has only `name`, `description`: no legal-employer or statutory attributes (D23: not assumed identical). |
| Department → SBU | `departments.company_id` | Names unique per company |
| Employee → SBU, department | `employees.company_id`, `employees.department_id` | Not cross-checked by Employee Management; Staff Movement validates |
| Supervisor | `employees.supervisor_id` (self FK) | No department or SBU constraint on the supervisor |
| User account | `users.department_id`, `users.job_role_id` (no company), linked to the employee by email | Permissions and the HR dashboard read the user row |
| Group HR | `job_role_permissions` + `sm_hr_scopes` (Revision 2) | Explicit scope; no implicit group access |
| Employee Management SBU change | `approveMaintenance` copies the full draft onto `employees` (including `company_id`) and syncs `users` | Revision 3 adds the payroll transfer guard and assignment history there (§6) |
| Dependants | Payroll (live `company_id`), dashboards and reports (live department), leave and training approvals (live supervisor), `/auth/me` | §8 |

## 4. Receiving supervisor eligibility (D21)

**Finding:** the system has no supervisor flag. `/auth/me isSupervisor` means "has at least one direct report". Job titles are free text and must not be hard-coded. Job-role permissions are admin-managed strings already used for every capability.

**Rule (smallest compatible mechanism):** an employee is an eligible receiving supervisor when all hold:
- employee status ACTIVE, with exactly one ACTIVE user account (exact email);
- **authoritative supervisory eligibility:** the user's job role holds the new permission **`SUPERVISE_EMPLOYEES`**, **or** the employee already has at least one ACTIVE/ON_LEAVE direct report (an approved reporting line);
- belongs to the destination SBU and department; is not the subject or the initiator; no circular reporting line.

The permission route supports newly appointed supervisors without reports; it is granted per job role through the existing job-role permission administration. No migration is needed. Seeds do not grant it to existing roles (local fixtures do).

## 5. Payroll audit and safe cross-SBU design (D22–D26)

### Findings
| Question | Finding |
|---|---|
| Eligibility | `generateBatch` selects `employees` with status ACTIVE/ON_LEAVE and `company_id` = batch company, at generation time |
| Batches | `payroll_batches` unique (`pay_period`, `company_id`); statuses PENDING_APPROVAL, APPROVED, REJECTED, CANCELLED, override states |
| Independence | Batches are per company; approve and reject act by `batch_id` |
| Periods | `pay_period` `YYYY-MM` (monthly) |
| Historical ownership | Each `payrolls` row stamps the batch `company_id`; it is never rewritten |
| Uniqueness | `payrolls` unique (`employee_id`, `pay_period`) **across companies** |
| Payslips | `getByEmployee` reads by `employee_id` and APPROVED status, so history stays visible after a transfer |
| Deductions, loans | From the employee's own salary fields, global pension rate, `nhf_applicable` and the employee's active loans; repayments stamp the batch company. Unaffected by SBU |
| Employee Management SBU change | Changes `company_id` immediately; future eligibility follows automatically, but nothing protected the period boundary |
| **Root cause of the Revision 2 unique-key risk** | If SBU A already generated period P for the employee and the employee then moves to SBU B, B's generation for P selects the employee and the insert violates (`employee_id`, `pay_period`), rolling back **B's whole batch**. B's payroll therefore depended on A (breaks D25). |
| Concurrency | Generation reads employees without locks; inserting a payroll row takes a shared FK lock on the employee row |

### Small compatible correction (implemented)
1. **Generation independence (D25):** `activeEmployeesCompensation` excludes employees who already have a payroll row for the same period in **another** company. The unique-key failure cannot occur, duplicates are impossible, and each SBU's batch is independent. Same-company overwrite is unchanged (its rows are deleted first).
2. **Eligibility stays derived (D26):** no membership list. The authoritative `employees.company_id` decides future eligibility.
3. **Shared transfer guard** `assertPayrollSafeTransfer(employeeId, fromCompanyId, toCompanyId, period)` in the payroll feature. With `P` = the first period the destination pays:
   - no payroll row exists for the employee for any period ≥ P (else the origin already paid P: duplicate risk);
   - the destination has no batch for any period ≥ P that is not REJECTED or CANCELLED (else the employee would be missed in an existing destination batch);
   - if the employee has any payroll history, a row for P−1 exists (the origin has settled the last period: no missed pay).

   Locking reads serialize it with concurrent generation.
4. **Staff Movement (D22, D24):** for cross-SBU requests, the HR Manager's `AUTHORIZE` requires `payrollReadiness: { confirmed: true, payrollPeriod: 'YYYY-MM' }` (period ≥ current Lagos period) plus optional notes. It is stored in that decision's `evidence` with origin and destination SBU ids (audited, tied to the approval cycle). A return, decline or resubmission starts a new cycle, so an old confirmation is never reused. At completion the system requires a current-cycle confirmation whose origin and destination match the live request, **and** re-runs the transfer guard; HR confirmation cannot override a detected conflict. Completion therefore waits until the origin has paid through P−1.
5. **Employee Management (D26):** `approveMaintenance` runs the same guard when the draft changes `company_id`, with P = the period after the employee's latest payroll row (or the current period if none). It also records assignment history.
6. **No proration or mid-period split.** The origin pays through P−1, the destination from P, independent of the resumption day.

**Residual limitations:** the generation race is resolved by the shared SBU lock (§14). Legal-employer and statutory differences between SBUs are not modelled (D23). The existing batch uniqueness on (`pay_period`, `company_id`) interacts with overwrite (pre-existing behaviour, unchanged).

## 6. Backend changes

| Area | Change |
|---|---|
| `staff-movement.foundation.ts` | `AWAITING_RESUMPTION`; edges handoff → AWAITING_RESUMPTION / RETURNED / CANCELLED; AWAITING_RESUMPTION → COMPLETED / CANCELLED |
| `staff-movement.intake.ts` | D21 eligibility in `resolveDestination` |
| `staff-movement.requests.ts` | Actions `ACCEPT`, `DECLINE`, `AUTHORIZE_RESUMPTION_DATE`, `CONFIRM_RESUMPTION`; payroll readiness on HR Manager authorization; receiver revalidation at HR stages |
| `staff-movement.completion.ts` (new) | Readiness checks and the transactional reassignment |
| `staff-movement.events.ts` (new) | Event names and recipient resolution contract (no dispatch until Revision 5) |
| `staff-movement.transitions.ts` | Same-status audited commands (`AUTHORIZE_RESUMPTION_DATE`) |
| `employee/employee-assignment.ts` (new) | Assignment history model and writer, shared by Staff Movement and Employee Management |
| `payroll/payroll-transfer.guard.ts` (new), `employee.repository.ts` | Transfer guard; generation exclusion |
| `employee.service.ts` | Payroll guard and history on SBU, department or supervisor changes; lock order |
| `permissions/index.ts` | `SUPERVISE_EMPLOYEES` |

## 7. Migrations
- `20261130100000-staff-movement-resumptions.cjs`: `sm_resumptions (request_id PK/FK, expected_date, actual_date, confirmed_by_user_id, confirmed_by_employee_id, confirmed_at UTC, late_reason, date_authorization_id FK sm_approval_decisions NULL, payroll_period NULL, created_at)`.
- `20261130101000-employee-assignment-history.cjs`: `employee_assignment_history (id, employee_id, previous/new company_id, previous/new department_id, previous/new supervisor_id, effective_date, applied_at, source, source_id, source_reference, applied_by_user_id)` with indexes on (`employee_id`, `applied_at`) and (`source`, `source_id`).

Both are additive, protected from update and delete by model hooks, and have `down` limited to their own tables (refusing when rows exist).

## 8. Transitions and completion

| Action | From → To | Actor | Rules |
|---|---|---|---|
| `ACCEPT` | PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE → AWAITING_RESUMPTION | Designated receiving supervisor | Still eligible (D21); no employee write |
| `DECLINE` | same → RETURNED | same | Reason required; decision `RECEIVING_SUPERVISOR` |
| `AUTHORIZE_RESUMPTION_DATE` | AWAITING_RESUMPTION (same status) | In-scope HR Officer or HR Manager, not conflicted | `revisedResumptionDate` earlier than the expected date, not in the future relative to today; reason required; decision `RESUMPTION_DATE` with original and revised dates |
| `CONFIRM_RESUMPTION` | AWAITING_RESUMPTION → COMPLETED | Designated receiving supervisor | `actualResumptionDate` ≤ today and ≥ acceptance date; early requires a current-cycle authorization equal to the actual date; late requires `comments` |
| `CANCEL` | AWAITING_RESUMPTION → CANCELLED | In-scope HR Manager (D7) | Reason required |

**Completion transaction** (`completeMovement`), one transaction, lock order request → employee → user → payroll reads:
1. Request locked `FOR UPDATE`, status and revision verified, actor is the designated receiver.
2. Subject employee locked `FOR UPDATE`; live company, department and supervisor equal the current-cycle source snapshot; status ACTIVE or ON_LEAVE.
3. Receiver still eligible (D21) for the destination; destination department still in the destination SBU.
4. No pending amendment (D19); no active direct reports (D18).
5. Early or late rules (D6).
6. Cross-SBU: current-cycle payroll readiness matches; `assertPayrollSafeTransfer` passes.
7. Update `employees` (`department_id`, `supervisor_id`, `company_id` when cross-SBU) with silent timestamps unchanged elsewhere; update `users.department_id` for the single mapped account.
8. Insert `employee_assignment_history`, `sm_resumptions`, the `COMPLETED` snapshot and audit events.
9. `persistMovementTransition` → COMPLETED (releases the slot).

Any failure rolls back everything, and the request stays AWAITING_RESUMPTION. Repeat or concurrent confirmations fail on the revision compare-and-swap (409). The `sm_resumptions` primary key also prevents a second record.

## 9. Cross-module dependencies (D17, D18, D19)
- Leave and training supervisor approvals, and the pending-authorization supervisor badge, read the **live** `employees.supervisor_id`, so pending items move to the new supervisor at completion and the old supervisor loses authority immediately. Decided items keep their stored approver. No reassignment records are needed. Notifications already sent cannot authorize anything: each decision re-checks the live relationship.
- D18 is enforced in completion. The team must be reassigned first through Employee Management (maker-checker).
- D19 is checked both ways. All paths lock request rows before the employee row.

## 10. Notification contracts (dispatch in Revision 5)
`staff-movement.events.ts` defines event names, payloads (ids, revision, SBU and department ids only) and recipient resolution with explicit HR scope. Each transition audit row records the event name. See the handover §7 for the full matrix.

## 11. Security and concurrency safeguards
Same `access()` for every read and action; 404 for unreadable requests; designated receiver only for accept, decline and confirm; HR date authorization needs scope over both SBUs and no conflict; payroll readiness cannot override the guard; all writes in one transaction with compare-and-swap; consistent lock order; protected history tables.

## 12. Tests and acceptance criteria
Receiving supervisor, resumption, reassignment, payroll, cross-module and Employee Management cases as listed in the Revision 3 brief, on local MySQL with synthetic fixtures; live API run through `/api/auth/login`. Results are in §13.

## 13. Implementation and verification record (30 Nov 2026)

**Status:** Revision 3 backend implemented and verified on local `orbit360_dev`. Same-SBU and payroll-safe cross-SBU completion work end to end. **Not complete:** frontend (Revision 4), notification delivery (Revision 5), regression and product-owner acceptance (Revision 6). No browser acceptance is claimed.

### Migrations
Applied by name. Verified: `sm_resumptions` has 11 columns and `employee_assignment_history` has 16 columns. The unrelated pending migrations were not run. Legacy drafts 874 and 875 are unchanged.

### Tests

| Suite | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `staff-movement.completion.test.ts` (new, real MySQL) | 6/6 pass: eligibility; accept and decline; early, late and distinct dates; failure to resume, D18, stale source, D19, injected rollback, concurrent confirmation; cross-SBU payroll (independent generation, history ownership, payslips, duplicate, destination and origin guards, same-SBU unaffected, Employee Management guard and history); scoped recipients |
| `staff-movement.revised.test.ts` | 10/10. Fixtures updated: receivers hold `SUPERVISE_EMPLOYEES` (D21); cross-SBU HR Manager authorization supplies payroll readiness (D24) |
| `staff-movement.database.test.ts` | 3/3 (table count 21 with `sm_resumptions`) |
| Full `npm test` | **209/209 pass**; after the closeout: **210/210** (adds the both-order concurrency test; `staff-movement.completion.test.ts` 7/7) |
| Swagger validation | Valid |
| `git diff --check` and new-file whitespace | Pass |

### Live API verification
Ran `npm run seed:staff-movement:fixtures`, then signed in through `POST /api/auth/login` against the running backend (port 3000) with local MySQL. **27/27 checks passed**:
- the eligible receiver options;
- the ordinary employee rejected as receiver;
- same-SBU and cross-SBU flows (draft, submit, HR Officer, HR Manager with payroll readiness, refused early confirmation, refused unrelated acceptance, acceptance without employee change, completion);
- persisted employee, user, assignment history and resumption rows;
- the receiver detail view without notes;
- one-sided HR scope refused;
- the D18 block, subject visibility, HR Manager cancellation;
- no notifications.

Then `--remove`. Verified: no fixture users, companies, roles, history, resumptions or scopes remain.

### Findings and limitations
- Pre-existing: `payroll_batches` unique (`pay_period`, `company_id`) prevents regenerating a rejected or cancelled period for an SBU. Recorded in the backlog, not changed.
- Generation race: resolved in the closeout (§14).
- Legal-employer and statutory differences between SBUs are not modelled (D23).
- The designation (`job_role_id`) is unchanged by a cross-department move (D11).
- Lint: no formatting errors; several new and existing functions exceed the complexity threshold (a refactor is recorded in the backlog).
- No local real accounts were granted permissions or scope; synthetic fixtures are used instead.

## 14. Closeout corrections (30 Nov 2026)

### Payroll concurrency (resolved)
**Finding:** payroll generation read employees without locks. An origin-SBU generation that selected an employee just before a cross-SBU completion committed could still insert that employee's row for the destination's effective period P. The unique index prevented a second payment, but SBU ownership was wrong.

**Correction:** a shared serialization point, `lockPayrollCompanies` in `payroll-transfer.guard.ts`, locks the `companies` rows (`SELECT … FOR UPDATE`, ascending id):
- `PayrollService.generateBatch` locks its SBU as the first statement of its transaction, before any employee read.
- Cross-SBU completion locks the origin and destination SBUs after the request row and before the employee row.
- An Employee Management approval that changes `company_id` locks both SBUs from the `assertNoSubmittedMovement` hook, after the movement read and before the employee lock. It then verifies that the locked SBUs still match.
- Lock order everywhere: Staff Movement request rows → SBU rows → employee row. Same-SBU completions take no SBU lock.

**Result:**
- **Generation first:** completion waits, then sees the period already paid and is refused (409 "Payroll for P already includes this employee…"). Nothing is reassigned.
- **Completion first:** generation waits. Its employee read happens after the commit, so the origin excludes the employee and the destination includes them.

No duplicate payment, missed payment, wrong ownership or partial reassignment is possible through these paths. No restructuring or migration was needed.

**Verified:** `staff-movement.completion.test.ts` "serialize in both orders" uses gates to force each order on real MySQL. The test asserts that the second operation is still blocked while the first holds the lock, and checks the final payroll rows: origin through P, destination from P+1. It also checks employee SBU and history.

### Local permissions (approved)
`npm run seed:staff-movement:test-access` (with `-- --remove` to revoke) applies these, and is idempotent:
- the seed role mapping (HR Officer role → `REVIEW_STAFF_MOVEMENT`, HR Manager role → `APPROVE_STAFF_MOVEMENT`, supervisor role "Head - Customer Care" → `SUPERVISE_EMPLOYEES`);
- explicit per-SBU scope rows (not group-wide) for `test-hr@gmail.com` (HR Officer) and `test-hr-manager@gmail.com` (HR Manager), audited.

Ordinary roles get nothing. The seed admin accounts that share those job roles receive the permission but no scope (D20), so they have no Staff Movement access. Both seed scripts now also grant `SUPERVISE_EMPLOYEES` to the supervisor role.

### Ownership of the remaining revisions
- Revision 4 (frontend): **Codex**
- Revision 5 (notifications, alongside Notification Center completion): **Claude Code**
- Revision 6 (regression and acceptance): **Codex**

### Remaining limitations
- Legal-employer and statutory reporting differences between SBUs (D23) must be confirmed before production cross-SBU payroll transfers.
- Payroll regeneration for rejected or cancelled batches is blocked by the pre-existing batch uniqueness.
- Staff Movement code complexity needs a refactor.

All three are in the backlog.
