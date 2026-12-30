# ELEVYN.LOG — OSINT Security Model

**Date:** 2026-12-30

## Threat Model

elevyn.log is a local-first desktop application. The backend binds to
`127.0.0.1:8000` only. The OSINT module adds investigation data (targets,
observations, evidence) to the local SQLite database; it does not add any new
network listener.

## Controls

### Passive-first collection
- Investigations default to `investigation_type = passive` and
  `collection_mode = passive`.
- `authorization_status` defaults to `pending`. Entering a target never implies
  ownership or permission.

### Authorization gate for active validation
- A collection job with `collection_mode = authorized_active` on an
  investigation whose `authorization_status` is not `authorized` is created in
  status `authorized` (awaiting approval) with `authorization_granted = 0`.
- `POST /api/osint/collection-jobs/{id}/authorize` is the only way to flip
  `authorization_granted` to 1, and it rejects passive-mode jobs (400).
- Jobs never execute by themselves; even authorized jobs require explicit
  execution through the existing Terminal approval gateway
  (`terminal_approvals`), consistent with code-audit/cyber scans.

### Scope enforcement
- Scope is stored per investigation (`scope_definition`) and returned by the API
  so any future collector can validate targets server-side before running.
- Deleting an investigation deletes only OSINT metadata rows (foreign-key
  cascades inside `osint_*` tables). It never deletes source files, evidence
  files on disk, or unrelated local data.

### Local API protection (existing, reused)
- Loopback-only CORS (`localhost`/`127.0.0.1`/`[::1]` origins, any port) handled
  in `backend/main.py` middleware, which also answers preflight requests.
- Non-loopback `Host` headers are rejected (DNS-rebinding protection).
- Non-loopback `Origin` headers are rejected (403 `origin_forbidden`).
- `Sec-Fetch-Site` is intentionally not used as a blocker: the frontend
  (`localhost:3000`) legitimately appears cross-site to the backend
  (`127.0.0.1:8000`); the Origin check above is the precise control.

### Secret handling
- Provider API keys are never stored in `osint_provider_configs`; only the vault
  secret name (`api_key_secret_name`) is stored. Resolution goes through
  `app/services/secrets_vault.py` (Windows DPAPI at rest, honest
  `insecure_base64` fallback flag).
- API responses never include key material. MCP/OSINT serialization exposes only
  secret names/references.

### Evidence integrity
- Observations and evidence items carry SHA-256 hashes computed over the raw
  observation + source + timestamp, so later tampering is detectable.
- Evidence rows are append-oriented: the API exposes create/list only (no silent
  overwrite endpoint).
- Every investigation action can be recorded in `osint_audit_events`
  (actor, action_type, decision allow/deny/require_approval, reasons, metadata).

### What is explicitly NOT implemented
- No OS-level sandbox. The backend (and any future approved tool execution via
  the Terminal gateway) runs with the user's token. This limitation is stated in
  the UI and in Diagnostics.
- No exploitation, credential theft, persistence, evasion, or unauthorized
  access capabilities. OSINT here is passive intelligence management.
- No automatic tool installation (`shutil.which` detection only).
