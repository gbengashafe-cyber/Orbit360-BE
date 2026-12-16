# 09: Confirm a paid payroll through maker-checker

Triage: ready-for-agent
Status: open

**What to build:** Let a payroll manager request payment confirmation with a date and reference, and let a different payroll approver confirm the batch as finally paid.

**Blocked by:** 08 — Approve a replacement payroll.

- [ ] A user with `MANAGE_PAYROLLS` requests `PAID` for an approved batch with payment date and reference; a different user with `APPROVE_PAYROLLS` can approve or reject, and rejection requires a note.
- [ ] A pending replacement prevents the original batch from being marked paid. On payment approval, set `PAID` as final and immutable and automatically close any unused override as `CLOSED`, not `CONSUMED`.
- [ ] A paid batch cannot be overridden or regenerated. Later corrections require a separate adjustment process, outside this ticket.
- [ ] Preserve append-only request and decision history and notifications; show eligible pending decisions in the Authorisation Centre.
- [ ] Verify maker-checker, required payment evidence, simultaneous replacement/payment decisions, automatic override closure and paid immutability using a disposable database.
