# 03: Record suspension dates and pay terms

Triage: ready-for-agent
Status: done

**What to build:** Let authorised HR staff record and retrieve the dates and pay percentage of a paid, unpaid or partially paid suspension through the existing authorised HR process, so payroll can determine pay for a period.

**Blocked by:** None (can start immediately).

- [x] Record suspension start and end dates and a pay percentage, preserving history needed for past payroll periods.
- [x] Use the existing authorised HR process and its approval and access controls; do not expose sensitive employee information unnecessarily.
- [x] Verify full-pay, unpaid and partial-pay suspension records and missing or invalid dates and percentages through the authorised workflow.

Suspension requests carry the company snapshot and versioned terms. Approved records support amendment, recall and pre-start cancellation; closed records are immutable and open suspensions block transfers. A recall derives reinstatement from the approved end date, and paid payroll remains unchanged. Payroll calculation using this history is ticket 05.

The workflow is documented in the [employee suspension specification](../../../docs/EMPLOYEE-SUSPENSION-SPEC.md).
