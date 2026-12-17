# Orbit360 regression test plan

**Status:** G1 test policy, 15 December 2026. This is the authoritative regression strategy. [FULL-REGRESSION-TEST-PLAN.md](FULL-REGRESSION-TEST-PLAN.md) remains the current feature-by-feature execution ledger and evidence history.

## 1. Evidence model

Report these layers separately:

| Layer | What it establishes | What it does not establish |
| --- | --- | --- |
| Static checks | Syntax, types, lint rules, formatting and buildability | Runtime behavior or authorization |
| Unit/service tests | Isolated policy and transformation behavior | Mounted routes, real DB or browser behavior unless explicitly integrated |
| Integration/database tests | Real route/service/database contracts and constraints | Rendered UI or product usability |
| Security regression | Denied and permitted access boundaries | Complete feature workflow unless all transitions are covered |
| Mocked browser tests | Deterministic presentation/interaction logic | Real API, authentication or persistence |
| Live browser tests | Rendered FE -> actual BE -> MySQL behavior | Product-owner acceptance or untested roles/states |
| Product/design review | Approved usability, hierarchy and wording | Automated correctness or production readiness |
| Staging/release verification | Environment-specific deployment readiness | Other environments or future changes |

A build is not an end-to-end pass. A previous checkpoint remains evidence only for behavior unaffected by later changes.

## 2. Risk-based selection

Every change receives focused verification. Expand to broader regression when it affects:

- authentication, permissions, identity or record scope;
- shared middleware, API client, response/error handling or navigation;
- workflow state, maker/checker, concurrency or notifications;
- migrations, constraints, permission catalogs or seed data;
- shared UI components, tokens, formatting or app shell;
- cross-module dashboards, queues, counts or exports; or
- a previously accepted workflow.

When uncertain, test the consumer set rather than only the changed file.

## 3. Standard commands

Run from the relevant repository with the intended environment recorded.

### Backend

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run lint
git diff --check
```

The full backend lint command currently has inherited debt. Report its exact result and run focused changed-source lint; new violations are not accepted. Do not weaken rules or rewrite unrelated files to manufacture a green result.

### Frontend

```powershell
npm.cmd run lint
npm.cmd run build
git diff --check
```

The frontend currently has no unified `npm test` script. Run relevant checked-in Node tests explicitly until G2 defines a supported runner, for example:

```powershell
node --test src/api/notification-query.test.js src/notifications/destination.test.js src/notifications/realtime-presentation.test.js src/pages/staff-movement/contract.test.js
```

## 4. Security matrix

For each protected list, detail and mutation, cover applicable cases:

- unauthenticated;
- inactive or revoked account/session;
- missing feature permission;
- permission without record/organizational eligibility;
- owner versus another employee;
- assigned supervisor versus unrelated supervisor;
- authorized versus unauthorized SBU/department;
- correct versus wrong workflow stage;
- maker attempting checker action;
- direct API manipulation of IDs and filters;
- list/count/detail/action consistency;
- notification recipient eligibility and confidential links; and
- immediate revocation followed by a new request.

Do not infer employee identity from email. Use `users.employee_id` and fail closed when required identity is missing.

## 5. Workflow matrix

For every changed workflow, verify:

- create/draft/submit paths and validation;
- every approve, reject, return, cancel or resubmit transition;
- stale revision and duplicate/concurrent action behavior;
- persisted state after refresh;
- audit actor, time and reason;
- maker/checker and participant separation;
- correct notifications once per business occurrence;
- negative transitions from the wrong stage; and
- exact cleanup of owned disposable records.

Completed features are not reopened unless a change affects them or a verified defect/approved improvement exists.

## 6. Live browser verification

User-facing or workflow behavior must be exercised through installed Microsoft Edge using an isolated temporary profile and actual frontend, backend and local MySQL. Do not attach to a personal profile, intercept requests or replace backend responses in a live test.

The live check records:

- paired FE/BE commits and database name;
- accounts/roles and exact disposable fixtures;
- rendered controls used for the journey;
- network failures and browser console errors;
- database persistence after refresh/account switch;
- authorized and denied variants;
- cleanup and stopped services; and
- screenshots only when useful and free of secrets.

Existing live scripts include Staff Movement, Notification workflows, Employee Dashboard, HR Analytics, Leave security and Loan reviewer scope. Their presence is not proof that they passed in the current checkout.

## 7. Responsive, accessibility and UX checks

For affected screens, test the widths required by the feature specification, including narrow mobile and desktop. Check:

- no horizontal overflow or hidden required action;
- keyboard order, visible focus and escape/close behavior;
- accessible names, labels and error association;
- status meaning beyond color;
- loading, empty, error, denied and long-content states;
- zoom/text scaling where risk warrants it;
- `DESIGN.md` component/token compliance; and
- clear, task-appropriate copy and feedback.

Automated accessibility and screenshots can support, but not replace, human product/design review.

## 8. Migration and data verification

Migration changes require:

- applied-file integrity and ledger comparison;
- dependency/order and duplicate-name checks;
- upgrade from the supported checkpoint;
- schema, index, constraint and permission-catalog verification;
- row-count/data reconciliation where applicable;
- rollback inspection even when rollback is not executed;
- fresh disposable bootstrap when the repository supports it; and
- proof that fixtures refuse unintended databases and clean only owned rows.

Risky rollback/restoration additionally requires stopped writers, a certified backup, explicit preconditions and immediate stop on unexpected state.

## 9. Minimum closeout report

Every closeout states:

1. exact files and behavior changed;
2. exact commands executed and results/counts;
3. security and workflow cases exercised;
4. live browser, responsive and accessibility evidence;
5. database/migration/fixture impact and cleanup;
6. inherited failures or unrun checks with reasons;
7. product acceptance status;
8. remaining debt, decisions and blockers; and
9. exact `git status --short` for both repositories when work is cross-repository.

Never convert “not run,” “blocked,” “mocked,” “previously passed” or “developer reported” into a pass.

## 10. G2 automation candidates

G2 may automate command orchestration, changed-file lint, test discovery, route-security inventory, API caller/route comparison, migration integrity, fixture guards, design-pattern lint, accessibility smoke tests and evidence summaries.

Human review remains mandatory for product intent, access matrices, ambiguous migration data, visual hierarchy, workflow usability, product acceptance, production backup approval and release authorization.
