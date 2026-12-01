@AGENTS.md

Follow the imported project instructions and consult the canonical backlog at `docs/PROJECT-TODO.md` before feature development. Reuse approved specifications and handovers; do not create another implementation plan when requirements are already established.

## Live verification for user-facing changes

Codex and Claude Code must run the local frontend and backend, sign in through the visible application, and exercise each affected user journey using the rendered controls. Inspect desktop and mobile layouts, browser console errors and failed network requests. Confirm writes reach the real backend and survive a page refresh. Use isolated authorized test accounts and remove temporary fixtures after verification.

Report backend automated tests, frontend automated tests, mocked browser tests, live browser tests and product-owner acceptance separately. Record the specific tooling or setup blocker and the journeys still pending whenever a live check cannot run. Fixture responses alone do not establish live acceptance.

## Playwright Core and Edge

Use the exact isolated Playwright Core workflow in `AGENTS.md`. Discover Edge with `Test-Path` against `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` and `C:\Program Files\Microsoft\Edge\Application\msedge.exe`, set `$env:BROWSER_BIN`, start the real backend/frontend, seed the local fixtures, then run from `orbit360-FE`:

```powershell
node tests/staff-movement.live.mjs
node tests/staff-movement.browser.mjs
```

Always finish in `Orbit360-BE` with `npm.cmd run seed:staff-movement:fixtures -- --remove`. The tests use isolated OS-temporary browser profiles and real UI/API/MySQL traffic. Never use a personal browser session or bypass security restrictions. Generated `test-results/` is ignored; reusable tests and `playwright-core` dependency files remain tracked. The developer handles all staging, commits and pushes.
