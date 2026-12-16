# Employee suspension specification

## Purpose and scope

The suspension workflow records approved suspension dates and pay terms, controls when the employee's status changes, and preserves the history needed for payroll. HR submits changes through employee maintenance and another authorised user makes the decision in the Authorisation Centre.

The suspension workflow and storage are implemented. Applying the recorded terms to payroll calculations remains part of [payroll ticket 05](../.scratch/payroll-override/issues/05-calculate-period-eligible-payroll.md); see the [payroll override specification](../.scratch/payroll-override/spec.md) for the wider payroll rules.

## Access and decisions

- Access is restricted to users with employee-management permission and the employee's company scope. The company on a suspension and its requests is a snapshot of the employee's organisation when the request is made.
- A different authorised user must approve or reject a request. An employee cannot review their own suspension. Rejection requires a note.
- Pending requests do not change approved suspension terms. The existing approved terms continue to apply until a request is approved.
- Only one employee-maintenance request may be pending for an employee at a time. A new suspension cannot be requested while another employee-maintenance request is pending, and an approved suspension waiting to start blocks new employee-maintenance requests.
- Each change to an existing suspension records its base version. On approval, the system locks and revalidates the record; if the version or company has changed, the request is marked `STALE` and the approved terms remain unchanged. Other validation failures leave the request to be resolved through the existing process.

## Terms and requests

Suspension dates are inclusive. The start date is required; the end date may be unknown. The pay percentage is a whole number from 0 to 100: 0 means unpaid, 100 means full pay, and values between them mean partial pay. A known end date cannot precede the start date. Suspension periods for the same employee cannot overlap, including historical closed periods; cancelled periods do not prevent a new period.

| Request | Effect when approved |
| --- | --- |
| `CREATE` | Creates an approved suspension with its dates, pay percentage and company snapshot. |
| `AMEND` | Replaces the approved dates or pay percentage. An amendment does not itself reinstate an employee whose suspension has started. |
| `LIFT` | Records an earlier last suspension date for an employee whose suspension has started. The employee is eligible for reinstatement on the following day. |
| `CANCEL` | Cancels an approved suspension before its start date. The cancelled record is retained as history. |

Requests retain the full requested terms. The approved suspension holds a single `endDate`: the last approved end date. A pending amendment or recall does not alter it. If an amendment to an already approved recall changes the end date, the derived reinstatement date changes only when that amendment is approved.

## Status and reinstatement

An approved suspension is `ACTIVE` while scheduled or in force. On its start date, the background job sets the employee's status to `SUSPENDED`; it also processes overdue changes. Dates are evaluated in the `Africa/Lagos` time zone. Processing is asynchronous, so the status changes when the job runs on or after the effective date.

For an approved `LIFT`, the job closes the suspension after its end date and changes the employee to `ACTIVE` if they are still suspended and no later suspension is in force. Reinstatement is derived from `endDate + 1`; no separate reinstatement date is stored. A closed suspension is not processed again.

When a suspension reaches its end without an approved recall, HR must request reinstatement through the existing employee-maintenance approval process. Reinstatement cannot be approved while a suspension is still ongoing; HR can request an early `LIFT` instead. Approved reinstatement closes the completed suspension. Closed or cancelled suspensions cannot be amended, recalled or cancelled again.

An employee cannot transfer while an approved suspension remains open. The suspension must first be closed; its company snapshot and history remain associated with the original company.

## Payroll and history

- Approved terms are the source for the planned calendar-day suspension proration. Pending or rejected terms must not affect payroll.
- Historical payroll calculations must include applicable closed suspensions and exclude cancelled suspensions.
- A change affecting a period with a `PAID` payroll batch is allowed, but it must not alter that paid payroll. Affected paid periods are recorded on the request.
- Payroll calculation from suspension history is not delivered by this workflow alone. Its implementation and verification are tracked in ticket 05.
