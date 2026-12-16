# Resignation Management

Status: ready-for-agent

## Problem Statement

Employees and HR need a clear way to manage resignation, notice, departure, clearance and outstanding obligations without treating an unresolved loan or asset as a reason to leave the departure date undecided. The existing exit workflow uses approval and rejection semantics that do not express the agreed distinction between an employee's declared date, notice assessment and clearance. Staff also need reliable access scheduling, accountability and a history of decisions.

## Solution

An employee records a resignation and declares their last working date. The date and subsequent employee changes take effect immediately in the workflow; notice, financial settlement and clearance are assessed separately. Departure and administrative closure are distinct: obligations may remain active after departure and may be transferred to an accountable ongoing process. HR coordinates independent decisions, and employees and responsible teams see the information and actions relevant to them.

## User Stories

1. As an employee, I want to submit my own resignation, so that my intention to leave is recorded.
2. As an employee, I want to choose my last working date, so that I can state when I intend to leave.
3. As an employee, I want to choose today, so that I can declare an immediate departure.
4. As an employee, I want past dates disallowed in self-service, so that a current submission is not mistaken for a historical entry.
5. As HR, I want the date the organisation received the resignation recorded, so that notice can be assessed.
6. As an employee, I want a provisional warning about a possible notice shortfall before submission, so that I understand the potential consequence.
7. As an employee, I want to submit when notice terms are unavailable, so that missing data does not block my resignation.
8. As HR, I want missing notice terms flagged, so that I can establish the applicable requirement.
9. As HR, I want to verify notice terms against the employee's contract, so that the assessment reflects the applicable terms.
10. As HR, I want to record the notice requirement, assessed shortfall and decision basis, so that the assessment is understandable.
11. As an authorised reviewer, I want to independently review the notice assessment, so that the outcome is checked.
12. As an employee, I want notification of a possible shortfall, so that I am aware before an assessment becomes final.
13. As an employee, I want the assessment outcome and any applicable amount or waiver communicated, so that I understand my obligations.
14. As HR, I want an authorised notice waiver recorded with a reason and independent review, so that exceptions are accountable.
15. As Finance, I want to assess any payment in lieu separately, so that no automatic penalty or deduction is imposed.
16. As an employee, I want to change my declared date myself, so that my current intention is reflected immediately.
17. As HR, I want prior dates and their authors retained, so that the history is clear.
18. As HR, I want notification of a changed date, so that I can reassess notice and coordinate departure.
19. As an employee, I want an earlier notice assessment retained and reassessed after a date change, so that outdated conclusions are not silently reused.
20. As an employee, I want to change my date through the end of my current declared day, so that I can update my plans before departure.
21. As HR, I want one active resignation case per employee, so that dates and departure actions do not conflict.
22. As an employee, I want to correct non-date information with history retained, so that errors can be addressed.
23. As a reviewer, I want affected decisions flagged for re-review when relied-upon information changes, so that unrelated clearance is not unnecessarily reset.
24. As an employee, I want to request withdrawal before the end of my declared day, so that HR can consider my request to stay.
25. As an employee, I want to request withdrawal while a date change is being handled, so that overlapping requests do not prevent me from acting.
26. As an employee, I want to change my date while withdrawal is pending, so that my current departure plan stays accurate.
27. As HR, I want withdrawal independently reviewed and authorised, so that the outcome is accountable.
28. As an employee, I want the withdrawal outcome and reason communicated, so that I understand the decision.
29. As HR, I want approval of withdrawal to cancel departure and scheduled deactivation while retaining history, so that the employee can remain.
30. As HR, I want the declared date and access schedule to remain in force while withdrawal is pending or declined, so that an unresolved request does not silently change them.
31. As HR, I want requests after departure handled through an authorised correction or re-employment process, so that the ordinary withdrawal flow is not misused.
32. As a clearance owner, I want standard supervisor, IT, Finance and HR checks, so that departure obligations are identified.
33. As a clearance owner, I want to mark a check not applicable with a reason, so that irrelevant work does not block closure.
34. As HR, I want each item assigned to a responsible person or team with a target date, so that ownership is clear.
35. As an employee, I want to see my items, responsible teams, status and required actions, so that I can contribute to clearance.
36. As an employee, I want to supply information or evidence, so that the responsible team can review it.
37. As a clearance owner, I want to review evidence and request more information, so that an upload does not automatically resolve an item.
38. As a clearance owner, I want to record how an item was resolved and attach evidence when appropriate, so that the outcome can be understood.
39. As HR, I want overdue items escalated to the responsible team and HR, so that they receive attention.
40. As HR, I want departure to proceed while clearance remains open, so that outstanding assets or loans do not indefinitely delay the date.
41. As a clearance owner, I want to request a waiver with a reason, so that an obligation can be considered for release.
42. As an independent authorised HR approver, I want to approve or decline waivers across obligation types, so that a waiver has accountable authorisation.
43. As HR, I want to consult the relevant team before deciding a waiver, so that the decision can account for its expertise.
44. As HR, I want to authorise transfer of an unresolved obligation to an accountable ongoing process, so that recovery can continue after departure.
45. As a receiving owner, I want the transferred obligation, next action and process reference recorded, so that responsibility is clear.
46. As HR, I want a transferred obligation to remain outstanding, so that transfer is not mistaken for resolution or forgiveness.
47. As HR, I want administrative closure only when each applicable item is resolved, waived or authorised for transfer, so that unowned obligations are not lost.
48. As a receiving team, I want my process to own subsequent follow-up and escalation, so that transferred work remains actionable.
49. As HR, I want to record evidence received through an approved external channel after departure, so that clearance can continue without restoring access.
50. As an employee, I want to see processing and clearance progress separately, so that I understand both the date and outstanding work.
51. As an employee, I want my account cutoff shown at the end of my declared day in Africa/Lagos time, so that I can plan handover.
52. As IT, I want the cutoff rescheduled immediately on a date change, so that access follows the current declaration.
53. As HR and IT, I want urgent alerts for imminent changes and failed schedule updates, so that I can intervene.
54. As an employee, I want my changed date retained even if scheduling fails, so that a technical failure does not silently change my declaration.
55. As HR, I want an independent authorised approver to grant a time-limited access exception with a reason and expiry, so that an urgent business need can be handled.
56. As HR, I want an access exception to affect access only, so that it does not silently change employment or the departure date.
57. As IT and HR, I want failed deactivation retried and alerted until resolved, so that unintended access does not go unnoticed.
58. As an employee, I want to be notified of my scheduled cutoff and changes, so that I can prepare.
59. As IT, I want a restoration request after approved withdrawal if the account is already disabled, so that authorisation can be verified before restoring access.
60. As HR, I want employment status to follow the current declared date independently of clearance, so that departed employees are not shown as active because of an open obligation.
61. As HR, I want to record the actual last day worked separately and explain differences, so that the history reflects both plan and fact.
62. As an employee, I want notification when HR records a different actual last day worked, so that I am informed.
63. As HR, I want an authorised correction or decision recorded where needed, so that a difference does not silently alter the declared date or access schedule.
64. As Finance, I want final settlement and loan arrangements tracked separately with restricted detail, so that authorised users can continue work after departure.
65. As an employee, I want my own feedback and decision outcomes visible, so that I can understand what I submitted and what was decided.
66. As HR, I want exit feedback and internal discussions restricted, so that sensitive information is protected.
67. As a recipient, I want actionable notifications without sensitive financial or internal reviewer details, so that I know when to act without unnecessary disclosure.
68. As HR, I want to enter a historical resignation received outside the system with evidence, source, actual receipt date and the employee's stated date, so that legitimate late entries are captured.
69. As HR and IT, I want historical entries reviewed before deactivation automation, so that late entry does not unexpectedly disable an account.
70. As an employee, I want to be notified of a historical HR entry if I still have access, so that I know it was recorded.
71. As HR, I want existing cases preserved and unresolved cases reviewed during rollout, so that old decisions are not silently reclassified or used to trigger deactivation.
72. As an auditor, I want decisions, changes, evidence and authorised corrections retained under the organisation's policy, so that the record is accountable.
73. As an administrator, I want ordinary deletion prevented, so that withdrawal and correction preserve history.
74. As an employee with HR permissions, I want another eligible person to review my own case, so that I cannot decide it myself.
75. As HR, I want missing independent approvers escalated for coverage, so that the separation of duties is not bypassed.

## Implementation Decisions

- Scope is employee-initiated resignation. Record the employee's declared last working date immediately; only the employee changes their proposal through ordinary self-service. Preserve all prior dates and actors. A historical HR entry records the employee's stated date, not an HR-selected replacement.
- Replace rejection of the resignation or date with separate notice assessment, correction, escalation and accountable clearance outcomes. Employee date changes take effect immediately, including during pending withdrawal; do not retain the earlier date-approval gate. Review the existing in-progress changes carefully rather than assuming they express the agreed policy.
- Store organisation receipt date, notice terms and assessment basis, decisions and independent reviewers. Notify the employee of provisional shortfall and final outcome. Do not automatically impose a charge, calculate a definitive liability, deduct wages or withhold pay. HR and Finance apply approved policy and legal guidance; waiver requires a reason and independent review.
- Represent processing, declared departure, clearance, employment status and administrative closure separately. Clearance starts with supervisor, IT, Finance and HR checks; each has an owner, target date, status, evidence and decision history. Record resolution, not-applicable reason, waiver or authorised transfer distinctly. HR authorises waivers and transfers; the waiver approver differs from the requester. A transferred obligation remains outstanding in a real receiving process with an owner, reference and next action.
- Restrict each employee to one active case. Support correction history and targeted re-review of decisions affected by changed information. Prevent ordinary deletion; apply the organisation's retention policy and preserve existing records. Review unresolved legacy cases; do not automatically reclassify or trigger deactivation from historical entry.
- Withdrawal can be requested through the end of the current declared day, including during a date change. A separate reviewer and authoriser decide; only approval cancels scheduled departure and deactivation. A pending or declined request leaves the current schedule in force. Later return or correction is an authorised separate process.
- Schedule application deactivation for the end of the current declared day in Africa/Lagos time. Reschedule immediately after changes, verify scheduling, and alert HR and IT for imminent changes or failures. Retry failed deactivation and surface unresolved failures. An independent HR approver can grant a reasoned, expiring access exception; it does not alter employment or the declared date. A pending withdrawal does not grant an exception. IT verifies any restoration after approved withdrawal if deactivation has occurred.
- Update employment status as the declared day ends, subject to authorised correction or decision. Record actual last day worked separately and notify the employee of a difference; that record alone does not alter the declared date or access schedule.
- Enforce role and responsibility based access, self-decision prohibition and separate reviewer/authorizer identity. Escalate lack of an eligible independent approver. Restrict financial amounts to the employee and authorised HR/Finance; restrict feedback to its employee and authorised HR. Keep internal discussion private and notification content appropriately minimal.
- Update the employee and administrative interfaces, notifications and the relevant existing exit API and persistence boundaries. Integrate continuing obligations with an accountable receiving process; do not close an obligation merely by assigning it.

## Testing Decisions

- Test externally observable behaviour and authorisation rather than internal implementation details. Prefer the existing application API boundary for the end-to-end domain workflow, including persistence, audit history, notification outcomes and concurrent conflicting actions.
- Cover submission, immediate and changed dates, missing notice terms, provisional and final assessments, independent decisions, corrections and targeted re-review, withdrawal and overlapping requests, clearance resolution/waiver/transfer, closure, access restrictions and legacy safeguards.
- Exercise the existing scheduled deactivation processing boundary with a controlled clock, including Africa/Lagos end of day, earlier and later changes, imminent or passed cutoff, failure, retry, exception expiry, withdrawal and restoration requests.
- Use existing exit access, date-change, account-deactivation and notification tests as prior art, adapting expectations that conflict with this specification.
- Verify user-facing journeys using the rendered frontend and real backend, including desktop and mobile, relevant roles, refresh persistence, console errors and failed requests. Report automated, mocked, live and product-owner acceptance separately under project instructions.

## Out of Scope

- Employer-initiated termination, retirement and other non-resignation departures.
- Automatic legal determination of notice liability, a universal penalty formula, automatic wage deduction or bypass of authorised settlement.
- Defining a fixed retention period, resolving jurisdiction-specific legal questions, or implementing a general debt-recovery system without an accountable receiving process.

## Further Notes

- This specification supersedes earlier discussion of approving a proposed date: the employee-declared date and later changes take effect immediately. Notice assessments and waivers remain independently reviewed.
- HR and legal advisers must validate applicable notice, settlement, deduction and retention rules for the relevant contracts and jurisdiction. The system must retain an unresolved assessment without blocking the resignation.
- Maintain the canonical cross-repository backlog and preserve existing work in progress. Do not assume uncommitted exit work represents an approved product decision.
