# 01: Request and decide payroll overrides

Triage: ready-for-agent
Status: open

**What to build:** Allow payroll managers to request an override for an approved payroll batch and eligible approvers to approve or reject it in the Authorization Center. Protect the existing payroll while the replacement flow is being built.

**Blocked by:** None (can start immediately).

- [ ] A user with `MANAGE_PAYROLLS` can request an override only for an approved batch, tied to its company and pay period; competing requests cannot create conflicting pending decisions.
- [ ] A user with `APPROVE_PAYROLL_OVERRIDE`, other than the requester, can review and approve or reject the request. Rejections require a note.
- [ ] Authorization Center counts and lists agree and include only requests the current user can decide. The requester cannot approve or reject their own request through any API or UI path.
- [ ] The requester is notified of approval or rejection; rejection notifications include the reason. Requests and decisions remain in the history.
- [ ] Rejecting restores the batch's prior approved status and allows a new override request.
- [ ] A new migration returns existing `PENDING_OVERRIDE_APPROVAL` and `OVERRIDE_APPROVED` batches to `APPROVED`, without deleting payroll, repayment or audit records; they require a new request.
- [ ] Destructive regeneration is blocked until the safe replacement flow is available; approved payroll and loan repayments remain effective.
- [ ] API and Authorization Center tests cover permissions, maker-checker, decision notes, notifications, count/list alignment, concurrent requests and migration against a disposable database.

## Source

Payroll override and replacement approval specification.
