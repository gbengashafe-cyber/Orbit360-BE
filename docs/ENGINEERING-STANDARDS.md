# Orbit360 engineering standards

**Status:** G1 engineering baseline, 15 December 2026. These standards apply to both repositories. They document expectations; G1 does not add enforcement scripts, CI, GitHub policy or application changes.

## 1. How to read this document

Every rule is classified as one of:

- **Established:** required now by approved behavior, existing contracts or security practice.
- **Technical debt:** known deviation or missing evidence; do not copy it into new work.
- **Proposed:** suitable for G2/G3 automation but not enforced yet.
- **Awaiting approval:** a product, ownership or infrastructure decision is still required.

When these standards conflict with an approved feature specification, stop and identify the conflict. Do not silently reinterpret an accepted workflow.

## 2. Scope and module boundaries

### Established

- Read only task-relevant authoritative documents and inspect the implementation before changing it.
- Keep feature work inside its owned module and reuse shared authentication, permission, notification, response, date, API-client and design-system infrastructure.
- Routes/controllers remain thin; services own policy and workflows; repositories/models own persistence.
- Cross-module behavior uses an explicit shared contract. Do not introduce a competing assignment store, permission system, notification path, API client or UI system.
- Avoid unrelated refactoring. Separate structural cleanup, UI styling and business-logic changes when practical.
- Export only APIs used outside a module; keep internal helpers private.

### Technical debt

- Some modules predate the current boundaries, and Staff Movement contains documented complexity hotspots.
- Authentication and authorization coverage is inconsistent in older modules.

### G2 candidate

Add dependency/boundary checks for prohibited imports, direct page-level HTTP clients, duplicate organizational-scope models and unmounted/unauthenticated routers. Human review remains necessary for whether a dependency is architecturally appropriate.

## 3. Authentication, authorization and identity

### Established

- Every non-public backend route authenticates explicitly before accessing protected data.
- Feature permission answers **what** an actor may do; ownership, relationship and organizational coverage answer **where/on whose record** it may be done. Both are required.
- `users.employee_id` is the authoritative employee identity. Missing, invalid or inactive required identity fails closed. Email is not an authorization fallback.
- Use persisted record fields for ownership and organizational checks; do not trust client-supplied actor, employee, company or workflow-state identifiers.
- List queries, counts, detail reads, mutations, exports and notification recipients use equivalent record-level scope.
- Account eligibility, workflow stage and maker/checker separation are checked at action time.
- Frontend route guards and hidden controls are usability only; the API is authoritative.
- Sensitive out-of-scope records should use the approved non-enumerating behavior when specified.

### Technical debt / blockers

- Performance/Appraisal authentication and record-level authorization remain a release blocker owned by Gbenga.
- Shared HR organizational authorization is paused. D2 and dedicated database isolation are unresolved; unrestricted all-SBU behavior must fail closed.
- Some existing consumers still resolve employees by email and require separately owned remediation.

### G2 candidate

Inventory mounted routes and flag missing authentication/permission middleware; add negative security tests for anonymous, cross-record, wrong-role, wrong-SBU and maker/checker cases. Human approval is required for each feature's access matrix and `403` versus `404` behavior.

## 4. Workflow and notification integrity

### Established

- State transitions validate the persisted current state and actor eligibility inside the transaction.
- Use row locks or equivalent serialization for competing decisions, uniqueness or cross-record completion.
- Audit actor, action, before/after state, time and reason where the workflow requires evidence.
- Notification delivery follows committed state; after-commit dispatch is preferred for state-change events.
- Recipient eligibility matches the corresponding action's permission, scope, stage, relationship and maker/checker constraints.
- Dedupe keys identify one business occurrence without suppressing a later legitimate recurrence.
- New notification categories, recipients or reliability guarantees require an approved contract.

### G2 candidate

Add transition-table tests, concurrency tests, recipient/action parity tests and checks that notification dispatch is not performed before commit. Human review remains required for wording, privacy and recipient policy.

## 5. API and paired-repository compatibility

### Established

- Validate params, queries and bodies before business logic, using existing Zod conventions.
- Preserve the standard success/error envelope and documented status semantics.
- Frontend calls go through `src/api/apiClient.js` and feature services.
- Contract changes include backend tests, frontend caller updates and a paired compatibility check.
- Filters may narrow server-authorized scope but never broaden it.
- Dates and enums have one documented representation; UI dates use Africa/Lagos rules from `DESIGN.md`.
- Do not remove or rename an active endpoint without a compatibility or migration plan.

### Technical debt

- Endpoint-by-endpoint contract inventory is incomplete.
- Some older callers and routes use inconsistent naming or response assumptions.

### G2 candidate

Generate/compare mounted-route and frontend-call inventories, validate Swagger syntax and add contract fixtures for critical endpoints. Human review is required for backward compatibility and product-visible semantics.

## 6. Migrations, data preservation and fixtures

### Established

- Never modify a migration that may already be applied; use a new forward-only migration.
- Inspect `SequelizeMeta`, dependencies, schema state and rollback behavior before migration operations.
- Back up and certify the exact database before destructive or risky reconciliation. Any dump error means backup failure regardless of exit code.
- Stop writers before guarded restoration; verify preconditions and expected zero-row conditions; stop on unexpected state.
- Preserve accounts, permissions, unrelated migrations and business records.
- Fixtures are local/disposable, uniquely owned and fail closed outside the intended database.
- Cleanup uses exact IDs or owned identifiers and runs after success or failure. Never broadly delete matching business data or manual acceptance history.
- Record what was applied, where, with what result; local migration success is not deployment proof.

### Technical debt / blockers

- A complete migration-only fresh bootstrap is not verified.
- Non-local migration ledgers and organizational grants are unknown.

### G2 candidate

Add applied-file integrity checks, duplicate timestamp/name checks, migration ordering checks, suspicious/destructive `down` review flags, fixture environment guards and disposable upgrade/bootstrap tests. Backup adequacy and production execution remain human/operator responsibilities.

## 7. Frontend, design, accessibility and responsiveness

### Established

- `Orbit360-FE/DESIGN.md` is the sole design-system authority.
- Reuse `src/components/ui`, `src/components/system`, tokens and formatting helpers.
- New reusable patterns extend the design system; pages do not create independent visual systems.
- Preserve semantic markup, keyboard access, visible focus, labels, accessible names, status meaning beyond color and appropriate announcements.
- Verify loading, empty, error, validation, success, denied and long-content states.
- Verify supported desktop/tablet/mobile widths and prevent horizontal overflow.
- Design-system completion and product UX acceptance are separate claims.

### Technical debt

- Many legacy screens remain partially aligned with the design system.
- Comprehensive product-wide accessibility and responsive acceptance is incomplete.

### G2 candidate

Lint prohibited color/shadow/gradient patterns, raw page-level colors, local status-color maps and direct native date/file patterns. Add automated accessibility smoke checks and responsive screenshot coverage. Human product/design review remains mandatory for hierarchy, usability, copy and perceived performance.

## 8. Testing and verification

### Established

- Test the smallest relevant unit, then feature integration/security, then the appropriate full regression.
- User-facing or workflow changes require live verification through the rendered frontend against the actual backend and MySQL, using isolated Microsoft Edge profiles and owned fixtures.
- Direct API tests and mocked browser tests are separate evidence, not substitutes for live browser verification.
- Report automated backend, frontend, mocked browser, live browser, responsive/accessibility and product acceptance results separately.
- A build proves compilation/bundling only. A passing test does not prove untested workflows.
- Record exact commands, counts, failures, inherited baselines, environment and cleanup.

The authoritative test policy is [REGRESSION-TEST-PLAN.md](REGRESSION-TEST-PLAN.md); current case status remains in [FULL-REGRESSION-TEST-PLAN.md](FULL-REGRESSION-TEST-PLAN.md).

## 9. Product acceptance, ownership and integration

### Established

- Preserve developer/module ownership. Review or integration authority does not authorize implementing another developer's module.
- Do not reopen accepted features without a verified defect, dependency or approved improvement.
- Keep technical verification, product acceptance, central integration, staging acceptance and production readiness distinct.
- Update the canonical backlog with status, evidence, blockers, decisions and ownership.
- Shared HR authorization remains paused under lead-developer coordination; do not adopt the review branch.

### Awaiting approval

- Permanent central integration branch and merge policy.
- CODEOWNERS, required reviewers, branch protection and release authority.
- Staging topology and dedicated-database isolation.

## 10. Safe Git and change control

### Established

- Inspect branch, checkpoint and working tree before work.
- Preserve unrelated changes and stop on overlapping ownership or unexpected generated files.
- Do not rewrite shared history or modify applied migrations.
- Agents do not stage, commit, push, merge or deploy unless the developer explicitly authorizes that action.
- Use narrow diffs and report exact `git status --short` at closeout.
- G1 adds documentation only. Enforcement scripts are G2, GitHub Actions G3, and repository controls G4.

## 11. Credentials and evidence

### Established

- Never hardcode, print, log, paste into chat or store passwords, tokens, cookies, API keys or private keys.
- Use existing environment/configuration loading and least-privilege application accounts.
- Use an authorized administrator interactively for backup/restore operations; do not expand application-account privileges.
- Redact secrets from logs, screenshots and fixtures.
- Claims must be evidence-based and scoped: identify what was inspected or executed and what remains unverified.

## 12. G2 automation candidates versus human review

| Candidate | Automatable in G2 | Human review still required |
| --- | --- | --- |
| Module/import boundaries | Path/import rules and duplicate infrastructure patterns | Correct ownership and contract design |
| Route security | Mounted-route inventory and missing middleware flags | Feature access matrix and privacy response |
| Authorization regression | Standard anonymous/cross-record test harness | Business eligibility and exceptional access |
| API compatibility | Route/caller inventory and selected schema checks | Compatibility decisions and product semantics |
| Migration integrity | Applied-file hash manifest, names/order, disposable upgrade | Backup approval, data reconciliation, production run |
| Fixture safety | Local DB guards and cleanup ownership assertions | Approval to remove retained/manual records |
| Design compliance | Prohibited class/pattern lint and a11y smoke | Visual hierarchy, copy and workflow usability |
| Regression orchestration | Repeatable command runner and evidence summary | Product acceptance and risk-based scope |
| Documentation | Required links/status fields and stale-reference checks | Accuracy of decisions, ownership and completion claims |

G2 must not encode unresolved D2, shared-authorization ownership, product workflows or GitHub policy as if already approved.
