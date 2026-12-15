# 02: Generate and approve a replacement payroll

Triage: ready-for-agent
Status: open

**What to build:** Let a payroll manager use an approved override to generate a replacement, while the approved payroll and loan repayments continue to apply until another approver approves the replacement. Switch the effective records atomically and preserve history.

**Blocked by:** 01 — Request and decide payroll overrides.

- [ ] Any user with `MANAGE_PAYROLLS` can generate a replacement using an approved override for its company and pay period; an override cannot authorize another company or period.
- [ ] A maximum of one replacement is pending at a time, including under concurrent generation attempts; a generator cannot approve or reject their own replacement.
- [ ] A payroll approver who approved the override can approve the replacement if they did not generate it.
- [ ] Original approved payroll, payslips and loan repayments remain effective throughout generation and while the replacement is pending or rejected.
- [ ] Replacement approval atomically makes its payroll and repayments effective and preserves the previous records as history; historical or pending records do not double count in payroll views, reports or repayment consumers.
- [ ] Existing payroll reads, staff-movement guards and Authorization Center decisions use the correct effective or pending records and respect their existing permissions.
- [ ] A new override is required after replacement approval; concurrent generation and approval cannot create conflicting effective payrolls.
- [ ] API and Authorization Center tests exercise the complete approved path, authorization, retained history, rollback and concurrency using a disposable MySQL database.

## Source

Payroll override and replacement approval specification.
