# Shared HR Organizational Authorization Architecture

**Status:** Implementation paused pending lead-developer coordination. Approved architecture decisions D1 and D3-D10 remain recorded; D2 (tenant/group boundary) and dedicated database isolation remain unresolved. No implementation is authorized by this document.
**Prepared:** 7 December 2026
**Verified against integrated working tree:** 12 December 2026
**Implementation ownership:** The lead developer intends to implement the shared mechanism and introduce user/employee organizational scope fields. Amelia must not resume the preserved review implementation until ownership and architecture coordination is complete.
**Consumers in the initial implementation:** Staff Movement and HR Analytics
**Future consumer:** Disciplinary Action; other HR modules require separately owned adoption work.

## Preservation and restoration checkpoint

On 15 December 2026, the paused work was preserved in both repositories on `review/shared-hr-authorization`:

- backend review checkpoint: `0953f3e`;
- frontend review checkpoint: `1954314`; and
- classification: incomplete, unapproved and not live-browser verified.

These commits are review checkpoints only and must not be described as a completed shared-authorization implementation. The guarded restoration of the local `orbit360_dev` database completed successfully after preservation. The review migration was rolled back with its residual index and permission-catalog entry explicitly removed, unrelated migration history and existing data were preserved, and compatibility with backend development checkpoint `53c8f70` was confirmed.

The existing verified `users.employee_id` relationship remains the authoritative employee identity and must not be replaced with an email fallback. Client infrastructure will be customer-provided, but that does not yet confirm dedicated database isolation; D2 therefore remains open and unrestricted all-SBU interpretation must continue to fail closed. Amelia's engineering-governance workstream is active at G1; it does not resume or approve this implementation.

## 1. Objective and approved direction

Orbit360 needs one authoritative answer to this question:

> For which SBUs may this authenticated HR user perform this feature-specific action, in which HR authority, on this business date?

The shared foundation must:

- promote the existing committed `sm_hr_scopes` assignment data instead of creating a competing authorization store;
- distinguish `HR_OFFICER` and `HR_MANAGER` explicitly;
- support one or more effective SBU assignments per authority;
- support deliberately granted all-SBU access without inferring it from a title, department, application role or permission;
- require the feature permission independently from the organizational assignment;
- evaluate current subject organization from authoritative employee and department records;
- fail closed when identity, authority, organizational coverage or tenant/group boundaries cannot be established;
- require coverage of every involved SBU for cross-SBU operations; and
- preserve effective dates, grant/revoke attribution and an auditable history.

The approved D1 behaviour is D1-B: HR Officers may access all and only explicitly assigned SBUs. The integrated checkpoint still implements the earlier current-SBU lock; D1-B is future shared-architecture work and was deliberately not implemented during integration closeout. This specification does **not** approve a competing Disciplinary Action assignment model or a broad retrofit of existing HR modules.

## 2. Current architecture

### 2.1 Existing committed Staff Movement foundation

Migration [`20261129101000-staff-movement-hr-scopes.cjs`](../migrations/20261129101000-staff-movement-hr-scopes.cjs) created `sm_hr_scopes` with:

- `user_id`;
- `authority` (`HR_OFFICER` or `HR_MANAGER` in application code);
- nullable `company_id`;
- `starts_on` and nullable `ends_on`;
- `active`;
- `granted_by` and nullable `revoked_by`; and
- timestamps.

One company row represents one explicit SBU assignment. A `NULL company_id` row represents a deliberately granted all-SBU assignment. [`staff-movement.scope.ts`](../src/features/staff-movement/staff-movement.scope.ts) currently combines the authority-specific Staff Movement permission with effective scope rows and aggregates company IDs. Staff Movement requires coverage of every SBU touched by a request.

Administration currently runs through the Staff Movement configuration resource `hrScopes`. It validates authority-specific Staff Movement permissions, prevents self-grants, restricts grants outside the administrator's SBU, audits changes and supports revocation.

The schema already contains the essential organizational assignment facts. Its feature-specific table and code names are the problem; the data must not be duplicated merely to obtain neutral naming.

### 2.2 Applied HR Analytics assignment store

The integrated working tree contains:

- `hr_organizational_scopes` through `20261205120000-hr-organizational-scopes.cjs`;
- `HrOrganizationalScope` and `HrOrganizationalScopeService`; and
- HR Analytics and selected workflow consumers of that service.

The migration is recorded as applied in local `orbit360_dev`. The table omits `authority`, so it cannot safely distinguish an HR Officer assignment from an HR Manager assignment and cannot become the shared contract.

At the closeout audit both assignment tables contained zero rows after test cleanup, so there was no local grant data to reconcile and no local all-SBU grant. Other environments remain unknown. Preserve both tables and applied migration history; reconcile through an approved forward-only implementation. `sm_hr_scopes` remains the approved initial physical source behind a neutral model/service.

### 2.3 Authoritative organizational relationships

The following relationships answer different questions and must not be conflated:

| Relationship | Authoritative use | Not sufficient for |
| --- | --- | --- |
| `employees.company_id` | Employee's current SBU | HR responsibility for other SBUs |
| `employees.department_id` plus `departments.company_id` | Current department and its SBU | HR authorization |
| `employees.supervisor_id` | Current reporting relationship | HR authorization |
| `job_role_permissions` | What action the user may perform | Where the action may be performed |
| `users.role`, job title or department | Platform/account metadata | Organizational scope or all-SBU access |
| `employee_assignment_history` | Historical evidence of employee moves | Current HR authorization |
| shared HR assignment | Where an HR authority may act | Feature capability by itself |

Authorization is therefore the intersection of feature permission, explicit HR authority assignment and the subject's authoritative current organization.

## 3. Terminology and isolation boundary

- **SBU scope:** one explicit `company_id` assignment.
- **Multi-SBU scope:** the union of two or more effective `company_id` assignments for the same user and authority.
- **Company-wide:** access to one company/SBU. This term must not mean access to every Orbit360 company.
- **Group-wide/all-SBU:** an explicit assignment that covers every SBU inside the user's tenant or organizational group.
- **Tenant:** the top-level isolation boundary within which companies/SBUs may be grouped.

Orbit360 currently has no tenant or organizational-group identifier. `Company` is used as SBU, and `company_id = NULL` consequently covers every company record in the database. The initial implementation must not claim multi-tenant isolation that the schema cannot express.

Before release, one of these must be approved:

1. **Current-deployment boundary:** confirm that one Orbit360 database/application deployment is one tenant/group. A `NULL company_id` assignment then means all companies in that deployment.
2. **Explicit tenant/group model:** introduce an authoritative tenant/group key and bind users, companies and all-SBU assignments to it through a separately reviewed migration.

If neither is established, all-SBU grants must fail closed and only explicit SBU rows may be used. A future multi-tenant deployment must not reuse an unbounded `NULL company_id` interpretation.

## 4. Shared model

### 4.1 Logical assignment

The shared code model should be named `HrOrganizationalAssignment`, regardless of the initial physical table name.

Required logical fields:

```text
id
userId
authority          HR_OFFICER | HR_MANAGER
companyId          SBU id, or NULL only for explicit all-SBU scope
startsOn
endsOn             nullable and inclusive
active
grantedBy
revokedBy          nullable
revokedAt          desirable if a forward migration is approved
createdAt
updatedAt
```

Rules:

- absence of an effective row grants no organizational access;
- multiple distinct SBU rows are allowed for the same user and authority;
- overlapping effective ranges for the same user, authority and SBU are rejected;
- an effective all-SBU row must not overlap effective per-SBU rows for the same user and authority;
- `endsOn < startsOn` is invalid;
- revocation is an attributed state transition, never a destructive delete;
- authority is never inferred from `companyId`, permission, job role, title or department;
- group-wide scope never upgrades `HR_OFFICER` to `HR_MANAGER`; and
- assignment does not imply any feature permission.

### 4.2 Preferred initial database strategy

The lowest-risk initial strategy is:

1. Keep `sm_hr_scopes` as the physical table.
2. Move or wrap its Sequelize model behind the neutral `HrOrganizationalAssignment` model.
3. Move effective-scope resolution into a shared feature/module.
4. Have Staff Movement use a compatibility adapter over the shared service.
5. Have HR Analytics use the same shared service.
6. Do not apply the proposed independent `hr_organizational_scopes` migration.

This strategy needs no data migration and preserves every existing Staff Movement grant. A physical rename is not required to establish a shared source of truth.

### 4.3 Optional neutral-name forward migration

If neutral database naming is required, use a new forward migration; never edit `20261129101000-staff-movement-hr-scopes.cjs` after it has been applied.

The proposed migration sequence is:

1. Create `hr_organizational_assignments` with the complete shared schema, including `authority` and any approved tenant/group key.
2. Copy every `sm_hr_scopes` row while preserving user, authority, company, dates, active state, grantor, revoker and timestamps. Retain a legacy source identifier if primary keys cannot be preserved.
3. Validate source/destination row counts and field-level reconciliation before allowing application cutover.
4. Deploy one application version in which all reads and writes use the new table. Do not leave independent dual-write stores.
5. Keep `sm_hr_scopes` intact and read-only for a defined rollback window.
6. Remove or archive the old table only in a later migration after verification and explicit approval.

Rollback before old-table retirement is an application rollback to the compatibility implementation. After new writes begin, rollback requires a documented reverse reconciliation; blindly switching back would lose new assignments. The migration must therefore be additive and refuse destructive `down` behaviour while assignment records exist.

The uncommitted `20261205120000-hr-organizational-scopes.cjs` must not be deployed as written. It may be replaced by the approved consolidation migration during implementation, but this specification does not authorize that edit.

## 5. Shared authorization service

### 5.1 Location and responsibilities

Recommended module boundary:

```text
src/features/hr-organizational-authorization/
  hr-organizational-assignment.model.ts
  hr-organizational-authorization.service.ts
  hr-organizational-authorization.controller.ts
  hr-organizational-authorization.routes.ts
  hr-organizational-authorization.validators.ts
```

The service must own:

- exact actor identity resolution;
- Africa/Lagos effective-date calculation;
- active-account validation;
- authority-specific assignment resolution;
- tenant/group boundary enforcement;
- SBU-set aggregation;
- all-SBU interpretation;
- coverage assertions for one or many SBUs;
- scoped employee query fragments; and
- assignment administration validation.

Feature services retain responsibility for feature permission, workflow state, ownership, maker/checker rules and response privacy.

### 5.2 Service contract

Illustrative TypeScript contract:

```ts
type HrAuthority = 'HR_OFFICER' | 'HR_MANAGER';

type HrCoverage = {
  authority: HrAuthority;
  allSbus: boolean;
  companyIds: number[];
  tenantId?: number;
  effectiveOn: string;
};

resolveEffectiveCoverage(input: {
  userId: number;
  authority: HrAuthority;
  on?: string;
  transaction?: Transaction;
}): Promise<HrCoverage | null>;

requireEffectiveCoverage(input: {
  userId: number;
  authority: HrAuthority;
  on?: string;
  transaction?: Transaction;
}): Promise<HrCoverage>;

requireCompaniesCovered(input: {
  userId: number;
  authority: HrAuthority;
  companyIds: number[];
  on?: string;
  transaction?: Transaction;
}): Promise<HrCoverage>;

employeeWhere(coverage: HrCoverage): WhereOptions;

assertEmployeeCovered(input: {
  coverage: HrCoverage;
  employeeId: number;
  transaction?: Transaction;
}): Promise<Employee>;
```

`companyIds` inputs must be normalized, deduplicated and non-empty. `requireCompaniesCovered` succeeds only when every requested SBU belongs to the same authorized tenant/group and is explicitly covered or covered by an all-SBU assignment.

### 5.3 Permission and authority composition

Callers must make permission and authority visible in code. The shared rule is:

```text
authenticated active account
AND required feature permission
AND required explicit HR authority assignment
AND coverage of every subject/involved SBU
AND feature workflow/ownership/separation-of-duty rules
```

Examples:

- HR Analytics officer: `VIEW_HR_ANALYTICS` + `HR_OFFICER` coverage.
- HR Analytics manager: `VIEW_HR_ANALYTICS` + `HR_MANAGER` coverage.
- Staff Movement officer decision: `REVIEW_STAFF_MOVEMENT` + `HR_OFFICER` coverage of source and destination.
- Staff Movement manager decision: `APPROVE_STAFF_MOVEMENT` + `HR_MANAGER` coverage of source and destination.
- Future Disciplinary Action officer review: its approved review permission + `HR_OFFICER` coverage of the subject employee's SBU.
- Future Disciplinary Action manager decision: its approved approval permission + `HR_MANAGER` coverage of the subject employee's SBU.

An account holding both authorities must resolve each independently. Holding both never bypasses maker/checker or same-record separation-of-duty rules.

### 5.4 Query-level and record-level enforcement

List and aggregate endpoints must apply organizational scope in the database query, not filter unbounded results in memory:

```ts
const coverage = await HrOrganizationalAuthorizationService.requireEffectiveCoverage({
  userId: req.user!.id,
  authority: 'HR_OFFICER',
});

const rows = await Employee.findAll({
  where: {
    ...HrOrganizationalAuthorizationService.employeeWhere(coverage),
    // feature-specific predicates
  },
});
```

Individual reads and transitions must authorize the persisted record's subject, not trust a request-body `companyId`:

```ts
const record = await DisciplinaryAction.findByPk(id, { transaction });
if (!record) throw ApiError.notFound('Disciplinary action not found');

await HrOrganizationalAuthorizationService.assertEmployeeCovered({
  coverage,
  employeeId: record.employeeId,
  transaction,
});
```

For sensitive records, a feature may deliberately translate out-of-scope access to `404` to avoid enumeration. List endpoints must return only scoped rows. Request filters may narrow effective coverage but must never expand it.

### 5.5 Cross-SBU operations

Cross-SBU workflows must derive involved companies from persisted authoritative records or locked snapshots. The caller passes all distinct company IDs to `requireCompaniesCovered`.

For Staff Movement this normally includes current/source and proposed/destination company IDs. Coverage of only one side is insufficient. Authorization should be resolved inside the business transaction where the feature already uses transactional locks so revocation, scope reads and state changes have a defined ordering.

## 6. Identity, dates and fail-closed behaviour

### 6.1 Explicit user-to-employee identity (verified 11 December 2026)

Migration `20261123130000-add-employee-id-to-users.js` introduced nullable `users.employee_id`, backfilled exact email matches, added a unique index and an FK to `employees.id` (`ON UPDATE CASCADE`, `ON DELETE SET NULL`). `User.belongsTo(Employee)` and `Employee.hasOne(User)` use this key. Authentication middleware and `/auth/me` resolve the employee by `user.employeeId`; they do not use fuzzy identity matching. Inactive users are denied. Accounts without an employee link remain valid only where the feature does not require employee identity and receive an empty employee payload from the current-user endpoint.

The local audit found 11 users: 8 linked, 3 active unlinked, no invalid links, no linked email mismatches, no unlinked exact-email matches, no employee without a user, and no duplicate normalized user or employee email. The three unlinked accounts require environment-specific classification before production, but they are not ambiguous matches.

Employee provisioning and approval create the user with `employee_id`; maintenance may update user/employee email while preserving the FK. Staff Movement changes organization fields without changing the relationship. Therefore D6 is revised and approved as follows: `users.employee_id` is the authoritative employee identity for authorization; a missing, invalid or inactive relationship fails closed whenever employee identity is required; exact or fuzzy email matching is not an authorization fallback; and platform/service administrators without an employee link remain a separately classified account type whose explicit non-employee powers must never imply HR organizational coverage. Remaining email-dependent consumers (`personal-dashboard.service.ts` and notification-preference employee lookup) are technical debt and must not be copied into the shared service.

Production readiness still requires: a documented policy for legitimately unlinked elevated/service accounts, reconciliation reports in every environment, monitoring for null/invalid relationships, and provisioning controls that create and preserve the employee FK before granting employee-scoped authority. Existing environments must be reconciled before adoption; no new identity migration is approved during this closeout.

### 6.2 Effective dates and accounts

- Effective dates use the Africa/Lagos business date through one shared date helper.
- `startsOn <= today` and (`endsOn IS NULL` or `endsOn >= today`) are inclusive.
- `active = false` revokes access immediately on the next authorization evaluation, regardless of dates.
- An inactive, pending or deleted user account receives no coverage.
- Where an authority requires an employee identity, ineligible employment status receives no coverage according to an approved eligibility list. The initial list should match Staff Movement's current active/leave rules unless product approval changes it.
- Cached coverage must not outlive revocation requirements. The initial service should resolve per request/transaction rather than introduce a cross-request cache.

### 6.3 Failure semantics

Expected authorization outcomes:

| Condition | Result |
| --- | --- |
| Missing/invalid authentication or inactive account | `401` |
| Missing feature permission | `403` |
| No effective assignment | `403` |
| Wrong authority | `403` |
| Requested SBU or one side of cross-SBU operation is uncovered | `403` |
| Tenant/group boundary cannot be established | `403` |
| Invalid or ambiguous actor employee identity | `403`, with a non-sensitive support message |
| Requested protected record does not exist | `404` |
| Sensitive record exists but is outside scope | Feature decision: preferably non-enumerating `404` |
| Invalid dates or malformed assignment request | `400` |
| Overlapping assignment | `409` |
| Assignment already revoked | `409` |

Error messages must not disclose employee or assignment data outside the caller's scope.

## 7. Assignment administration and auditability

The shared assignment endpoint should supersede feature-specific administration while retaining a compatibility path for one release if needed.

Recommended operations:

```text
GET    /api/v1/hr-organizational-assignments
POST   /api/v1/hr-organizational-assignments
PATCH  /api/v1/hr-organizational-assignments/:id/revoke
```

Administrative requirements:

- authentication and a dedicated approved permission such as `MANAGE_HR_ORGANIZATIONAL_ASSIGNMENTS`;
- platform-admin involvement for all-SBU grants and grants outside the administrator's own authorized boundary;
- no self-grants;
- exact target-user identity and active-account validation;
- explicit authority in every request;
- company existence and tenant/group membership validation;
- overlap checks under a transaction and appropriate locks;
- no hard delete or silent reactivation;
- revoker and revocation timestamp attribution; and
- restricted list results so non-global administrators cannot enumerate assignments outside their administrative boundary.

Whether the target must already hold at least one feature permission associated with the authority is a product decision. Organizational assignment and feature permission must remain independent even if administration validates sensible combinations.

Every grant and revoke must produce durable audit evidence containing actor, target user, authority, scope, effective dates, action and timestamp. Existing Staff Movement audit evidence must remain queryable after adoption. Audit logs must not contain unnecessary personal data.

Assignment changes are authorization administration events, not employee workflow transitions. Notification recipients and wording remain unapproved; no notification should be added implicitly.

## 8. Initial implementation and compatibility

### 8.1 Included

1. Introduce the shared neutral model/service over the one authoritative assignment store.
2. Correct identity resolution used by the shared foundation.
3. Adopt the service in Staff Movement through a compatibility adapter.
4. Adopt the service in HR Analytics.
5. Reconcile the uncommitted duplicate HR Analytics model, service, controller, route, tests and migration without losing the surrounding dashboard work.
6. Adapt only the loan, training and onboarding scope calls already introduced by the uncommitted HR Analytics work, where necessary to keep that work coherent.
7. Add focused authorization, isolation and compatibility tests.
8. Perform real-browser verification for affected Staff Movement and HR Analytics journeys.

### 8.2 Excluded

- Implementing Disciplinary Action or integrating Gbenga's branch.
- Retrofitting Employee Management, Complaints, Exit, Performance, Appraisal, KPI, Recruitment or unrelated modules.
- Introducing a general-purpose policy engine.
- Historical employee-at-event authorization reconstruction.
- Changing existing Staff Movement workflow decisions or HR Analytics metrics.
- Changing HR Analytics D1 without the decision in section 9.
- Adding assignment-change notifications without a separate product decision.

### 8.3 Staff Movement compatibility

Staff Movement must preserve:

- its `REVIEW_STAFF_MOVEMENT` and `APPROVE_STAFF_MOVEMENT` permission requirements;
- authority-specific coverage;
- coverage of every source/destination SBU;
- current request visibility and action behaviour;
- separation-of-duty rules;
- notification recipient scoping;
- existing effective assignments and audit records; and
- existing configuration endpoint behaviour during any documented compatibility window.

`coverage()`, `actorContext()` and `scopedHrUsers()` should delegate to shared resolution rather than maintain a second implementation. An adapter may retain the current `{ group, companies }` shape temporarily, but the shared model remains authoritative.

### 8.4 HR Analytics compatibility

HR Analytics must continue to require `VIEW_HR_ANALYTICS`. It must request either `HR_OFFICER` or `HR_MANAGER` coverage explicitly; it must not infer authority from an all-SBU row.

The integrated checkpoint remains unchanged during closeout:

- officer analytics uses an exact actor employee identity;
- the employee's current SBU must be in effective `HR_OFFICER` coverage;
- the server forces that SBU and rejects override attempts; and
- managers see only SBUs covered by effective `HR_MANAGER` assignments, with all-SBU behaviour available only through an explicit bounded all-SBU assignment.

## 9. HR Analytics D1 decision

D1-B is approved for the upcoming shared implementation. The options below remain as decision history; the current integrated Analytics checkpoint continues to behave as D1-A until the shared service is implemented and verified.

### Option A — retain current-SBU lock

An HR Officer may view only the SBU on their current employee record, and that SBU must also be explicitly assigned.

**UX**

- One disabled/locked SBU control.
- Department and reporting-period filters remain available.
- Additional assigned SBUs are not selectable in Analytics, even if they are used in other workflows.

**Security**

- Smallest analytics exposure.
- Requires exact actor employee identity and rejects mismatches.
- An explicit assignment alone cannot broaden analytics beyond the actor's own SBU.

**Implementation**

- Intersect officer coverage with the current employee company and force one company filter.
- Remove the existing sole-assignment fallback when identity/current SBU is unavailable.
- Manager behaviour remains separate and authority-driven.

**Trade-off**

- Simple and conservative, but does not support an officer who is operationally responsible for analytics across several assigned SBUs.
- The UI may appear inconsistent with other workflows that honour all explicit officer assignments.

### Option B — all explicitly assigned officer SBUs

An HR Officer may view all and only the SBUs in effective `HR_OFFICER` coverage.

**UX**

- One assignment: locked SBU control, matching current behaviour.
- Multiple assignments: enabled SBU filter containing only assigned SBUs plus an `All assigned SBUs` option.
- Aggregate cards and charts for `All assigned SBUs` must query `company_id IN (assigned IDs)` and must clearly describe the bounded scope.
- No unassigned SBU may appear in options, results, exports, counts or drill-down links.

**Security**

- Broader exposure than Option A, but bounded by explicit assignments.
- Requires server-side set intersection for every query and dependent department option.
- Manipulated filters and missing filters must never expand scope.
- Exact actor identity remains required for accountable HR access, but the actor's current SBU no longer caps assigned coverage.

**Implementation**

- The shared service already returns the assigned set; Analytics uses that set as its maximum boundary.
- A selected SBU narrows the set; `All assigned SBUs` retains the full assigned set.
- Manager access follows the same bounded principle with `HR_MANAGER` assignments; an explicit all-SBU manager row remains the only path to every SBU.
- Frontend and live tests must add the multi-SBU filter and aggregate cases.

**Trade-off**

- Better represents shared-service responsibility and multiple-SBU operations.
- Requires more query, UX and regression coverage and is a material change to approved D1.

### Decision

- **Approved D1-B:** allow all and only explicitly assigned officer SBUs with the bounded filter behaviour above.
- Closeout constraint: do not implement D1-B in the controlled integration; preserve and accurately document the D1-A checkpoint until Phase B.

## 10. Security findings and ownership

### 10.1 Must be corrected in the initial shared foundation

| Finding | Required remediation |
| --- | --- |
| Duplicate Staff Movement and HR Analytics assignment stores | Use one shared source; do not deploy the duplicate proposal independently. |
| Authority inferred from all-SBU scope | Require explicit `HR_OFFICER` or `HR_MANAGER` on every resolution. |
| Fuzzy actor email lookup | Use exact unique identity resolution and fail closed; plan explicit FK separately. |
| Sole-assignment fallback when employee identity/current SBU is missing | Remove fallback for D1-A and deny access. |
| Inactive account may retain assignment rows | Resolver must require an active authenticated account. |
| Unbounded `NULL company_id` semantics | Bind it to a confirmed deployment tenant or explicit tenant/group key; otherwise disable it. |
| Cross-SBU partial coverage | Require coverage of every persisted source/destination SBU. |
| In-memory post-filtering risk | Supply query-level scope predicates for lists and aggregates. |

### 10.2 Separate module remediation

| Module issue | Ownership/status |
| --- | --- |
| Employee Management list/detail/maintenance/approval routes have permissions but no consistent organizational filtering | Separate Employee Management security work; consume the shared service after its initial release. |
| Disciplinary Action needs organizational scope | Gbenga adopts the published contract after the shared foundation is available; no competing table. |
| Other HR modules may have permission-only or inconsistent scoping | Audit and adopt separately; do not expand initial scope. |
| Performance/Appraisal record authorization findings | Remain with the assigned developer and are not remediated through this architecture task. |

The initial implementation may adjust existing uncommitted HR Analytics dependency calls only to preserve that work and remove dependency on the duplicate store. This is not approval for a general module retrofit.

## 11. Adoption contract for developers

Before exposing a list, detail or action, a consuming feature must document:

1. the exact feature permission;
2. the required HR authority;
3. the authoritative subject employee or involved SBU fields;
4. whether all involved SBUs must be covered;
5. ownership and maker/checker exclusions; and
6. whether out-of-scope individual records return `403` or non-enumerating `404`.

### 11.1 Route and service pattern

```ts
router.patch(
  '/:id/review',
  validateAuthToken,
  hasRequiredPermission('REVIEW_DISCIPLINARY_ACTION'),
  DisciplinaryActionController.review,
);
```

```ts
const coverage = await HrOrganizationalAuthorizationService.requireEffectiveCoverage({
  userId: req.user!.id,
  authority: 'HR_OFFICER',
  transaction,
});

const action = await DisciplinaryAction.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
if (!action) throw ApiError.notFound('Disciplinary action not found');

await HrOrganizationalAuthorizationService.assertEmployeeCovered({
  coverage,
  employeeId: action.employeeId,
  transaction,
});

// Then enforce workflow stage, ownership and maker/checker rules.
```

The route permission and service coverage check are both mandatory. A controller-supplied user ID, company ID or employee ID is not trusted until reconciled with the authenticated user and persisted record.

### 11.2 Scoped lists

```ts
const employeeWhere = HrOrganizationalAuthorizationService.employeeWhere(coverage);

return DisciplinaryAction.findAll({
  include: [{ model: Employee, as: 'employee', required: true, where: employeeWhere }],
  where: featureWhere,
});
```

Pagination and counts must use the same scoped query. Search, status and SBU filters only narrow it. Exports, dashboard cards and notification-recipient queries must use equivalent coverage.

### 11.3 Cross-SBU example

```ts
await HrOrganizationalAuthorizationService.requireCompaniesCovered({
  userId: req.user!.id,
  authority: 'HR_MANAGER',
  companyIds: [request.currentCompanyId, request.proposedCompanyId],
  transaction,
});
```

The IDs must come from persisted request snapshots/current records, not solely from the incoming payload.

## 12. Verification plan

### 12.1 Shared service tests

- HR Officer with one effective SBU resolves only that SBU.
- HR Officer with two effective SBU rows resolves the deduplicated set.
- HR Manager with an explicit bounded all-SBU row resolves all SBUs only inside the approved tenant/deployment boundary.
- No assignment returns no coverage and `require` fails with `403`.
- Future, expired and revoked assignments do not grant access.
- `HR_OFFICER` rows do not satisfy an `HR_MANAGER` request and vice versa.
- Feature permission without assignment fails; assignment without feature permission fails at the route boundary.
- Inactive user fails despite an effective assignment.
- Missing or ambiguous exact employee identity fails and never falls back to a scope row.
- Cross-company/tenant input outside the boundary fails.
- Cross-SBU coverage succeeds only when every involved SBU is covered.
- Overlapping assignment creation fails atomically.
- Revocation attribution is recorded and takes effect on the next authorization check.
- Query helpers generate bounded employee/company predicates.

### 12.2 Staff Movement compatibility tests

- Existing single-SBU officer and manager decisions behave unchanged.
- Existing multiple-SBU and all-SBU grants resolve through the shared service.
- Same-SBU and cross-SBU queues remain correctly scoped.
- Cross-SBU authorization still requires both source and destination.
- Separation of duties remains enforced for dual-authority users.
- Existing notification recipients remain permission- and scope-qualified.
- Existing assignment records require no reprovisioning.
- Existing configuration endpoints either delegate correctly or return the documented replacement response during cutover.

### 12.3 HR Analytics tests

- Unauthenticated, missing-permission and unassigned users are denied.
- Wrong authority is denied even when a row is all-SBU.
- D1-A: officer current SBU is covered and locked; mismatch/missing identity is denied.
- D1-B, only if approved: single assignment is locked; multiple assignments expose only the assigned filter set; `All assigned SBUs` aggregates only that set.
- Manager SBU filters can only narrow explicit manager coverage.
- All-SBU manager access is bounded to the approved tenant/deployment.
- Department options and manipulated company/department filters remain bounded.
- Workforce, hiring and actionable counts use the same effective scope.
- Immediate revocation removes dashboard access without relying on frontend state.

### 12.4 Administrative API tests

- Only the approved administrator permission can list, grant or revoke.
- Self-grant fails.
- Invalid authority, SBU, dates and overlap fail.
- Non-global administrator cannot enumerate or grant outside their boundary.
- All-SBU grant requires the approved elevated administrator.
- Revoking a nonexistent or already revoked assignment is safe and explicit.
- Grantor/revoker and audit evidence are correct.

### 12.5 Live browser verification

Use the repository's isolated installed-Edge workflow against the actual frontend, backend and local MySQL database; do not attach to a personal browser profile or mock network calls.

Verify at minimum:

- HR Analytics single-SBU officer, multi-SBU officer only if D1-B is approved, scoped manager, all-SBU manager, missing scope and wrong authority;
- direct URL and direct API manipulation of SBU and department filters;
- immediate revocation followed by refresh and a new request;
- Staff Movement same-SBU and cross-SBU assigned queues and decisions;
- source-only and destination-only negative coverage cases;
- administrator grant/list/revoke flows if a frontend exists, otherwise authenticated live API checks;
- account switching with no scope leakage;
- browser console and failed network requests; and
- affected responsive widths and keyboard operation for any changed Analytics SBU filter.

Automated unit/integration tests, live API checks, browser checks and product-owner acceptance must be reported separately. Test fixtures must be narrowly owned and cleaned without deleting manual acceptance history.

## 13. Proposed implementation sequence

1. Confirm the remaining D2 tenant/group boundary; D1-B and D3-D10 are approved.
2. Freeze independent assignment-store work; preserve the current uncommitted Analytics work for reconciliation.
3. Introduce the neutral shared code model/service mapped to `sm_hr_scopes`.
4. Implement exact fail-closed identity and active-account resolution for the shared service.
5. Add shared service and administration tests.
6. Adapt Staff Movement through compatibility wrappers and pass focused/full regression tests.
7. Replace HR Analytics duplicate-store imports with explicit officer/manager shared coverage and remove authority inference.
8. Reconcile the uncommitted duplicate migration/model/controller only after review; do not apply the duplicate migration.
9. Run HR Analytics focused tests and ensure its existing dependency remediation remains coherent.
10. Run TypeScript and complete backend regression suites.
11. Run live API and isolated-Edge verification for Staff Movement and HR Analytics.
12. Record verification and publish the adoption contract to Gbenga and the lead developer.
13. Schedule Employee Management and other module adoption as separate security work.
14. Consider a neutral physical table migration only if its benefit justifies the cutover and rollback complexity.

## 14. Required decisions before implementation

1. **D1 (approved):** D1-B, all and only explicitly assigned officer SBUs.
2. **D2 (pending):** Is one database deployment definitively one tenant/group, or must an explicit tenant/group model be introduced?
3. **D3 (approved):** Keep `sm_hr_scopes` initially behind a neutral code model; any later physical rename requires a separately approved forward migration.
4. **Administration permission:** Approve a dedicated `MANAGE_HR_ORGANIZATIONAL_ASSIGNMENTS` permission and who receives it.
5. **All-SBU grant authority:** Confirm which administrator class may grant/revoke it and whether two-person approval is required.
6. **D6 (revised and approved):** use verified `users.employee_id` as authoritative employee identity; fail closed for a missing/invalid/inactive link; never use exact/fuzzy email as an authorization fallback; classify non-employee platform/service administrators separately; reconcile every environment; and require provisioning to establish/preserve the FK before employee-scoped authority is granted.
7. **Employee eligibility:** Confirm statuses eligible to hold HR authority; proposed compatibility baseline is `ACTIVE` and `ON_LEAVE`.
8. **Assignment/permission administration:** May an assignment be provisioned before any corresponding feature permission is granted?
9. **Dual authority:** Confirm that one user may hold both officer and manager assignments while maker/checker rules remain per record.
10. **Out-of-scope record response:** Approve non-enumerating `404` for confidential individual records while list queries remain silently scoped.

## 15. Affected files anticipated during implementation

This is an impact map, not authorization to edit these files now.

### Shared foundation

- new `src/features/hr-organizational-authorization/*` model, service, controller, routes, validators and tests;
- `src/app.ts` for central administrative route registration;
- `src/features/authentication/auth.middleware.ts` and/or a dedicated identity resolver;
- `src/features/employee/employee.repository.ts` only as needed to provide an exact identity query;
- `src/features/permissions/index.ts` and seed definitions if the administration permission is approved; and
- a new migration only if a neutral table, extra constraint, revocation timestamp or tenant/group key is approved.

### Staff Movement adoption

- `src/features/staff-movement/staff-movement.models.ts`;
- `src/features/staff-movement/staff-movement.scope.ts`;
- `src/features/staff-movement/staff-movement.events.ts`;
- `src/features/staff-movement/staff-movement.service.ts`;
- `src/features/staff-movement/staff-movement.configuration.ts` and routes;
- Staff Movement focused/database/notification tests; and
- local test-access provisioning, without changing production data implicitly.

### HR Analytics adoption and duplicate reconciliation

- `src/dashboard/dashboard.service.ts`, repository, controller and routes;
- `src/dashboard/hr-dashboard/dashboard.routes.ts`;
- uncommitted `src/dashboard/hr-dashboard/hr-organizational-scope.*` files;
- uncommitted `src/dashboard/hr-dashboard/hr-workflow-scope.ts`;
- uncommitted `src/dashboard/__tests__/hr-dashboard.test.ts`;
- uncommitted `migrations/20261205120000-hr-organizational-scopes.cjs`;
- uncommitted HR Analytics test-access provisioning;
- current uncommitted loan, training and onboarding imports of Analytics scope helpers; and
- frontend HR Analytics SBU filter and live test only if the approved D1 option requires a behaviour change.

### Documentation

- this specification after decisions and implementation evidence;
- `docs/HR-ANALYTICS-DASHBOARD.md` without silently rewriting approved D1;
- Staff Movement handover/revision documentation for the shared-service adoption; and
- `docs/PROJECT-TODO.md` after verified implementation, not before.

## 16. Handoff rule

Gbenga and other developers must consume the published shared service contract. They must not create feature-specific HR Officer-to-SBU tables, infer scope from job title/department, or use feature permission as organizational coverage.

Until the shared foundation is implemented and published, Disciplinary Action may define its required permission, authority and subject-SBU checks in its specification, but organizational assignment persistence must remain blocked on this shared architecture.
