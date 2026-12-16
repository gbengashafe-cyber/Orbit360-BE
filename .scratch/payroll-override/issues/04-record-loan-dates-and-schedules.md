# 04: Record loan dates and period repayment schedules

Triage: ready-for-agent
Status: done

**What to build:** Record when a loan was disbursed and paid off and determine its scheduled instalments for a payroll period, even when its current status has changed.

**Blocked by:** None (can start immediately).

- [x] The authorised loan process records effective disbursement and payoff dates. Payroll generation must not assume a missing date.
- [x] A loan disbursed in October starts deductions no earlier than November; a later agreed start takes precedence. Count the agreed tenure from the first deduction, so 12 instalments starting in November end the following October.
- [x] Fix the inclusive end-month calculation so tenure does not produce an extra instalment. The scheduled instalment is calculated independently of salary proration.
- [x] A payoff during the payroll month excludes that month's instalment automatically. A payoff in a later month does not exclude an earlier period's instalment. No manual payoff-coverage verification is required.
- [x] Verify period eligibility and schedule boundaries for disbursement, later starts, payoff, missing dates and a loan that is paid off after the payroll period.

The selected rule does not check whether a later payoff already covered an unpaid earlier instalment; document that duplicate-collection risk. Outstanding-balance calculation is outside this ticket.

## Comments

Disbursement and payoff require maker-checker approval by a different user with `APPROVE_LOANS`. Effective dates cannot be in the future, and an approved date cannot be corrected. A loan administrator may request an event for their own loan but cannot approve it. Approved loan terms are locked. There are no production records, so a legacy date-recovery workflow is out of scope.

Prorated salary calculation is ticket 05. Verify the full instalment against partial-month and partial-suspension payroll when that calculation is integrated.
