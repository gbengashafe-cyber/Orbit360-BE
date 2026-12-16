# 08: Approve a replacement payroll

Triage: ready-for-agent
Status: open

**What to build:** Let an eligible checker decide a replacement in the Authorisation Centre. Approval atomically activates it, supersedes the original, switches repayments and consumes the override.

**Blocked by:** 07 — Generate a pending replacement payroll.

- [ ] A user with `APPROVE_PAYROLLS`, other than the replacement generator, can approve or reject it. The override approver may check the replacement if they did not generate it; rejection requires a note.
- [ ] Approval atomically makes v2 current and approved, makes v1 superseded, switches batch-scoped repayments, consumes the override and preserves old records and audit history.
- [ ] Rejection leaves v1 current, releases the export guard and keeps the approved override reusable. Generating another replacement re-engages the guard.
- [ ] Authorisation Centre counts, lists and decisions match checker eligibility. Enable the user-facing regeneration flow only when this path is complete.
- [ ] Verify approval, rejection, notification, audit, current views, rollback and concurrent decisions using service and interface tests and a disposable database.
