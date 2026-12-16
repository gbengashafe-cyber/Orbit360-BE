# 01: Request and decide payroll overrides

Triage: ready-for-agent
Status: resolved

**What to build:** Allow payroll managers to request an override for an approved payroll batch and eligible approvers to approve or reject it in the Authorisation Centre. Protect the existing payroll while the replacement flow is being built.

**Blocked by:** None (can start immediately).

- [x] A user with `MANAGE_PAYROLLS` can request an override only for an approved batch, tied to its company and pay period; competing requests cannot create conflicting pending decisions.
- [x] A user with `APPROVE_PAYROLL_OVERRIDE`, other than the requester, can review and approve or reject the request. Rejections require a note.
- [x] Authorisation Centre counts and lists agree and include only requests the current user can decide. The requester cannot approve or reject their own request through any API or UI path.
- [x] The requester is notified of approval or rejection; rejection notifications include the reason. Requests and decisions remain in the history.
- [x] Rejecting restores the batch's prior approved status and allows a new override request.
- [x] A new migration returns existing `PENDING_OVERRIDE_APPROVAL` and `OVERRIDE_APPROVED` batches to `APPROVED`, without deleting payroll, repayment or audit records; they require a new request.
- [x] Destructive regeneration is blocked until the safe replacement flow is available; approved payroll and loan repayments remain effective.
- [x] Verify permission middleware, persisted notification delivery and Authorisation Centre UI behaviour. Service-level MySQL tests cover maker-checker, decision notes, persisted notifications, count/list alignment, concurrent requests and migration; separate tests exercise the route permission middleware and render the Authorisation Centre details and decision behaviour.

## Source

Payroll override and replacement approval specification.
