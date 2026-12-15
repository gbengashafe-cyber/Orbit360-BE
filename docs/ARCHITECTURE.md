# Orbit360 architecture

**Status:** G1 engineering baseline, 15 December 2026. This document describes the current integrated architecture and approved boundaries. It does not authorize feature, schema or workflow changes.

## 1. System context

Orbit360 is a paired application:

- `Orbit360-BE`: Node.js, Express, TypeScript, Sequelize and MySQL;
- `Orbit360-FE`: React, Vite, Axios, Tailwind and shared shadcn-based components; and
- MySQL: application state, workflow state, permissions, audit evidence and migration history.

The frontend and backend are versioned separately but form one product contract. A change is not integration-ready until the affected API, UI and persisted state are compatible at the paired checkpoints.

Canonical project status and ownership live in [PROJECT-TODO.md](PROJECT-TODO.md). Engineering rules live in [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md), integration procedure in [INTEGRATION-STRATEGY.md](INTEGRATION-STRATEGY.md), regression policy in [REGRESSION-TEST-PLAN.md](REGRESSION-TEST-PLAN.md), and UI rules in the frontend `DESIGN.md`.

## 2. Backend structure

The runtime entry point is `src/index.ts`; `src/app.ts` configures middleware and mounts feature routers. The established request flow is:

```text
HTTP request
  -> global security, parsing and request context
  -> authentication
  -> feature permission
  -> route validation
  -> controller
  -> service/domain policy
  -> repository/Sequelize model
  -> MySQL transaction
  -> standard response or global error handler
```

Feature code normally belongs under `src/features/<feature>/`. Existing cross-feature areas such as `src/dashboard`, `src/pending-authorization`, `src/audit-log` and shared utilities remain supported boundaries; moving them requires a separate refactor with regression evidence.

### Backend boundary rules

- Routes declare middleware, validation and controller dispatch; they do not contain business workflows.
- Controllers translate HTTP input/output and do not own authorization policy or persistence orchestration.
- Services own feature policy, workflow transitions and transaction boundaries.
- Repositories/models own persistence queries and must accept transaction/locking context when consistency requires it.
- Shared concerns are reused through existing shared modules. A feature must not create a second authentication, permission, notification, organizational-scope, API-response or date policy.
- Cross-feature imports must use a published contract or a deliberately shared service, not another feature's controller or private persistence details.

## 3. Frontend structure

`src/pages/index.jsx` defines the active route tree. Feature screens live under `src/pages` or established feature components, network calls under `src/api`, reusable UI primitives under `src/components/ui`, and Orbit360 patterns under `src/components/system`.

The established frontend flow is:

```text
route/page
  -> feature state and form validation
  -> src/api service
  -> shared apiClient
  -> backend API
  -> explicit loading, empty, error and success state
```

The frontend may hide unavailable navigation or actions for usability, but it never grants authority. Direct route and API access must be enforced by the backend.

Frontend appearance, interaction, responsive behavior and component usage are governed only by `Orbit360-FE/DESIGN.md`. Design-system completion does not imply that every product workflow has passed UX review.

## 4. Identity and authorization

Authorization is layered and fail-closed:

1. Authenticate the token and fingerprint context.
2. Re-read the user, require an active account and validate `accessVersion`.
3. Resolve the linked employee through `users.employee_id` when employee identity is required.
4. Require the exact feature permission.
5. Enforce record ownership, supervisor/participant relationship or approved organizational coverage.
6. Enforce persisted workflow stage, maker/checker separation and other transition invariants.
7. Scope queries, counts, exports, notification recipients and detail actions consistently.

`users.employee_id` is the authoritative user-to-employee relationship. Email, title, department name, frontend role labels and navigation visibility are not authorization identity.

The shared HR organizational-authorization implementation is paused under lead-developer coordination. The preserved review branch is not an approved foundation. D2 and dedicated database isolation remain unresolved; unrestricted all-SBU behavior must fail closed. See [SHARED-HR-ORGANIZATIONAL-AUTHORIZATION.md](SHARED-HR-ORGANIZATIONAL-AUTHORIZATION.md).

## 5. Workflow integrity and notifications

Workflow state is persisted server-side. Mutations must:

- load and lock the authoritative record when concurrency matters;
- validate the current state and actor against persisted facts;
- write the transition, audit evidence and dependent state atomically;
- preserve maker/checker and separation-of-duty rules; and
- dispatch notifications only after a successful commit when the notification describes committed state.

Notification recipients must satisfy the same permission, account eligibility, relationship, organizational coverage, stage and maker/checker rules as the corresponding action. Notification visibility never substitutes for action authorization. Existing event and recipient contracts are documented in [NOTIFICATIONS.md](NOTIFICATIONS.md) and [NOTIFICATION-WORKFLOW-MAP.md](NOTIFICATION-WORKFLOW-MAP.md).

## 6. API contract

Backend routes and frontend callers are one compatibility boundary. Changes must preserve or deliberately version:

- HTTP method and path;
- authentication and permission requirements;
- request parameters, body and validation;
- response status and standard success/error envelope;
- pagination, filtering, date and enum semantics; and
- retry, idempotency and concurrency behavior where applicable.

Frontend API calls use `src/api/apiClient.js` and feature service modules. Raw page-level Axios or `fetch` clients are not a competing contract. Backend inputs are validated before business logic; the frontend cannot be trusted to enforce authorization or valid state.

## 7. Data and migrations

Sequelize models represent runtime persistence; forward migration files and `SequelizeMeta` represent deployed schema history.

- Never edit a migration that may have been applied.
- Use a new forward migration for schema or catalog changes.
- Preserve data and unrelated migration history.
- Reconcile migration names, dependencies and rollback behavior before execution.
- Back up the exact target database before a risky rollback or reconciliation.
- Treat fixture ownership and cleanup as data-integrity controls.

The repository does not yet prove a complete migration-only fresh-database bootstrap. Local upgrade compatibility is evidenced, while fresh bootstrap and non-local migration history remain release gates.

## 8. Current technical debt and constraints

These are observations, not approval to remediate them during unrelated work:

- Performance/Appraisal routes have known authentication and record-level authorization findings owned by Gbenga.
- Organizational authorization is not yet unified across modules; the shared foundation is paused.
- `sm_hr_scopes` and `hr_organizational_scopes` remain distinct applied stores pending approved reconciliation.
- Some authorization-sensitive consumers still contain email-based employee lookup debt; new code must not copy it.
- Repository-wide backend lint has a substantial inherited baseline; changed code must add no violations.
- Frontend lint/build debt and bundle warnings remain recorded; frontend has focused tests but no unified `npm test` script.
- Several state-changing modules still lack complete live FE/BE/MySQL acceptance.
- Fresh-database bootstrap and staging/production migration compatibility are unverified.

## 9. Decisions awaiting approval

- D2 tenant/group boundary and dedicated database isolation.
- The lead developer's final shared organizational-authorization contract and adoption plan.
- Performance/Appraisal access matrices and manager identity rules.
- Enterprise registration, bulk provisioning, progressive onboarding and payroll-readiness policy.
- Production organization data, statutory boundaries, confidential-document handling and environment grants.
- Permanent central integration branch, CI policy, CODEOWNERS and branch-protection settings.

## 10. Architecture change rule

An architecture change requires a recorded problem, owner, affected contracts, migration/data impact, security impact, compatibility plan, verification plan and approval for any unresolved product or infrastructure decision. G1 documents the baseline only. Automation belongs to G2; CI to G3; repository governance to G4; staging/release verification to G5.
