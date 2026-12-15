# Remediation proposal: authenticate the performance router, define explicit permissions for cycle administration and reporting, and enforce owner or assigned-manager checks on each goal and appraisal read and mutation

Triage: needs-triage
Status: open

Source: [PROJECT-TODO.md, line 107](../../../docs/archive/OLD-PROJECT-TODO.md#L107) — Performance management

## Backlog item

Remediation proposal: authenticate the performance router, define explicit permissions for cycle administration and reporting, and enforce owner or assigned-manager checks on each goal and appraisal read and mutation. Confirm manager identity and approval policy before implementation; add unauthenticated, cross-employee, unauthorized-manager and permitted-role regression tests. Current controllers look up records by ID and mutate them without a requester ownership check, so authentication alone is insufficient.

## Comments

