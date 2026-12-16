# 07: Generate a pending replacement payroll

Triage: ready-for-agent
Status: open

**What to build:** Generate a pending, batch-scoped replacement under an approved override while the original payroll and repayments remain effective. Keep user-facing regeneration unavailable until replacement approval is complete.

**Blocked by:** 05 — Calculate period-eligible payroll and prorated pay; 06 — Record override reasons and enforce the export guard.

- [ ] Any user with `MANAGE_PAYROLLS` can generate a replacement using an approved override for its SBU and period, linked to its predecessor via `supersedes_batch_id`.
- [ ] Prevent more than one pending replacement, including concurrent attempts. A failed or successful generation does not consume the override.
- [ ] Preserve ambiguous legacy repayments flagged for reconciliation; do not associate or switch them automatically. Prevent duplicate current repayment before reconciliation.
- [ ] Keep v1 payroll, payslips and repayments effective; v2 payroll and repayments are non-current until v2 approval. Reapply the export guard while v2 is pending.
- [ ] Verify eligibility, authorisation, data isolation, concurrency and rollback against a disposable database. Keep the user-facing regeneration guard until ticket 08 is complete.
