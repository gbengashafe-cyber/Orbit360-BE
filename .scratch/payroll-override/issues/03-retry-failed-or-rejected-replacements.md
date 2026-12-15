# 03: Retry failed or rejected replacements

Triage: ready-for-agent
Status: open

**What to build:** Allow a payroll manager to retry generation after failure or a rejected replacement using the same approved override, without disrupting the effective payroll.

**Blocked by:** 02 — Generate and approve a replacement payroll.

- [ ] A failed generation leaves the approved override available and preserves the effective payroll and loan repayments.
- [ ] A rejected replacement remains recorded, leaves the effective payroll and repayments intact, and allows any user with `MANAGE_PAYROLLS` to retry with the same approved override.
- [ ] Rejection requires a note and retains maker-checker protections and decision history.
- [ ] Only one replacement may await approval during retries, including concurrent attempts; after a replacement is approved, another regeneration requires a new override.
- [ ] API and Authorization Center tests cover failure, rejection, retry, concurrent attempts, notifications and the final approval using a disposable MySQL database.

## Source

Payroll override and replacement approval specification.
