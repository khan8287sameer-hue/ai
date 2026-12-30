# ELEVYN.LOG — OSINT Test Report

**Date:** 2026-12-30

## Backend tests

File: `backend/tests/test_osint.py` — isolated temporary SQLite DB per test,
FastAPI `TestClient`, no network/subprocess/provider calls.

```
18 passed
```

Coverage:

- Schema version is 20 after migration
- Investigation CRUD (create/get/list/update/delete, 404 handling)
- Entity creation + duplicate rejection (409) + missing investigation (404)
- Relationship creation between two real entities + filtered listing
- Observation creation preserves source/collector provenance + SHA-256 hash
- Evidence creation computes a 64-hex SHA-256 content hash; listing works
- Passive collection job starts `pending` without authorization
- Active job on an unauthorized investigation is parked (`authorized` status,
  `authorization_granted = 0`) — it can never auto-run
- Authorize endpoint grants active jobs only for authorized investigations and
  rejects passive jobs (400)
- Provider config create + duplicate rejection (409) + listing
- Audit event logging + filtered listing
- Dashboard counts reflect real records only

## Live API verification (manual, this machine)

Against the running backend on `127.0.0.1:8000`:

- All 9 OSINT list/dashboard endpoints returned HTTP 200.
- Full flow executed successfully: create investigation (201) → create entity
  (201) → create relationship (201) → create observation (201) → create
  evidence (201, fixed placeholder-count bug found during this test) →
  dashboard reflects counts (2 investigations, 2 entities, 2 observations,
  1 evidence).

## Frontend checks

- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint src/app/osint/page.tsx src/lib/osint.ts --quiet` — 0 errors
  (fixed effect-setState and `any` findings during QA).
- Browser (in-app Chromium): `/osint` loads with **0 console errors** and
  renders real dashboard data. All 24 application routes were checked in fresh
  tabs; the only errors found were on `/terminal`, fixed separately
  (Next 16 `searchParams` → client-side URL read; see MASTER docs).

## Full-suite status

Backend full suite and frontend build are run as part of the overall Power
Pack QA (see `docs/MASTER_IMPLEMENTATION_STATUS.md` for the current totals).
Pre-existing unrelated warnings (pytest-asyncio loop-scope deprecation,
Starlette TestClient deprecation) remain and are not hidden.
