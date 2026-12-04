# Disciplinary Action RBAC

The module uses the existing authenticated `req.user` session and job-role permission records. It does not create a parallel login, role, or permission system.

| Existing permission | Intended business role | Backend capability |
| --- | --- | --- |
| `INITIATE_DISCIPLINARY` | Internal Control, Internal Audit, HR Officer | Create, edit own drafts, submit and view permitted records |
| `VIEW_DISCIPLINARY` | HR Manager and explicitly authorised viewers | View permitted cases, reports, history and analytics |
| `MANAGE_DISCIPLINARY` | HR Officer | Manage assigned/permitted cases, investigations, hearings, decisions and implementation |
| `APPROVE_DISCIPLINARY` | HR Manager | Review, approve, decline and return reports within department scope |
| `ADMINISTER_DISCIPLINARY` | Authorised Disciplinary Administrator | Configuration only; this permission is not used to expose case content |

Route middleware enforces a permission on every current disciplinary endpoint. Service checks additionally enforce tenant/company scope, initiator ownership for drafts, assignment/permitted access, state transitions and self-approval prevention. Approval uses the submitted report version selected inside the transaction and rejects non-pending reports.

Sensitive investigation, defence, witness and HR-note endpoints are not exposed by the current API surface. Future endpoints must use `MANAGE_DISCIPLINARY`/`VIEW_DISCIPLINARY` plus field-level serializers; initiators must receive workflow metadata only unless a separate permission is granted.

## Limitations requiring follow-up

- Existing job-role permission seed data must be mapped to the names above before deployment; the backend does not infer permissions from display-role text.
- Manager organisational scope currently falls back to the authenticated department for approval-only users. Branch and multi-level organisational scopes need an approved existing scope relation before being added.
- Configuration CRUD and the remaining hearing/implementation endpoints still need their own routes and permission guards. Evidence upload/download now uses the guarded private-storage endpoints and the same permission model.
- Frontend role simulation is not consulted by the backend and must not be used as an authorization source.

The HR Officer enters and submits operational records. The HR Manager authorises the submitted report within scope. Review decisions carry the reviewed report-version ID. Administrative configuration access alone grants no disciplinary workflow authority. The live case-queue denials and outstanding positive-role tests are recorded in DISCIPLINARY-E2E-REPORT.md.
