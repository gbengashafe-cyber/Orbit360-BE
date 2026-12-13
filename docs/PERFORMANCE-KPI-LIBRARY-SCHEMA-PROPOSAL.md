# KPI Library schema and API

**Status:** Implemented for the KPI Library vertical milestone. Approved and migrated only in isolated local `orbit360_dev`; no shared, staging or production database was touched.  
**Scope:** KPI definition and immutable published versions only. Templates, assignments, scorecards and appraisals are out of scope for this milestone.

## Proposed records

### `performance_kpi_definitions`

One stable identity per KPI. Suggested fields:

- `id` bigint primary key
- `company_id` bigint not null, foreign key to the existing company table
- `code` varchar(100) not null
- `current_version` integer not null, default `1`
- `created_by_user_id` bigint not null
- `created_at`, `updated_at`, nullable `deleted_at`

Unique/index requirements:

- unique `(company_id, code)` for the stable KPI identity
- index `(company_id, updated_at)`

### `performance_kpi_versions`

An immutable versioned definition. Suggested fields:

- `id` bigint primary key
- `kpi_definition_id` bigint not null
- `company_id` bigint not null
- `version` integer not null
- `status` enum/string constrained to `DRAFT`, `PENDING_APPROVAL`, `RETURNED`, `SCHEDULED`, `ACTIVE`, `INACTIVE`, `ARCHIVED`, `SUPERSEDED`
- `effective_date` date nullable
- `code`, `name`, `description`, `purpose`, `category`
- measurement metadata: `unit`, `direction`, `frequency`, `baseline`, `threshold`, `target`, `range_max`, `stretch`, `default_weight`, `min_score`, `max_score`, `precision`, `formula`, `aggregation`
- applicability metadata: departments, roles, grades, objective reference, owner, validator, data owner
- data/evidence/governance metadata: source, source module, evidence settings, instructions, policy, missing/zero treatment, overachievement, custom target, acknowledgement and approval requirements
- `submitted_by_user_id`, `submitted_at`
- `reviewed_by_user_id`, `reviewed_at`, `review_comment`
- `published_by_user_id`, `published_at`
- `created_at`, `updated_at`

The exact representation of multi-select fields (normalized child tables versus JSON) needs a backend convention decision. Assignment compatibility requires the published version ID to remain stable and selectable by future assignment records.

Unique/index requirements:

- unique `(kpi_definition_id, version)`
- index `(company_id, status, effective_date)`
- index `(company_id, code, version)`
- index `(company_id, owner_user_id, status)` if owner is user-based

Published rows must be immutable at the service layer and database layer where practical. Corrections create a new version; they do not update a published row.

### `performance_kpi_version_history`

Append-only workflow/audit record:

- `id` bigint primary key
- `company_id`, `kpi_definition_id`, `kpi_version_id`
- `action`, `from_status`, `to_status`
- `actor_user_id`, `comment`, `record_version`
- `created_at`

Add indexes on `(company_id, kpi_definition_id, created_at)` and `(kpi_version_id, created_at)`.

## API proposal

Base path: `/api/v1/performance/kpis`.

- `GET /` — company-scoped list with search, status, category and pagination.
- `GET /:id` — one stable KPI identity with versions/history subject to permission.
- `POST /` — create a draft; server derives company and creator from the authenticated user.
- `PUT /:id` — edit only a mutable draft/returned version with optimistic version checking.
- `POST /:id/submit` — submit a mutable version for review.
- `POST /:id/return` — return with required correction comment.
- `POST /:id/publish` — publish only when the approved policy and reviewer permission permit it.
- `POST /:id/version` — create a new draft version from an existing definition.
- `POST /:id/archive` — archive according to the approved retention policy.

Every mutation must derive actor/company identity from `req.user`, validate the full KPI payload server-side, enforce the status transition, write history transactionally and reject stale `record_version` values. Notification events remain pending approval of recipients and workflow policy.

## Migration and release decisions

Before implementation, approve:

1. The stable identity/version split and field representation.
2. Company foreign-key name and existing migration compatibility.
3. Multi-select storage convention.
4. Exact status transition and independent-review policy.
5. Owner, reviewer and permission mapping, without introducing SBU authorization.
6. Whether published effective dates may be future-dated and how Africa/Lagos date boundaries are applied.
7. Forward migration, existing-baseline upgrade, rollback/backup and test-database rehearsal.

## Implementation record

The approved schema is implemented by migrations `20261213150000-create-performance-kpi-library.cjs` and `20261213151000-extend-notification-category-kpi.cjs`. Multi-select applicability uses normalized department and job-role mapping tables; grades remain JSON because no authoritative grade table was approved. Published rows are immutable at the service layer, corrections create a new draft version, and mutations require optimistic `record_version` checks.

The migrations were executed only against local `orbit360_dev` and verified with `sequelize-cli db:migrate:status`. The API is mounted at `/api/v1/performance/kpis` with company-scoped reads, server-derived actor/company identity, independent review, return comments, Africa/Lagos effective-date handling, KPI permissions and Notification Center events. Templates, assignments, scorecards and appraisals remain out of scope.

No competing SBU authorization model was created. Organizational access that requires an authoritative SBU/organizational assignment remains denied until Amelia’s shared authorization service is available. Email delivery remains a local blocker because development SMTP credentials are invalid; in-app notification persistence was observed.
