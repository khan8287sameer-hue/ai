# ARTEX Integration — Test Report

**Date:** 2026-12-30

## Backend integration tests (elevyn side)

File: `backend/tests/test_artex_integration.py` — **13 passed**

- Loopback config default + non-loopback rejection
- Health probe: reachable (mock transport), unreachable (honest error, no raise)
- Permissions: passive dispatch allowed; active requires authorized
  investigation + per-job grant; passive authorize rejected at API level
- Role mapping (planner/worker/researcher/explorer/verifier/retester)
- Compatibility matrix completeness (30 capabilities, classes A–G)
- Sync planning idempotence (create/skip, de-duplication)
- Adapters preserve provenance + SHA-256 hashing, value normalization
- API: `/api/artex/status` (honest unreachable), `/api/artex/capabilities`,
  `/api/artex/sync-plan`

Full elevyn suite: **366 passed, 1 skipped** (353 prior + 13 ARTEX).

## Frontend checks

- `npx tsc --noEmit` — clean
- `npx eslint` on changed files — 0 errors (fixed entity/quotes findings and a
  ternary syntax error caught by live browser testing)
- Production build — passes, 29 routes including `/artex` and `/integrations`
- Browser (in-app Chromium):
  - `/artex` — 0 console errors; shows UNAVAILABLE + exact start command while
    the Docker image build is pending; capabilities table renders from API
  - `/integrations` → ARTEX Engine tab — 0 errors; honest status card with
    vendored commit, start command, Refresh button wired to the real API
  - All 24 pre-existing routes re-checked: 0 console errors (terminal
    `searchParams`/prerender errors fixed and re-verified)

## ARTEX native tests

Vendored tree contains 1,473 `*_test.go` files. They were **not** executed in
this session: the host has no Go toolchain, and `go test` inside Docker is
part of the image-build/QA follow-up (see limitations). No ARTEX test result
is claimed.

## Live ARTEX service test (2026-12-30, verified)

- Docker daemon started locally (Docker Desktop).
- `docker compose up -d --build postgres artex artex-runner` from the vendored
  source: **`artex:local` and `artex-runner:local` images built** (Go server +
  embedded Next.js UI, digest-pinned bases).
- First start hit ARTEX's fail-closed isolation self-test: Windows build
  contexts materialize `skills/` group/other-writable. Fixed without weakening
  isolation — `chmod -R go-w /app/skills` (documented patch in
  `ARTEX_PATCH_HISTORY.md`, applied to the Dockerfile for permanence).
- Stack after fix: `artex-artex-1` Up on `127.0.0.1:8787`, runner healthy,
  postgres healthy. Direct probe: `GET http://127.0.0.1:8787/api/health`
  → `200 {"ok":true}`; `/api/ready` → ready.
- Through elevyn proxy: `/api/artex/status` → `reachable: true`;
  `/artex-api/health` → `200 {"ok":true}`; `/artex-app` → proxied ARTEX HTML.
- Browser: elevyn `/artex` page embeds the ARTEX console; the ARTEX setup
  wizard ("Set initial password") renders **inside elevyn** with 0 console
  errors. A gzip double-decode bug in the proxy was found by this test and
  fixed (`content-encoding` stripped on proxied responses).

## Security checks performed

- Non-loopback `ARTEX_BASE_URL` rejected by default (unit test + live API).
- elevyn loopback Origin/Host guard + CORS preflight verified for fan-out
  requests from `localhost:3000` (covered by `test_local_guard.py`).
- No secrets in code, docs, or API responses (vault-reference pattern only).
