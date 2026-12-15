# Orbit360 integration strategy

**Status:** G1 integration baseline, 15 December 2026. This document defines the controlled path from developer work to paired integration. It does not merge, deploy or approve a central-branch policy.

## 1. Goals

Integration must preserve:

- approved workflows and module ownership;
- authentication, authorization and record-level boundaries;
- frontend/backend/API compatibility;
- migration history and existing data;
- verified feature status and documented technical debt; and
- a recoverable path when a candidate is rejected.

`docs/PROJECT-TODO.md` remains the canonical cross-repository roadmap. Feature specifications remain authoritative for product decisions. This strategy governs how compatible work is combined; it does not replace those sources.

## 2. Current branch context

- Amelia's verified development branches are `amelia/phase-2` in both repositories.
- `famous-orbit360` is a proposed central integration branch, not an approved permanent policy.
- Shared authorization review work is preserved on `review/shared-hr-authorization` at backend `0953f3e` and frontend `1954314`.
- The preserved shared-authorization work is incomplete, unapproved and not live-browser verified. It must not be adopted while lead-developer coordination is pending.

Branch names do not establish acceptance. Record exact commits for every candidate pair.

## 3. Ownership model

- The module owner implements and verifies feature behavior.
- Amelia coordinates product/design review, cross-module compatibility and integration evidence for her assigned workstreams.
- The lead developer coordinates the shared HR organizational-authorization foundation.
- Gbenga retains Performance, KPI, Appraisal and Disciplinary Action ownership.
- Recruitment and User Management remain with their assigned developers.
- Repository owners approve GitHub governance, protected branches and production release.

An integrator may reconcile compatible boundaries and report defects but must not silently redesign another owner's workflow or mark it accepted.

## 4. Candidate intake

Before integration work:

1. Confirm both repository branches, commits and working-tree state.
2. Record the feature owner, approved specification and intended paired FE/BE checkpoints.
3. Identify migrations, permissions, seed/grant changes, environment variables and external dependencies.
4. Identify API, workflow, notification, authorization and design-system impact.
5. Reconcile known technical debt and open decisions from the backlog.
6. Stop if the candidate rewrites an applied migration, conflicts with unresolved architecture, broadens access or lacks ownership.

Developer-reported completion, source availability and central integration acceptance are separate states.

## 5. Compatibility review

### Backend

- Mounted routes authenticate and require the intended feature permission.
- Record ownership, organizational scope, workflow stage and maker/checker rules are enforced in services/queries.
- Inputs are validated and responses preserve the agreed contract.
- Transactions, locks, audits and notifications preserve workflow integrity.
- Migration files are forward-only and compatible with the target ledger.

### Frontend

- Callers match backend paths, methods, payloads, enums, errors and pagination.
- Navigation visibility does not substitute for backend security.
- Loading, empty, error, denied and persisted-refresh states exist.
- `DESIGN.md`, shared components, accessibility and responsive behavior are preserved.

### Cross-repository

- Record a paired commit mapping.
- Verify direct API behavior and the rendered user journey.
- Confirm old supported URLs/contracts or document the approved migration path.
- Confirm notification links resolve to authorized destinations.

## 6. Database and migration gate

For a candidate with persistence impact:

1. Inventory migration files and compare them with the target `SequelizeMeta` ledger.
2. Confirm no applied migration was edited.
3. Review dependencies, data transformation, indexes, permissions/catalog rows and `down` behavior.
4. Back up the exact target database before risky local reconciliation.
5. Stop writers and verify preconditions before guarded restoration.
6. Run only the approved forward migration or specifically authorized rollback.
7. Verify ledger, schema, row counts, constraints, accounts, permissions and unrelated history afterward.
8. Record local, staging and production migration evidence separately.

Fresh bootstrap remains unverified and is a release gate. A local upgrade pass does not prove other environments.

## 7. Verification gate

Use [REGRESSION-TEST-PLAN.md](REGRESSION-TEST-PLAN.md) and the feature specification to select evidence. At minimum, a functional candidate reports:

- backend focused and full relevant tests;
- backend TypeScript/build and changed-source lint status;
- frontend focused tests, lint and production build;
- authorization/security negative cases;
- actual frontend/backend/MySQL live browser results for changed user journeys;
- responsive/accessibility results for affected screens;
- fixture cleanup and service shutdown; and
- remaining gaps and product acceptance status.

Inherited failures must be reproduced or tied to a recorded baseline; they are not silently ignored or claimed as new failures.

## 8. Reconciliation and promotion

When candidates overlap:

- compare both implementations against the approved contract;
- retain verified behavior and security boundaries;
- prefer one shared infrastructure path rather than parallel mechanisms;
- resolve conflicts in a review branch or clean integration checkpoint;
- rerun affected verification after conflict resolution; and
- document discarded alternatives without deleting their branch/checkpoint.

Promotion stages are distinct:

1. developer checkpoint;
2. technical verification;
3. product/design acceptance where applicable;
4. paired integration candidate;
5. central-branch acceptance;
6. staging acceptance; and
7. production release.

No earlier stage implies a later one.

## 9. Safe Git operations

- Start from clean, recorded checkpoints.
- Preserve unrelated work; do not reset, discard or rewrite shared history.
- Do not stage generated evidence or secrets.
- Use developer-owned, reviewable commits with narrow scope.
- Agents report status and commands but do not stage, commit, push, merge or deploy without explicit authorization.
- G4 will propose CODEOWNERS, required review and branch protection; G1 does not implement them.

## 10. Rollback and recovery

A candidate must identify its recovery boundary before promotion:

- application-only changes: restore the prior paired commits;
- additive schema changes: prefer application compatibility and a later forward correction;
- data transformation: retain a certified backup and reconciliation report;
- irreversible or ambiguous data changes: block promotion until an approved recovery plan exists.

Never use destructive reset as a substitute for migration reconciliation. Stop on unexpected database state.

## 11. Staging and release

G5 will define the staging and release verification procedure after G2-G4 foundations exist. It must cover environment configuration, migrations, permissions/grants, customer-provided infrastructure, database isolation, smoke/security regression, observability, backup/restore evidence and release authority.

Dedicated database isolation and D2 are unresolved. Customer-provided infrastructure alone does not establish the required isolation model.
