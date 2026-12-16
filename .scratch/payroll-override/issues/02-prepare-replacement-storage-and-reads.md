# 02: Prepare replacement storage and payroll reads

Triage: ready-for-agent
Status: open

**What to build:** Prepare payroll and repayment storage to retain an approved batch alongside replacement and historical records. Existing payroll views and staff-movement checks continue to use the correct records. Keep regeneration blocked.

**Blocked by:** 01 — Request and decide payroll overrides.

- [ ] Add a migration and model changes for batch versions in one table, including `supersedes_batch_id`, and retain payroll and repayment history. Enforce one current batch and one pending replacement per SBU and period at the database level. Rollback must not discard historical distinctions.
- [ ] Preserve existing payroll and repayment data and identify the currently effective records during migration. Keep ambiguous repayments unchanged and flag them for manual reconciliation before they can be associated with a batch.
- [ ] Make linked repayment lines for existing and newly generated pending batches effective only on batch approval. Approved batches and their effective repayments remain unchanged.
- [ ] Payroll lists, payslips, totals, reports and staff-movement checks use the correct current records without double counting historical or pending replacements.
- [ ] Existing payroll generation and approval still work, and regeneration remains blocked.
- [ ] Verify migration and relevant reads against a disposable MySQL database, including ambiguous legacy repayments, existing records and effective versus historical data.

The tentative uncommitted migration predates the confirmed pending-repayment rule and must be reviewed and revised before it is applied.

## Source

Payroll override and replacement approval specification; approved split of the original ticket 02.
