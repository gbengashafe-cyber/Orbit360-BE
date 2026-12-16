# Staff Movement business workflow correction — superseded

**Proposed and implemented:** 3 Dec 2026. **Superseded:** 3 Dec 2026. **Final canonical workflow accepted:** 4 Dec 2026. **Status:** not authoritative and removed from the application.

This proposal changed initiation to the destination supervisor, added a current-supervisor release stage, removed receiving-supervisor acceptance and used exact staff-ID lookup. It was based on a misunderstanding of the established business process and must not be used as a requirement, implementation guide or acceptance baseline.

The canonical workflow remains the approved end-of-Revision-6 process:

1. The employee's current supervisor selects an existing direct report and initiates the movement.
2. A scoped HR Officer authorises.
3. A distinct scoped HR Manager authorises.
4. The receiving supervisor accepts or declines.
5. After acceptance, the receiving supervisor confirms actual resumption.
6. The system atomically reassigns the employee, reassigns eligible pending approvals and sends completion notifications.

Declines, returns, resubmission cycles, payroll safeguards, audit history and all approved Revision 1–6 behaviour remain governed by [the canonical revision plan](STAFF-MOVEMENT-REVISION-PLAN.md) and [Revision 6](STAFF-MOVEMENT-REVISION-6.md).

## Recovery record

- The `DESTINATION_SUPERVISOR_TRANSFER` code path, exact lookup and `PENDING_CURRENT_SUPERVISOR_APPROVAL` stage were removed without a migration or historical rewrite.
- The correction-owned synthetic request `ORB/SM/2026/1705` and its exact synthetic employee/user were removed after ownership and path verification.
- Original Revision 6 fixtures, historical decisions and manual acceptance records were preserved.
- The correction-only browser script was removed; future verification must reuse `tests/staff-movement.rev6.live.mjs` and the documented isolated Microsoft Edge procedure.

Future proposals that contradict this verified workflow require the contradiction, consequences and assumptions to be stated explicitly and clarified before implementation.
