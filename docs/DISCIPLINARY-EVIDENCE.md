# Disciplinary evidence security

Evidence is accepted through `POST /api/v1/disciplinary/:caseId/evidence` as a multipart `file` field with `evidenceCategory` and `description` metadata. The endpoint uses memory buffering with a 50MB limit, validates the extension and file signature, stores under a private path, writes `0600` files, and records an audit event.

Uploads are initially stored under a case-scoped quarantine key with `PENDING_SCAN` status. The repository currently has no malware scanner integration, so downloads intentionally fail until an external scanning worker changes the row to `CLEAN` and sets `verified_at`. This scanner/worker is a production-readiness requirement; no public URL is generated.

Original submission evidence is marked separately and is never overwritten. Supplementary files create new rows and new storage references. Failed database writes remove the staged file. Abandoned draft cleanup should be handled by a scheduled retention job after the product retention policy is approved.

Downloads use `GET /api/v1/disciplinary/evidence/:evidenceId/download`, require an existing disciplinary permission, re-check case access, reject non-clean files, canonicalize the storage path, and stream through Express without exposing the storage reference as a public URL.
