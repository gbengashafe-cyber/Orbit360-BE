# 04: Record loan dates and period repayment schedules

Triage: ready-for-agent
Status: open

**What to build:** Record when a loan was disbursed and paid off and determine its scheduled instalments for a payroll period, even when its current status has changed.

**Blocked by:** None (can start immediately).

- [ ] The authorised loan process records effective disbursement and payoff dates; stop payroll generation when a required legacy payoff date is missing until an authorised loan administrator resolves it.
- [ ] A loan disbursed in October starts deductions no earlier than November; a later agreed start takes precedence. Count the agreed tenure from the first deduction, so 12 instalments starting in November end the following October.
- [ ] Fix the inclusive end-month calculation so tenure does not produce an extra instalment. Use the full scheduled instalment for partial-month or partial-suspension pay.
- [ ] A payoff during the payroll month excludes that month's instalment automatically. A payoff in a later month does not exclude an earlier period's instalment. No manual payoff-coverage verification is required.
- [ ] Verify period eligibility and schedule boundaries for disbursement, later starts, payoff, missing dates and a loan that is paid off after the payroll period.

The selected rule does not check whether a later payoff already covered an unpaid earlier instalment; document that duplicate-collection risk. Outstanding-balance calculation is outside this ticket.
