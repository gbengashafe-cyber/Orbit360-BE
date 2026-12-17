@AGENTS.md

## Agent skills

### Issue tracker

Issues are tracked as local Markdown files. See `docs/agents/issue-tracker.md`.

### Triage labels

Local issues use the default triage vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

This repository uses a single-context layout. See `docs/agents/domain.md`.

Reuse approved specifications and handovers; do not create another implementation plan when requirements are already established.

When a proposed requirement contradicts an established and verified business decision, explicitly identify the contradiction, explain the implications, challenge the assumption and obtain clarification before implementing a fundamental workflow change. Do not blindly agree with contradictory requirements.

## Live verification for user-facing changes

Codex and Claude Code must run the local frontend and backend, sign in through the visible application, and exercise each affected user journey using the rendered controls. Inspect desktop and mobile layouts, browser console errors and failed network requests. Confirm writes reach the real backend and survive a page refresh. Use isolated authorised test accounts and remove temporary fixtures after verification.

Report backend automated tests, frontend automated tests, mocked browser tests, live browser tests and product-owner acceptance separately. Record the specific tooling or setup blocker and the journeys still pending whenever a live check cannot run. Fixture responses alone do not establish live acceptance.

## Playwright Core and Edge

Use the exact isolated Playwright Core workflow in `AGENTS.md`. Discover Edge with `Test-Path` against `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` and `C:\Program Files\Microsoft\Edge\Application\msedge.exe`, set `$env:BROWSER_BIN`, start the real backend/frontend, seed the local fixtures, then run from `orbit360-FE`:

```powershell
node tests/staff-movement.live.mjs
node tests/staff-movement.browser.mjs
```

For disposable automated fixtures, finish with targeted cleanup. Use `npm.cmd run seed:staff-movement:fixtures -- --remove` only after verifying that the fixture set contains no product-owner manual acceptance records. The tests use isolated OS-temporary browser profiles and real UI/API/MySQL traffic. Never use a personal browser session or bypass security restrictions. Generated `test-results/` is ignored; reusable tests and `playwright-core` dependency files remain tracked. The developer handles all staging, commits and pushes.

## Test-data integrity

Automated tests may delete only records they explicitly created or uniquely own. Never use broad notification dedupe patterns, delete unrelated development data, or remove product-owner manual acceptance fixtures. Use targeted, repeatable cleanup by tracked IDs or exact owned entity identifiers. Report unintended data changes immediately and do not fabricate or reconstruct missing history without evidence and explicit authorisation.

---

@AGENTS.md

Follow the imported backend instructions and their authoritative documentation references. Do not duplicate project history or infer approval from existing code.
