# Staff Movement portal implementation and acceptance

| Screen                | Audience and source                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portal landing        | Employee personal initiated and incoming lists; HR accessible requests; assigned queue for eligible reviewers; configuration for eligible managers. Query scoped totals independently of page size.               |
| New request and draft | Eligible employee selects their own voluntary path; scoped HR and HOD paths use current assignments. Choose employee, assignment, dates and justification, compare and confirm before submission.                 |
| Request details       | Re-fetch the authorized request, render snapshots, permitted actions, current stage and redacted or internal history as returned. Decisions use the displayed revision, structured evidence and required reasons. |
| Configuration         | Company configuration permission and active linked identity. Maintain available master data, headcounts, versioned stages, principal assignments and time-bound delegates via existing configuration endpoints.   |

Use shared shell, contextual tabs, responsive form sections and tables, shared statuses and Lagos dates. The request collection handles drafts, filtered lists, detail, patch and revisioned commands. A narrow read-only portal context supplies authoritative intake choices without granting configuration access. Keep input after validation failures; handle stale revisions by reloading and requiring a fresh decision. Show distinct loading, unavailable and empty states. Prevent concurrent clicks. Notification links open an authenticated request detail. Public HR documents lack movement-specific access control, so movement document selection and file access stay disabled.

Acceptance covers the five initiation paths, scoped tabs and options, comparison, revision and duplicate conflicts, independent review, conditional and exception actions, configuration lifecycle and notification destinations. Exercise tests, lint, builds and responsive browser checks. Manual acceptance requires representative organization and authority fixtures; the later execution lifecycle stays outside these screens.

## Implemented routes and API mapping

| Route                 | Backend                                                                                                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/staff-movement`     | `GET /api/v1/staff-movement/requests/options` returns current scope and selection data. The request list supports accessible, assigned, initiated, incoming and personal drafts views. Each summary uses its own authorized list total.                                         |
| `/staff-movement/new` | Create a draft with POST on the collection. The four-step form preserves state between steps and saves through the normal draft endpoint. Submit from the saved revision with any required initiating HOD evidence.                                                             |
| `/staff-movement/:id` | GET details, PATCH form and POST revisioned actions. Assignment snapshots and review evidence follow the detail response. Unavailable or revoked access produces an error.                                                                                                      |
| Configuration tab     | Existing configuration routes provide category updates for platform administrators, company reference data, position headcount checks, dated assignments, delegations and version publication or retirement. A separately assigned independent HR reviewer is a request action. |

### Supporting documents

Intake accepts existing HR document UUIDs only when the document has public access. Unknown or private UUIDs fail validation. The HR document collection permits other employees to view public documents, and the upload controller stores files under public/documents. Neither the collection nor its file delivery verifies current movement participation. Revoking a reviewer's movement authority removes their request access but cannot revoke their independent access to public documents. The portal provides no movement document picker, upload, preview or download. Existing references remain intact during edits.

### Manual acceptance setup

1. In local development use an eligible linked employee and user account in one company, two real departments, and a designation in the receiving department. Retain missing position, grade or branch values for manual HR verification.
2. Give the configuration operator the existing MANAGE_STAFF_MOVEMENT_CONFIGURATION permission through the normal administration process. In Configuration, assign currently valid HODs for both departments, HR Officer and Head of HR. HODs and HR reviewers require REVIEW_STAFF_MOVEMENT; Head of HR and optional approvers require APPROVE_STAFF_MOVEMENT. A supervisor title grants no HOD authority.
3. Create a workflow for an active category and publish a version with HR preliminary, current HOD, receiving HOD, HR recommendation and Head of HR in order. For conditional verification add executive and financial stages, select supported flags and assign eligible principals with matching scope. Use an independent eligible reviewer for HR-initiated requests and test both current and revoked delegation with separate accounts.
4. Sign in as each participant and open the same request from their permitted portal or notification. Compare revisions, evidence, outcomes and sparse employee history. Verify withheld private notes, missing headcount handling, duplicate action protection and unmodified employee assignments. Approval retains the active slot; use the authorized audited cancellation action for eligible pilot cleanup.

## Initial verification (27 November, before manual remediation)

On 27 November 2026, all 33 focused MySQL Staff Movement tests and all 199 backend tests passed. The lookup regression compares incoming rows with independently queried subject-owned requests made by someone else. Backend TypeScript compilation and Swagger YAML parsing passed. A read-only check found zero fixture companies matching the workflow suite naming pattern in orbit360_dev. No migration or persistent pilot permissions were needed.

All 11 frontend unit tests passed. Targeted ESLint returned zero errors and one existing router Fast Refresh warning. Repository-wide frontend lint still reports 123 errors and 24 warnings. The frontend production build passed with bundle-size and browser-data warnings. Both repository diff checks passed.

Headless Chrome exercised the production bundle at 1280px and 390px with isolated HTTP fixtures. It verified employee navigation and scope, draft field retention, active-slot conflict, HR initiation options, configuration visibility, loading and denied reads, error retry, seven review-stage interactions, duplicate confirmation and stale-revision refresh. The real MySQL suite separately exercises business authorization, assignments and actual workflow writes. A signed-in, end-to-end pilot against representative company data and product-owner visual acceptance remain pending.

## Initial working-tree inventory (27 November)

### Orbit360-BE

```text
 M docs/NOTIFICATION-WORKFLOW-MAP.md
 M docs/STAFF-MOVEMENT-SPEC.md
 M src/features/staff-movement/__tests__/staff-movement.workflow.test.ts
 M src/features/staff-movement/staff-movement.requests.ts
 M src/features/staff-movement/staff-movement.routes.ts
 M src/swagger/index.yaml
?? docs/STAFF-MOVEMENT-PHASE-3.md
?? src/features/staff-movement/staff-movement.portal.ts
```

### orbit360-FE

```text
 M src/components/system/status.js
 M src/notifications/destination.js
 M src/pages/Layout.jsx
 M src/pages/authorization-center/index.jsx
 M src/pages/index.jsx
 M src/pages/notifications/NotificationCenter.jsx
?? src/api/staff-movement.service.js
?? src/pages/staff-movement/Configuration.jsx
?? src/pages/staff-movement/Decision.jsx
?? src/pages/staff-movement/MovementPage.jsx
?? src/pages/staff-movement/RequestForm.jsx
?? src/pages/staff-movement/contract.js
?? src/pages/staff-movement/contract.test.js
?? src/pages/staff-movement/fields.jsx
?? src/pages/staff-movement/useRead.js
?? tests/staff-movement.browser.mjs
```

## Manual acceptance remediation

The live report identifies premature workflow resolution on draft creation, insufficient draft management, empty organization choices and inconsistent controls. Move workflow resolution to submission, allow partial identified and authorized drafts, add a personal Drafts tab and audited discard, and use a shared stepper and dropdowns. Inspect the local organization and explicitly seed only development master data. Verify against real MySQL and actual browser login, including a refresh, scoped conflicts, withdrawal and independent review. Record automated and live evidence separately.

### Local manual acceptance setup (28 November 2026)

Draft creation previously resolved the published version and required a complete assignment in storage. The two local test companies had no published workflow or explicit movement authorities. The forward migration `20261127180000-staff-movement-incomplete-drafts.cjs` permits incomplete drafts. Submission checks category, fields, reviewers and the published version. The Drafts tab includes the maker's count, Continue Editing and confirmed Discard Draft. Submitted statistics exclude drafts. The four-stage shared Stepper, shared Select and searchable Combobox retain values and validate dependent assignments.

The initial inspection found no movement branch, location, grade, cost centre, legal entity, position or approved headcount rows. Designations come from existing department job roles. Managers come from eligible company employees. Company 3 has two eligible employees, leaving one choice after excluding the subject. Company 1 had four eligible employees. Positions use an actual department and designation. Branches and cost centres have no legal-entity foreign key, so the UI filters by company only. HR verifies missing current assignment and headcount data.

From Orbit360-BE in PowerShell, set `$env:NODE_ENV='development'` and run `npm.cmd run seed:staff-movement:dev`. The seed added 19 records in each of companies 1 and 3 in local orbit360_dev. Each received three branches, two locations, five grades, three cost centres, two legal entities, two positions and two headcount allocations of three. A second run created zero. Company 1 positions use HR and Admin / Operations. Company 3 uses its existing Group - Human Resources department and two distinct designations. Employee assignments remain business-owned. To clean up later, run `npm.cmd run seed:staff-movement:dev -- --cleanup` with the same environment. Preserve the ownership manifest in node_modules/.cache/orbit360. Cleanup refuses changed or referenced records. The manual acceptance masters remain available.

1. Sign in as an authorized configuration administrator for the target company. In Authorization Center verify the Staff Movement configuration permission. In Staff Movement open Configuration.
2. Open HOD assignments. Add eligible, explicitly approved current and receiving HODs for the corresponding departments with effective dates. Existing supervisor status confers no authority.
3. In approver assignments add the eligible HR officer for preliminary and recommendation stages and a separate Head of HR. Assign executive and financial principals if the configured optional stages can run. Check company, department, validity and maker independence. The HR accounts are in company 3 and the employee/supervisor accounts in company 1. They cannot form a single cross-company chain.
4. In Workflows choose an active category, add the workflow, open its versions, choose New workflow version, retain all five required stages in order and set any approved executive/financial conditions. Review, confirm and Publish version. Keep exactly one applicable version for the category. For HR-initiated drafts use the independent reviewer appointment before submission. No permanent workflows or principals were created by the seed.
5. Save a voluntary draft, refresh and reopen through Drafts. Submit after configuration, follow the independent reviewers through My approvals and the Notification Center, then verify the outcome. HR and Finance must confirm production master data. Product-owner acceptance remains separate.

Lookup verification through the authenticated portal-options service returned all 3 branches, 2 locations, 5 grades, 3 cost centres, 2 legal entities and 2 positions to each named test user. After excluding the subject, the two company 1 users each had 3 manager choices and the company 3 users each had 1. None of the four accounts had configuration management access. Use a separately authorized company administrator for the setup steps above.

### Remediation verification (28 November 2026)

Each result below is recorded separately. The full backend suite (`npm test`) and full frontend build were not re-run in this pass.

| Check                                                                         | Result                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend focused tests (`staff-movement.workflow.test.ts`, real MySQL)         | 7 of 7 passed. Covers a draft saved without a published workflow, reopening and editing it with the saved step, submission blocked when none is published, blocked with two conflicting published workflows, and the workflow version frozen at a valid submission. |
| Backend TypeScript (`npx.cmd tsc --noEmit`)                                   | No errors.                                                                                                                                                                                                                                                          |
| Frontend unit tests (`node --test src/pages/staff-movement/contract.test.js`) | 6 of 6 passed.                                                                                                                                                                                                                                                      |
| Frontend ESLint (`src/pages/staff-movement`, `Stepper.jsx`)                   | No errors or warnings.                                                                                                                                                                                                                                              |
| Live browser test                                                             | Passed. See below.                                                                                                                                                                                                                                                  |
| Product-owner acceptance                                                      | Pending.                                                                                                                                                                                                                                                            |

The live run used headless Chrome against the local backend (port 3000) and Vite frontend (port 5173). From Orbit360-BE in PowerShell, set `$env:SM_LIVE_BROWSER='1'` and point `$env:BROWSER_BIN` at a Chrome executable. Then run `node -r ts-node/register/transpile-only --test --test-force-exit --test-name-pattern="live portal" src/features/staff-movement/__tests__/staff-movement.workflow.test.ts`. The test creates isolated companies and accounts, then deletes them. It signs in through the visible login page and passed in 103 seconds:

1. Draft created, refreshed, reopened and edited. The searchable picker was used, the Review step was checked at 390px, and submission without a published workflow showed "Staff Movement is not yet configured for submission".
2. With two matching published workflows, submission failed closed ("Conflicting published"). After one was retired, the request submitted, received an `ORB/SM/` reference and persisted after a refresh.
3. An unrelated user was refused. The HR reviewer opened the request from My approvals and from the Notification Center.
4. Forward, Endorse, Accept, Recommend and Approve were each completed by a separate scoped user, ending at "Approved. Implementation is pending." The employee record and payroll rows were unchanged.
5. Independent HR review was confirmed: the maker could not act and the assigned alternate reviewer could.
6. Audited draft discard succeeded and the employee slot was reusable.

A read-only check after the run found zero fixture companies, zero `@example.invalid` users and no remaining test request.

Expected HTTP 409 responses occurred for the blocked submissions and the active-slot conflict. Two expected 404 responses came from the unrelated user opening the request. The first run also logged four 404 responses from reviewers immediately after their own decision. Reviewer read access then covered only the stage currently awaiting that reviewer. After Forward, Endorse, Accept or Recommend, the detail page reload therefore failed with "Movement request not found", although the decision succeeded.

### Reviewer access after deciding (28 November 2026)

Product decision: reviewers keep read-only access to a request after recording a decision. `roleAccess` in `staff-movement.participants.ts` now adds a `decided` flag. It applies when the user has an `sm_approval_decisions` row on the request and still holds the permission for that stage's authority: REVIEW_STAFF_MOVEMENT for HOD and HR officer stages, APPROVE_STAFF_MOVEMENT for approver stages. Removing that permission or deactivating the account removes the access. Past deciders get no actions, do not appear in My approvals, and do see the request in the accessible list. Their detail view includes the same internal decision history, audit trail and submission versions that current reviewers see. Users outside the chain still receive 404.

The routine approval regression test now checks this for the current and receiving HODs after Accept. Both get a detail view with no actions, the request is in their accessible list and absent from their assigned list, and a further Endorse is rejected. The unrelated user still receives 404. After the change, all 7 focused backend tests passed and TypeScript compiled. The live browser test passed again in 106 seconds with no post-decision 404 responses. Afterwards, zero fixture companies, zero `@example.invalid` users and no test requests remained. ESLint reports no new errors in the changed code. Repository-wide Staff Movement lint still reports existing complexity and formatting errors.

Still pending: manual configuration of the real local companies (steps above) and a signed-in pass by the product owner.

### Files in the working trees after remediation

`git status --short --untracked-files=all`, including earlier Phase 3 work, on `amelia/phase-2` in each repository.

**Orbit360-BE**

```text
 M AGENTS.md
 M CLAUDE.md
 M docs/NOTIFICATION-WORKFLOW-MAP.md
 M docs/STAFF-MOVEMENT-SPEC.md
 M package.json
 M src/features/staff-movement/__tests__/staff-movement.workflow.test.ts
 M src/features/staff-movement/staff-movement.intake.ts
 M src/features/staff-movement/staff-movement.models.ts
 M src/features/staff-movement/staff-movement.participants.ts
 M src/features/staff-movement/staff-movement.requests.ts
 M src/features/staff-movement/staff-movement.routes.ts
 M src/features/staff-movement/staff-movement.transitions.ts
 M src/swagger/index.yaml
?? docs/STAFF-MOVEMENT-PHASE-3.md
?? migrations/20261127180000-staff-movement-incomplete-drafts.cjs
?? src/db/seed-staff-movement-dev.ts
?? src/features/staff-movement/staff-movement.portal.ts
```

**orbit360-FE**

```text
 M AGENTS.md
 M CLAUDE.md
 M DESIGN.md
 M src/components/shared/combobox.jsx
 M src/components/system/index.js
 M src/components/system/status.js
 M src/notifications/destination.js
 M src/pages/Layout.jsx
 M src/pages/authorization-center/index.jsx
 M src/pages/index.jsx
 M src/pages/notifications/NotificationCenter.jsx
?? src/api/staff-movement.service.js
?? src/components/system/Stepper.jsx
?? src/pages/staff-movement/Configuration.jsx
?? src/pages/staff-movement/Decision.jsx
?? src/pages/staff-movement/MovementPage.jsx
?? src/pages/staff-movement/RequestForm.jsx
?? src/pages/staff-movement/contract.js
?? src/pages/staff-movement/contract.test.js
?? src/pages/staff-movement/fields.jsx
?? src/pages/staff-movement/useRead.js
?? tests/staff-movement.browser.mjs
?? tests/staff-movement.live.mjs
```
