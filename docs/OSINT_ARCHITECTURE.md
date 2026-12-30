# ELEVYN.LOG — OSINT Architecture

**Date:** 2026-12-30
**Status:** Implemented (data/management layer; live external collectors are opt-in and tool-dependent)

## Overview

The OSINT Intelligence Centre (`/osint`) is a local-first module inside elevyn.log for
authorized, passive-first investigation management. It does **not** replace the
existing Cybersecurity workspace, Code Audit, Security Center, Terminal approval
gateway, AI provider gateway, or Guard Engine — it reuses them.

Core principles (enforced in code, not just documented):

- **Passive by default.** Investigations default to `passive` collection mode.
- **No assumed authorization.** Creating an investigation records
  `authorization_status = pending`. Active collection jobs stay in the
  `authorized` (awaiting-approval) state until a human explicitly authorizes them.
- **Provenance everywhere.** Every observation and evidence item stores source,
  collector name/version, collection timestamp, and a SHA-256 content hash.
- **No fabrication.** The UI only renders records that exist in the local database.
  Missing data shows honest empty states; a missing result is never presented as
  proof an asset does not exist.
- **No auto-execution, no auto-install.** Nothing runs external commands on its
  own. Tool binaries are detected with `shutil.which` and reported honestly.
- **Secrets stay in the vault.** Provider API keys are referenced by vault secret
  name (`api_key_secret_name`) and resolved through the existing encrypted
  Secrets Vault (Windows DPAPI). Keys are never stored in OSINT tables.

## Components

| Layer | Location | Role |
|---|---|---|
| Database | `backend/app/db/schema.py` (v20) | 10 `osint_*` tables + indexes |
| API | `backend/app/api/osint.py` | 11 endpoint groups under `/api/osint/` |
| Frontend lib | `frontend/src/lib/osint.ts` | Typed API client; normalizes `{investigations,total}`-style responses into `{items,total}` and parses JSON-string fields |
| Frontend page | `frontend/src/app/osint/page.tsx` | 8-tab workstation: Dashboard, Investigations, Entities, Relationships, Observations, Evidence Vault, Providers, Audit Log |
| Navigation | `frontend/src/components/layout/sidebar.tsx` | "OSINT" item in the Security group |

## Data Flow

```
Investigation (draft, passive by default)
  -> Collection jobs (pending; active jobs wait for authorization)
  -> Observations (raw + normalized, source-attributed, hashed)
  -> Evidence items (verified, SHA-256, linked to observations)
  -> Entities + Relationships (graph built only from recorded evidence)
  -> Audit events (every management action logged)
```

The relationship graph is deliberately conservative: a relationship row is only
created through the API with an explicit `source` (evidence reference). The UI
never invents edges from name similarity.

## Separation from CyberSecurity

The existing Cybersecurity module (`cyber_*` tables, `/cybersecurity`) remains the
home for authorized local-lab assessments, tool registry (`cyber_tools`), and
skills (`cyber_skills`). OSINT entities are investigation-scoped (`osint_entities`)
and do not duplicate that registry. Code Audit findings promoted to the Security
Center evidence vault (`sec_*`) are a separate, complementary store.

## Known Limitations

- Live external collectors (Amass, Subfinder, WHOIS/RDAP lookups, threat-intel
  provider calls) are **not executed automatically**. The data model, job
  lifecycle, authorization gate, and provider configuration are implemented and
  tested; wiring a specific collector means registering it (see
  OSINT_TOOL_CATALOG.md), installing it manually, and running it through the
  existing Terminal approval gateway.
- Monitoring rules are stored and listed; the scheduler hook is not yet wired to
  a background runner.
- Report export (PDF/STIX) is not yet implemented; evidence can be exported by
  API consumers from the recorded rows.
