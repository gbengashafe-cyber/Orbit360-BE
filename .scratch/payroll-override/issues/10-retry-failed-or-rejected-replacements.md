# 10: Retry failed or rejected replacements

Triage: ready-for-agent
Status: open

**What to build:** Let a payroll manager retry after failed generation or a rejected replacement using the same approved override, without disrupting the effective payroll.

**Blocked by:** 08 — Approve a replacement payroll.

- [ ] A failed generation leaves the override approved and preserves effective payroll and repayments.
- [ ] A rejected replacement remains in history, leaves v1 effective and allows any `MANAGE_PAYROLLS` user to retry with the same override.
- [ ] Maintain one pending replacement under concurrent attempts, maker-checker, decision notes and the export guard across each attempt.
- [ ] Consume the override only when a replacement is approved; later regeneration then requires a new override.
- [ ] Verify failures, rejection, reuse, concurrent attempts, notifications and final approval using a disposable database.
