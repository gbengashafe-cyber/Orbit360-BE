# Disciplinary Action verification — 1 December 2026

**Release decision:** Hold. The fictional end-to-end workflow and isolated live browser/database fixture pass. The separately running Orbit360 browser acceptance remains blocked by the browser access host.

## Executed checks

| Check | Result |
|---|---|
| Frontend production build and backend TypeScript build | Passed after the fixes |
| Frontend disciplinary and notification unit tests | 30 passed |
| Frontend bundled fictional integration fixture | Passed initiation for Control and Audit, hearing and findings, decision fields, multiple decisions, submission, approval, history, decline and page states |
| Backend focused tests | 15 passed against an isolated fictional MySQL schema, including HTTP routes, tenant isolation, approval races, implementation and closure |
| Targeted Disciplinary Action lint | Backend service and workspace lint pass. Frontend changed files pass. ESLint still emits the existing module-type warning for the backend config |
| Full repository lint | Backend still reports unrelated legacy errors. Frontend legacy lint debt remains separately tracked |
| Live application probes | Running frontend returned HTTP 200. Running backend returned expected HTTP 401 without authentication. Browser automation host was unavailable |

## Scenario coverage

All numbers refer to the requested acceptance scenarios. None has a confirmed full-stack pass in this run.

| Scenarios | Evidence and outstanding checks |
|---|---|
| 1–7 | Control and Audit initiation, draft editing and submission exercised with fixtures. Officer initiation, database employee lookup, private multi-file storage and live submissions unverified. Upload accepts one file per request. |
| 8–20 | Frontend fixtures exercise hearings, investigations and standard, custom, conflicting and compatible decisions. Server assignment, hearing sessions, defence, individual findings and field persistence lack corresponding dedicated routes. |
| 21–31 | Mock approval, return, decline and history logic have automated coverage. Live submission, repeat corrections, snapshot preservation, exoneration, implementation and closure remain unverified. |
| 32–36 | Notification and SLA helper coverage exists. Delivery, organisational scope, analytics, settings persistence and audit integrity remain unverified end to end. |
| 37–44 | Route permission and signature helpers passed. Record-level scopes, self-approval, concurrent updates, duplicate decisions, access to stored files and multipart rejection require isolated HTTP/database tests. |
| 45–47 | Migration rollback, responsive browser layouts and full backend regression remain unverified. Frontend notification tests and both builds ran. |

## Implementation inventory and changes

Existing API operations under /api/v1/disciplinary now include case create/list/detail, draft update, submission, scoped workspace, hearings and hearing proceedings, investigation reports and findings, configuration and dependent options, decisions, consolidated report submission, approval decision, evidence upload/download, outcomes, implementation, closure, analytics and case SLA lookup. The employee outcome ledger and central audit and notification integrations exist in source.

This run modified the disciplinary service, workspace, evidence service, reporting service, focused MySQL test, migration chain, frontend API service, case intake, case management and settings. The live frontend now uses backend employee search and case draft APIs, and the case queue, analytics, history and settings pages have backend entry points. Committee hearing, investigation, decision, report-review and approval screens still contain mock-backed interaction paths and require the next integration slice.

## Role and permission matrix

| Role | Intended grant and scope |
|---|---|
| Internal Control / Internal Audit | INITIATE_DISCIPLINARY, own submissions and drafts |
| HR Officer | INITIATE_DISCIPLINARY and MANAGE_DISCIPLINARY, assigned operational cases |
| HR Manager | APPROVE_DISCIPLINARY and authorised viewing within organisational scope |
| Disciplinary Administrator | ADMINISTER_DISCIPLINARY for configuration |

Authentication middleware, permission guards, case locks, quarantine and submitted snapshots exist. Static inspection found release blockers. The SLA lookup lacks a tenant predicate. Evidence lookup also lacks a tenant predicate. Approval checks the initiator and selects the latest submitted version without verifying the reviewed version and submitter. The generic transition path can bypass approval side effects. Outcome creation can fall back to a substantiated finding without a supporting finding. These controls need correction before real employee data is introduced.

## Database, deployment and rollback

The development migration chain was executed successfully after making the existing HR-document deletion-request migration idempotent. The December disciplinary migrations cover workflow tables, financial fields, evidence scanning metadata, notification category, employee outcomes, audit entities and the decision idempotency index. The two legacy `[timestamp]` migration files are both recorded as applied in this development database and require filename reconciliation before another environment is migrated. Deployment also requires scanner configuration, permission grants, scheduling and replacement of the remaining mock-backed operational screens.

For migration rehearsal, provision a disposable MySQL schema with the application's prerequisite tables and fictional accounts. Verify the connection target and migration history, apply each reviewed migration in timestamp order, and compare indexes, foreign keys and existing enum members before and after. The development chain now completes. Reconcile the duplicate placeholder migration filenames before promoting the chain.

For rollback rehearsal, take a schema and data backup first. Undo only the disciplinary migrations in reverse order in the disposable schema. Check dependent rows and enum values before removing any table, column or enum member. Compare with the baseline and test restoration from backup. Production deployment and rollback approval remain outstanding.

## Live application follow-up, 1 December 2026

The browser-host blocker is resolved for local acceptance. Chrome 158.0.8127.37 aborted during sandboxed process launch (SIGABRT, kill EPERM). With approved execution, Playwright Core launched the installed browser using a disposable profile and reached the actual Vite app. The login form authenticated against port 3000. From the frontend directory:

```sh
'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' --version
node scripts/test-disciplinary-live-smoke.mjs
ORBIT_TEST_ROLE=employee node --env-file=../Orbit360-BE/.env scripts/test-disciplinary-live-smoke.mjs
ORBIT_TEST_ROLE=supervisor node --env-file=../Orbit360-BE/.env scripts/test-disciplinary-live-smoke.mjs
ORBIT_TEST_ROLE=officer node --env-file=../Orbit360-BE/.env scripts/test-disciplinary-live-smoke.mjs
```

| Acceptance scenario | Result in the running application |
|---|---|
| A. Case management | Officer login passed. Queue visibility failed. No synthetic case was submitted. |
| B. Investigation | Unverified. Operational form still uses local mock state. |
| C. Hearing management | Unverified. Hearing editor still uses local mock state. |
| D. Committee report | Unverified. Officer report preparation and return editing still use local mock state. |
| E. Decisions | Unverified. Decision editor still uses local mock state. |
| F. Pending approvals | Manager queue and decisions now use the server. No live eligible reviewer or submitted version was exercised. |
| G. Finalized records | No live finalization or persistence test. |
| H. Restricted access | Employee and supervisor logged in and were denied the Case Management page after direct navigation. Other permissions, API requests and notifications remain unverified live. |
| I. Layout | Denial message visible at desktop and 390px mobile width. Forms, dialogs, tables and tablet layouts remain unverified. |

Evidence files are in frontend test-results/denied-employee.png and test-results/denied-supervisor.png. No case fixtures were created in orbit360_dev. The existing HR Officer uses Compensation and Benefits Officer and the HR Manager uses Chief Human Resource Manager. Both job roles had zero disciplinary permissions in this database. The business roles are confirmed: officer inputs and submits, manager authorises the submission. Provision isolated test grants before positive acceptance.

Case Management now sends accept and begin-investigation transitions to the API and refetches the queue. Pending Approvals loads a scoped queue, reads submitted snapshots and previous comments, and submits the reviewed version ID. Return requires correction sections and instructions. Generic administrator status alone no longer grants disciplinary access. Draft update and its audit event share a transaction. Report resubmissions have a distinct notification event and version occurrence. Recipient selection supports company and reviewer department restrictions. Assignment, hearing participant delivery, escalation and destination coverage remain open.

### Legacy migration evidence

Git introduced the TypeScript file in 64047bc and the JavaScript file in be3e2a1. Both original up functions created hr_document_deletion_requests and unconditionally added the same five indexes. Both working files now check for the table and for indexes on the same ordered fields. Neither rollback implementation changed. The two exact SequelizeMeta identifiers in orbit360_dev are:

- [timestamp]-create-hr-document-deletion-requests.ts
- [timestamp]-create-hr-document-deletion-requests.js

SHOW INDEX confirmed id, document_or_folder_id, requested_by, reviewed_by, status and deletion_type. The literal placeholder and dual extensions depart from the project's numeric naming convention. Distinct identifiers can execute the same DDL twice on a fresh installation. A table-exists check can conceal column or constraint drift. Current identifiers do not establish which bytes ran or when. Other environments and pre-edit application order are unknown. Preserve both identifiers, files and history. Compare deployment artifacts, SequelizeMeta and SHOW CREATE TABLE per environment. Rehearse the actual runner on a disposable schema. If comparison confirms drift, propose a separately numbered, forward-only correction and obtain approval before applying. No migration was run or edited during this follow-up.

### Verification scope

Frontend disciplinary unit suite: 25 passed. Backend disciplinary suite: 9 passed, 1 opt-in MySQL suite skipped. An attempt to provision its required empty database received MySQL 1044. The standalone bundled frontend fixture failed its draft attachment assertion (expected fictional.pdf). The shared notification regression run included a training test that attempted development database access and failed with EPERM. Running that test unrestricted against development could select a real employee. Use a dedicated fictional schema. Swagger document validation succeeded for 112 documented paths. This does not establish disciplinary endpoint coverage. The module remains in development.

Final checks: frontend production build, backend TypeScript and Git whitespace checks passed. Full frontend lint reported 123 errors and 23 warnings, matching the previously documented totals. Full backend lint reported 99 errors. Focused application-file lint passed. The backend ESLint configuration still emits its Node module-type warning. The new queue query also passed EXPLAIN on orbit360_dev. This schema check did not exercise authorization or a populated report result. Case intake now restores uploaded attachment metadata and remembers completed uploads within a draft save retry. This still needs a live interrupted-upload test.
