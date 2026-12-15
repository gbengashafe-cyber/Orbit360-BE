# Orbit360 backend agent instructions

These instructions apply to every task in `Orbit360-BE`.

## Authoritative sources

Read only the sources relevant to the task, starting with:

- `docs/PROJECT-TODO.md` for cross-repository status, ownership and sequencing;
- `docs/ARCHITECTURE.md` for current boundaries and unresolved architecture;
- `docs/ENGINEERING-STANDARDS.md` for security, data, verification and Git rules;
- `docs/INTEGRATION-STRATEGY.md` for paired FE/BE integration;
- `docs/REGRESSION-TEST-PLAN.md` for test evidence and closeout; and
- the applicable approved feature specification or handover.

Frontend work also follows `../Orbit360-FE/DESIGN.md`, the sole design-system authority. Do not create a competing architecture, backlog, design system or implementation plan when an approved source already exists.

## Working rules

- Inspect the implementation and working tree before editing. Ask only when a material decision, contradiction, destructive action or new authority is required.
- Keep scope narrow, preserve unrelated work and avoid unnecessary refactoring.
- Respect module ownership. Do not implement another developer's module or reopen accepted behavior without a verified issue or approved improvement.
- Shared HR organizational authorization is paused under lead-developer coordination. Do not adopt `review/shared-hr-authorization`. `users.employee_id` remains authoritative; D2 and dedicated database isolation remain unresolved.
- Preserve route -> controller -> service -> repository/model boundaries. Reuse shared authentication, permissions, notifications, responses and infrastructure.
- Authenticate protected routes, require feature permission, then enforce record/relationship/organizational scope, account eligibility, workflow stage and maker/checker rules. Never trust client identifiers for authority.
- Never edit an applied migration. Use forward migrations, preserve data/history, inspect rollback behavior and use owned fixtures with exact cleanup.
- Never expose credentials or secrets. Use configured environment loading and least privilege.
- Agents do not stage, commit, push, merge or deploy unless explicitly authorized.

## Verification and closeout

Run focused checks and the relevant repository regression described in `docs/REGRESSION-TEST-PLAN.md`. User-facing workflows require actual FE/BE/MySQL browser verification; mocked tests are separate evidence. Report commands, results, unrun checks, database/fixture impact, product acceptance status and exact Git status without overstating completion.

Keep reports concise and evidence-based. Reference canonical documents instead of repeating project history.

### Self-test trigger

If the user asks exactly: `AGENTS PROJECT-SELF TEST`
Respond with exactly: `NODEJS_AGENTS_LOADED`
