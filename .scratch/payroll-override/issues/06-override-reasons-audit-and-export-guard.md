# 06: Record override reasons and enforce the export guard

Triage: ready-for-agent
Status: open

**What to build:** Require a reason for an override request, preserve append-only lifecycle events, and prevent official payroll export while a request or replacement is in the protected part of its workflow.

**Blocked by:** 01 — Request and decide payroll overrides.

- [ ] Require and retain the requester's reason; preserve maker-checker rules, decision notes, history and notifications.
- [ ] Implement append-only application audit events for requests, decisions, regeneration, supersession and payment, with actors and applicable reasons; document the required restricted database write privileges.
- [ ] Move the official generated-payroll CSV download behind a permission-checked backend endpoint that enforces the override/replacement export guard. Normal authorised payroll viewing and separate uploaded report downloads remain available.
- [ ] Block exports while an override is pending or approved before its first replacement decision, and whenever a replacement is pending. Rejection releases the block; creating another replacement reapplies it.
- [ ] Verify permission checks, reasons, append-only behaviour, CSV guard transitions and separate viewing through service and interface tests.
