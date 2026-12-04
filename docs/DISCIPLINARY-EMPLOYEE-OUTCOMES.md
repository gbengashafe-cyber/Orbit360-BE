# Approved disciplinary outcomes

`disciplinary_employee_outcomes` is the authorised employee-history ledger. It reuses the existing `employees.id` relationship and links every row to the originating case and immutable approved report version. It stores historical decision text and custom `Others` text so later configuration changes do not rewrite history.

Only an `APPROVED` report version can create rows, and creation occurs in the same transaction as the approval action. The unique `(case_id, report_version_id, decision_name)` index makes approval retries idempotent. Multiple compatible decisions create separate rows. Decisions named `Further Investigation` are excluded from final outcomes. Findings with no substantiated or partially substantiated allegation create one `EXONERATED` history row, not a sanction.

Declined, returned, draft, pending and unsubstantiated reports do not create sanction rows. No salary, grade, employment-status, termination or restitution mutation is performed. Implementation status is recorded for downstream authorised processes.
