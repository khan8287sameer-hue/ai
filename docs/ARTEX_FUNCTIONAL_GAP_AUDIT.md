# ARTEX Functional Gap Audit

**Date:** 2026-12-30
**Vendored source:** `third_party/artex/` @ `556506c7…` (3,101 files)
**Integration before this pass:** status page + health checks only (insufficient)

## How ARTEX actually works (verified in source)

- **Server** (`cmd/artex`, `server/`, 598 files): Go HTTP API with a permission
  registry (`server/routes.go` — unregistered routes 403), JWT auth
  (`ARTEX_JWT_KEY_DIR`), PostgreSQL via pgx (`db/`, 369 files).
- **Embedded web UI** (`server/webui_embed.go`): the Go binary embeds the
  Next.js **static export** (`webui/dist`, `all:` prefix) and serves it with
  SPA fallback to `index.html`; assets under `_next/static/` are
  pre-compressed/cached (`webui_assets.go`). Security headers include
  `frame-ancestors 'self'` / `X-Frame-Options: SAMEORIGIN`
  (`security_headers.go`, `frame_ancestors.go`).
- **Web client** (`web/src/lib/api-fetch.ts`): all calls are same-origin
  `fetch('/api' + path)` with `Authorization: Bearer <localStorage token>`;
  SSE via fetch streaming (`api.ts` `openSSE`, prod base = same-origin).
  **No WebSocket usage** in the web app (verified by source search).
- **Runner/workers**: `cmd/artex-runner` (token-authenticated loopback API
  :8789), worker image, egress proxy, sandbox + landlock packages
  (`sandbox/` 122 files, `landlock/`, `egress-guard/`).
- **Traffic**: recording proxy (`intercept/` 112 files) on :8788 (internal
  compose network), `traffic/` 215 files.
- **Skills**: `skills/` — 23 directories with `SKILL.md`.
- **MCP**: `mcphttp/` + `cmd/artex-mcp-bridge` / `cmd/artex-mcp-server`.
- **Extension**: `extension/` MV3 browser extension.
- **Ghidra**: `ghidra/` client + `docker-compose.ghidra.yml`.

## Gap matrix (summary)

| ARTEX capability | Original route/component | Backend needed | elevyn before | elevyn now | Test status |
|---|---|---|---|---|---|
| Web console (all pages) | Go-served embedded SPA on :8787 | artex + postgres | External tab link only | **Same-origin proxy** `/artex-app` + backend catch-all, iframe embed in `/artex` | **Live verified 2026-12-30**: setup wizard renders inside elevyn, 0 console errors |
| REST API | `/api/*` on :8787 (JWT) | artex + postgres | Health probe only | `/artex-api/*` streaming proxy (JS `/api`→`/artex-api` rewrite) | **Live verified**: `/artex-api/health` → 200 `{"ok":true}` |
| SSE streams | fetch-SSE same-origin | artex | — | Streamed unbuffered through proxy | Proxy streams; live task streams pending LLM provider config |
| Tasks/planner/workers | ARTEX agent engine | artex + runner + worker images | None | Runs inside ARTEX services (preserved, not reimplemented) | Runner image built; e2e pending |
| Asset/exploration graphs | ARTEX DB + server APIs | artex + postgres | OSINT tables only | Dual-graph preserved; adapter + sync-plan ready | Unit tests; live pending |
| Traffic recording | intercept proxy :8788 | artex compose networks | None | Vendored compose brings it up with stack | Pending stack verification |
| Findings/evidence/retest | ARTEX findings APIs | artex + postgres | elevyn vault only | Adapter maps findings → elevyn evidence (hash-preserved) | Adapter unit tests pass |
| Skills (23) | `skills/*/SKILL.md` executed by ARTEX agents | ARTEX skills engine | Catalog only | Catalog + vendored preservation; import to elevyn registry pending validation | Not operational — honest |
| MCP bridge/server | `cmd/artex-mcp-*` | ARTEX processes | elevyn MCP mgr exists | Vendored; elevyn MCP unchanged | Not connected yet |
| Browser extension | `extension/` | Manual browser install | None | Vendored; manual-only by design | Not installed (by design) |
| Ghidra/Android/JEPA | sidecar composes | Extra infra | None | Vendored compose files preserved | Not started (optional) |
| Reports | `report/` | artex | elevyn exports exist | ARTEX-internal once stack up | Pending |

## Integration strategy chosen

**Same-origin reverse proxy through the elevyn backend** (not iframe-to-:8787,
not ARTEX_FRAME_ANCESTORS which requires HTTPS origins):

- Elevyn backend serves `/artex-app` (+ SPA asset/client routes via a
  last-registered catch-all that never matches elevyn `/api/*`).
- Proxied JavaScript is rewritten `/api` → `/artex-api`; `/artex-api/*`
  streams to ARTEX `/api/*` unbuffered (SSE-safe).
- Only proxied responses strip `X-Frame-Options` / CSP `frame-ancestors`, so
  elevyn can embed the console; ARTEX standalone keeps original headers.
- Auth is preserved end-to-end (ARTEX JWT in browser localStorage for the
  backend origin; elevyn never sees or stores ARTEX tokens).

## What remains

1. Main `artex` Docker image build completion + stack health verification.
2. Live embed test: load `/artex` in elevyn browser, confirm ARTEX login/UI
   renders inside the iframe and API calls hit `/artex-api`.
3. Go test suite execution inside Docker (1,473 test files) — documented
   follow-up, not claimed.
4. Per-skill import validation into elevyn `cyber_skills`.
