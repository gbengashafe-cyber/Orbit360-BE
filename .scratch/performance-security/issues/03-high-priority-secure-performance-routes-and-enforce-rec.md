# High priority: secure performance routes and enforce record-level ownership/permissions

Triage: needs-triage
Status: open

Source: [PROJECT-TODO.md, line 106](../../../docs/archive/OLD-PROJECT-TODO.md#L106) — Performance management

## Backlog item

High priority: secure performance routes and enforce record-level ownership/permissions. Local code inspection found no global or route authentication; an unauthenticated HTTP request reached a mocked goal lookup and returned 200. The probe hit a Windows libuv shutdown assertion after its assertion passed, so repeat it in a stable test environment and verify deployment controls. Do not expose performance/appraisal notifications before remediation.

## Comments

