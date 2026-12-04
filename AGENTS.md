# ORBIT 360 Backend Agent Instructions

These instructions apply to the entire backend repository.

## Repository architecture and conventions

- The backend is an Express 5 application written in TypeScript, using Sequelize 6 with MySQL.
- Feature code lives under `src/features/<feature>/`. Follow the existing module boundaries and naming patterns: routes, controllers, services, repositories, models, and validators. Keep HTTP handling in controllers, business transitions in services, and reusable persistence queries in repositories where the feature already uses that layer.
- Register routes in `src/app.ts` and follow the existing route and middleware conventions. Preserve existing authentication, permissions, ownership checks, and response formats.
- Use the shared `ApiResponse` / `ApiError` helpers and existing Zod validation patterns. Do not introduce parallel validation, logging, mail, persistence, or response systems.
- Use TypeScript types that match the persisted model and actual workflow data. Avoid `any` where existing types can express the payload; do not weaken schemas to hide mismatches.
- Sequelize model attributes generally use the existing camelCase convention and are mapped to the database schema by the repository's Sequelize configuration. Pass the transaction through every write that belongs to one business operation.
- Avoid logging personal data, secrets, notification message bodies, complaint contents, or email addresses. Follow the relevant feature's privacy rules.

## Database changes

- Schema changes require a Sequelize CLI migration under `migrations/`, using the repository's `.cjs` migration conventions.
- Migrations should be additive and idempotent where practical, name constraints and indexes explicitly, and keep `down` limited to objects created by that migration.
- Do not use model synchronization or hand-written production schema changes as a substitute for migrations. Do not run migrations, seeds, or destructive database operations unless the user explicitly authorizes them.
- Do not add or alter schema for a feature without identifying the need and obtaining approval when the change exceeds the requested scope.

## Tests and verification

- Inspect existing tests and the feature's current status transitions before changing behavior.
- Add focused tests for changed behavior, including validation, ownership/recipient selection, state-transition conditions, transaction boundaries, and failure handling as applicable.
- Run the focused tests, then `npm test` and `npx.cmd tsc --noEmit` for backend changes when the local environment supports them. Report environmental failures separately from code failures.
- Do not modify tests or fixtures to conceal a failing behavior.

## Project backlog and feature planning

- Before feature development, read the canonical [project backlog](docs/PROJECT-TODO.md) and the relevant feature specification. If no specification exists, record the gap and resolve unclear product decisions before implementing.
- Reuse approved specifications, revision records and handovers. When requirements are established, proceed directly with implementation rather than creating another plan. Create a Markdown plan only for genuinely new or unresolved scope. Update the canonical backlog after completing or partially completing work, including blockers and unresolved product decisions.
- Never mark a feature complete without appropriate verification and recorded results. Do not create a duplicate project backlog.

## Development execution principles

- When a proposed requirement contradicts an established and verified business decision, explicitly identify the contradiction, explain the implications, challenge the assumption and obtain clarification before implementing a fundamental workflow change. Do not blindly agree with contradictory requirements.
- Maintain concise Markdown documentation alongside implementation; update existing canonical records instead of creating redundant documents.
- Avoid repeated discovery and unnecessary approval checkpoints. Ask only for an unapproved product/technical decision, destructive action or authority the task does not already grant.
- Live browser testing against the actual frontend, backend and database remains mandatory for user-facing workflows. Mocked tests are separate evidence, not a substitute.
- Report blockers, unverified functionality and unapproved technical decisions explicitly.
- The developer personally handles all Git staging, commits and pushes. Agents may report commands and status but must not perform those operations unless the developer explicitly changes this rule.

## Notification assessment is mandatory

For every new feature or workflow change, assess its meaningful business events and whether they warrant employee notifications. Identify state transitions, recipients and why they should receive a notification, dispatch timing, message content, category, privacy needs, idempotency, and tests. Report events deliberately excluded and why. Do not invent recipients or product rules; ask for approval when they are unclear.

Before implementing any notification-related work, read [`docs/NOTIFICATIONS.md`](docs/NOTIFICATIONS.md) and follow the Notification Integration Standard there. All modules must reuse the central Notification Center. Do not create module-specific notification tables, services, or APIs.

## Git and workspace safety

- Inspect `git status`, the current branch, repository instructions, and relevant diffs before editing.
- Preserve existing user changes. Never reset, clean, overwrite, revert, stash, or switch branches unless explicitly requested.
- Do not stage, commit, or push without explicit user approval. Do not include unrelated changes in a requested change.
- Make the smallest scoped change that satisfies the request. Do not perform unrelated refactors or opportunistic bug fixes.
- If the requested work requires a broader change, destructive action, or unclear product behavior, report the concrete issue and obtain approval before proceeding.

## Live verification for user-facing changes

Codex and Claude Code must run the local frontend and backend, sign in through the visible application, and exercise each affected user journey using the rendered controls. Inspect desktop and mobile layouts, browser console errors and failed network requests. Confirm writes reach the real backend and survive a page refresh. Use isolated authorized test accounts and remove temporary fixtures after verification.

Report backend automated tests, frontend automated tests, mocked browser tests, live browser tests and product-owner acceptance separately. Record the specific tooling or setup blocker and the journeys still pending whenever a live check cannot run. Fixture responses alone do not establish live acceptance.

## Reusable isolated browser testing

The frontend has a tracked `playwright-core` development dependency and reusable tests at `../orbit360-FE/tests/staff-movement.live.mjs` and `staff-movement.browser.mjs`. They launch the already-installed Microsoft Edge executable with an isolated OS-temporary profile. Never attach to a personal Chrome/Edge session, reuse a personal profile, download or install another browser unnecessarily, or bypass security restrictions.

Discover Edge in PowerShell:

```powershell
$edgeCandidates = @(
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)
$edge = $edgeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge executable not found' }
$env:BROWSER_BIN = $edge
```

Start the backend and frontend in separate terminals:

```powershell
cd Orbit360-BE
npm.cmd run dev
```

```powershell
cd orbit360-FE
npm.cmd run dev -- --host localhost
```

Prepare local Staff Movement access and clean synthetic fixtures before seeding:

```powershell
cd Orbit360-BE
npm.cmd run seed:staff-movement:test-access
npm.cmd run seed:staff-movement:fixtures -- --remove
npm.cmd run seed:staff-movement:fixtures
```

`seed:staff-movement:test-access` is the approved idempotent local role/scope setup; do not revoke it unless requested. The fixture seed refuses a non-local or non-`orbit360_dev` database. Run browser verification from the frontend:

```powershell
cd orbit360-FE
$env:BROWSER_BIN = $edge
node tests/staff-movement.live.mjs
node tests/staff-movement.browser.mjs
```

For disposable automated fixture runs, clean up after the run, including after a failure. Before using the global fixture removal command, verify that the fixture set does not contain product-owner manual acceptance records:

```powershell
cd Orbit360-BE
npm.cmd run seed:staff-movement:fixtures -- --remove
```

The tests use `mkdtemp()` profiles under the OS temporary directory (`orbit-live-browser-rev4-*` and `orbit-movement-rev4-ui-*`) and remove them in `finally`. Frontend `test-results/`, Playwright reports and blob reports are ignored; the reusable `tests/*.mjs`, `package.json` and `package-lock.json` remain tracked. The live test uses the actual frontend on 5173, backend on 3000 and `orbit360_dev`; do not intercept or mock its requests.

## Test-data integrity and cleanup

- Automated tests may delete only records they explicitly created or uniquely own, preferably by tracked primary key.
- Never use broad notification dedupe-key patterns for fixture cleanup; delete exact owned notification IDs or exact owned entity type/id pairs.
- Never delete unrelated local-development records or alter product-owner manual acceptance history.
- Preserve product-owner manual acceptance fixtures unless the product owner explicitly requests their removal.
- Cleanup must be targeted, repeatable and safe after both successful and interrupted runs.
- Report any unintended data change immediately; do not reconstruct missing history without reliable evidence and explicit authorization.
