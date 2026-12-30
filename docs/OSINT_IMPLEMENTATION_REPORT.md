# ELEVYN.LOG — OSINT Implementation Report

**Date:** 2026-12-30

## 1. Architecture audit findings

- Existing repo already had: FastAPI + SQLite (schema v19, idempotent
  migrations), Next.js 16 frontend, terminal approval gateway, Code Audit
  (tool-backed SAST), Security Center (Guard/Evidence), AI Providers + encrypted
  Secrets Vault (DPAPI), RAG knowledge pipeline, multi-agent orchestration,
  MCP/playbooks, diagnostics, and a protected Dashboard (`/`) and Intelligence
  (`/intelligence`) that were left untouched.
- The existing `cyber_tools`/`cyber_skills` registries were **not** duplicated;
  OSINT uses investigation-scoped tables plus the existing vault/approval
  mechanisms.
- Tool availability on this machine was verified with `shutil.which`:
  Amass, Subfinder, dnsx, SpiderFoot, theHarvester, Recon-ng, Sherlock,
  Photon, nmap, dig, whois, semgrep, bandit, gitleaks, trivy and pip-audit are
  **not installed**. git, curl, nslookup and docker are present. The Python
  `httpx` CLI must not be confused with ProjectDiscovery httpx.

## 2. Files created

Backend:
- `backend/app/api/osint.py` — 11 endpoint groups (investigations, jobs,
  entities, relationships, observations, evidence, providers, audit, dashboard)
- `backend/tests/test_osint.py` — 18 tests, isolated DB

Frontend:
- `frontend/src/app/osint/page.tsx` — 8-tab OSINT workspace
- `frontend/src/lib/osint.ts` — typed client with response normalization

Docs:
- `docs/OSINT_ARCHITECTURE.md`, `OSINT_TOOL_CATALOG.md`,
  `OSINT_SKILL_CATALOG.md`, `OSINT_SECURITY_MODEL.md`,
  `OSINT_API_REFERENCE.md`, `OSINT_DATABASE_SCHEMA.md`,
  `OSINT_USER_GUIDE.md`, `OSINT_TEST_REPORT.md`, this report

## 3. Files modified

- `backend/app/db/schema.py` — schema v20: 10 `osint_*` tables, 20 indexes,
  migration record `(20, "osint_intelligence_centre")`
- `backend/main.py` — import + include OSINT router; loopback CORS/Origin guard
  hardening (preflight handled in guard middleware)
- `frontend/src/components/layout/sidebar.tsx` — "OSINT" nav item (Security group, Globe icon)
- `frontend/src/app/terminal/page.tsx` — Next 16 `searchParams` fix (client-side URL read)
- `frontend/src/app/security/page.tsx`, `frontend/src/lib/security.ts` — list-response normalization fixes found during live QA
- `frontend/src/app/osint/page.tsx`, `frontend/src/lib/osint.ts` — response-shape normalization (`{investigations,…}` → `{items,…}`), JSON-field parsing, defensive state handling

## 4. Database migrations

Schema v19 → v20 adds the 10 OSINT tables listed in
`OSINT_DATABASE_SCHEMA.md`. Migration is idempotent; a pre-existing live DB at
v20 initially lacked `created_at`/`updated_at` on some OSINT tables (created by
an early draft of the schema) — columns were added to both `schema.py` and the
live DB, and the API was corrected to use INTEGER autoincrement IDs (not UUID
strings) for entities/relationships/observations/evidence/jobs/audit rows.

## 5. API endpoint inventory

See `OSINT_API_REFERENCE.md` (11 path groups, 14 operations including PATCH/DELETE).

## 6. Implemented collectors

**None execute automatically.** Implemented instead: the complete data/job/
authorization/provenance layer (investigations, approval-gated jobs,
observations, evidence, entities, relationships, providers, audit, dashboard),
all tested. The first live collectors to wire through the Terminal approval
gateway should be passive web-source collectors (RDAP, CT logs, Wayback CDX,
public DNS via nslookup) since they need no uninstalled binaries.

## 7. Installed vs unavailable tools

See `OSINT_TOOL_CATALOG.md` (verified 2026-12-30). No candidate recon tool is
installed; nothing was auto-installed.

## 8. Operational vs pending skills

**Zero OSINT skills are marked operational.** The catalog in
`OSINT_SKILL_CATALOG.md` lists 20 proposed skills with dependencies and honest
pending/blocked status. The data layer (entities, relationships, confidence,
evidence) that skills will read/write is implemented and tested.

## 9. Security controls

Passive-by-default, server-side authorization gate for active jobs, scope
stored per investigation, SHA-256 evidence hashing, append-only audit events,
vault-referenced provider keys (never stored in OSINT tables), loopback
Origin/Host guard with CORS preflight handling, detailed in
`OSINT_SECURITY_MODEL.md`. No OS-level sandbox is claimed.

## 10. Test results

- `backend/tests/test_osint.py`: **18 passed**
- Live API flow: investigation → entity → relationship → observation →
  evidence (201 after fixing a 16-vs-17 placeholder bug) → dashboard counts
- Frontend: `tsc --noEmit` clean; ESLint clean on OSINT files; browser check
  of all 24 routes shows 0 console errors (terminal fixed; see report above)
- Full suite after OSINT: **353 passed, 1 skipped** (335 Power Pack + 18 OSINT); production build passes all 28 routes including `/osint` and `/terminal`

## 11. Known limitations

- No live external collectors/providers are executed yet (by design until
  tools/keys are configured and runs are approval-gated).
- Monitoring rules are stored but no background scheduler runs them yet.
- Report export (PDF/STIX/CSV) is not implemented; data is API-accessible.
- Entity graph UI is table-based (nodes/edges with evidence); interactive
  zoom/pan canvas is future work.
- Pre-existing unrelated deprecation warnings (pytest-asyncio, Starlette
  TestClient) remain documented, not hidden.

## 12. Manual setup requirements

1. Optional OSINT binaries (Amass, Subfinder, dnsx/httpx from ProjectDiscovery)
   — install manually from upstream releases; elevyn.log will then detect them.
2. Optional provider API keys — add them in **AI Providers → Secrets Vault**,
   then reference the secret name in an OSINT provider config.
3. Optional embeddings for RAG: `ollama pull nomic-embed-text`.

## 13. Git status

All changes are **uncommitted** in the working tree on branch `main`
(last pushed commit `86f2afe`). No commit, push, or deploy was performed.
Awaiting explicit user approval.
