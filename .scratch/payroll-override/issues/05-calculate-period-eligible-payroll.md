# 05: Calculate period-eligible payroll and prorated pay

Triage: ready-for-agent
Status: open

**What to build:** Generate payroll using employees eligible for the requested month, current compensation, calendar-day proration and the period's loan schedule. Stop generation when essential history or available pay is insufficient.

**Blocked by:** 02 — Prepare replacement storage and payroll reads; 03 — Record suspension dates and pay terms; 04 — Record loan dates and period repayment schedules.

- [ ] Include employees employed for any part of the month and assign transferred employees according to the recorded payroll-start period, preventing duplicate SBU payroll.
- [ ] Stop when required historical employment or SBU information is unavailable; HR resolves it through the existing authorised process. Use current compensation.
- [ ] Prorate part-month and paid, unpaid or partially paid suspension earnings by calendar days using recorded pay terms. Stop for an authorised resolution when required suspension dates or pay terms are missing.
- [ ] Recalculate statutory deductions from prorated earnings. For PAYE, multiply the prorated monthly amount by 12, apply the existing annual calculation and divide by 12.
- [ ] Use full scheduled instalments. Block generation if instalments exceed pay available after statutory deductions; do not create partial payroll or repayments.
- [ ] Verify the ticket 04 instalment schedule against partial-month and partial-suspension payroll.
- [ ] Permit generation for any payroll period, subject to the final `PAID` restriction. Verify eligibility, missing history, suspension, proration, PAYE, loans and atomic rollback through service tests and a disposable database.
