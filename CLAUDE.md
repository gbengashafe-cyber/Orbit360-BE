@AGENTS.md

Follow the imported project instructions and consult the canonical backlog at `docs/PROJECT-TODO.md` before feature development.

## Live verification for user-facing changes

Codex and Claude Code must run the local frontend and backend, sign in through the visible application, and exercise each affected user journey using the rendered controls. Inspect desktop and mobile layouts, browser console errors and failed network requests. Confirm writes reach the real backend and survive a page refresh. Use isolated authorized test accounts and remove temporary fixtures after verification.

Report backend automated tests, frontend automated tests, mocked browser tests, live browser tests and product-owner acceptance separately. Record the specific tooling or setup blocker and the journeys still pending whenever a live check cannot run. Fixture responses alone do not establish live acceptance.
