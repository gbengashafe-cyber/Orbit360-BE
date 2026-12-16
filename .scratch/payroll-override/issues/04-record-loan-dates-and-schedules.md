# 04: Record loan dates and period repayment schedules

Triage: ready-for-agent
Status: open

**What to build:** Record when a loan was disbursed and paid off and determine its scheduled installments for a payroll period, even when its current status has changed.

**Blocked by:** None (can start immediately).

- [ ] The authorized loan process records effective disbursement and payoff dates; stop payroll generation when a required legacy payoff date is missing until an authorized loan administrator resolves it.
- [ ] A loan disbursed in October starts deductions no earlier than November; a later agreed start takes precedence. Count the agreed tenure from the first deduction, so 12 installments starting in November end the following October.
- [ ] Fix the inclusive end-month calculation so tenure does not produce an extra installment. Use the full scheduled installment for partial-month or partial-suspension pay.
- [ ] A payoff during the payroll month excludes that month's installment automatically. A payoff in a later month does not exclude an earlier period's installment. No manual payoff-coverage verification is required.
- [ ] Verify period eligibility and schedule boundaries for disbursement, later starts, payoff, missing dates and a loan that is paid off after the payroll period.

The selected rule does not check whether a later payoff already covered an unpaid earlier installment; document that duplicate-collection risk. Outstanding-balance calculation is outside this ticket.
