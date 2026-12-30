# ARTEX × ELEVYN.LOG — Architecture Comparison

**Date:** 2026-12-30
**ARTEX source:** fork `sohelkhan8287sameer-code/ARTEX-ai`, branch `main`,
commit `556506c7381546f18a51de9c790569127285cb08` (vendored at `third_party/artex/`)
**elevyn.log:** FastAPI + SQLite + Next.js 16, schema v20, 24 frontend routes

## ARTEX (audited source)

| Aspect | ARTEX |
|---|---|
| Language | Go 1.26.12 (`go.mod`: `github.com/Autumn-27/artex`) + Next.js web UI in `web/` |
| Entry points | `cmd/artex` (server), `cmd/artex-runner`, `cmd/artex-mcp-server`, `cmd/artex-mcp-bridge`, `cmd/artex-egress-proxy`, `cmd/artex-evidence-verify`, `cmd/artex-nmap`, `cmd/artex-adb*`, `cmd/artex-archive-check`, `cmd/artex-exec-wrap`, `cmd/artex-android-surface` |
| Database | PostgreSQL 16 (`jackc/pgx`), migrations in `db/` (369 files) |
| API | Go `net/http` mux with permission registry (`server/routes.go`); `/api/health`, `/api/ready`, tasks/intents/exploration/assets/companies/traffic endpoints |
| Execution | Isolated runner + worker images (`Dockerfile.runner`, `Dockerfile.worker`), egress proxy, sandbox package (122 files), landlock hardening |
| Traffic | Recording MITM proxy (`intercept/`, 112 files; `traffic/`, 215 files) on :8788 |
| Skills | `skills/` — 23 skill directories (`SKILL.md` each) |
| Browser | `extension/` — MV3 extension (manifest, background, popup) |
| Ghidra | `ghidra/` client + compose override |
| MCP | `mcphttp/` + `cmd/artex-mcp-bridge`, `cmd/artex-mcp-server` |
| LLM | `llmpool/` (profiles, failover, 429 breaker), `llmrec/`, `llmpolicy/` |
| Tests | 1,473 `*_test.go` files |
| License | AGPL-3.0 (see `third_party/artex/LICENSE`) |

## elevyn.log (existing)

| Aspect | elevyn.log |
|---|---|
| Language | Python 3.12 / FastAPI + Next.js 16 / React 19 |
| Database | SQLite (schema v20, idempotent migrations) |
| AI | Provider gateway (Ollama + OpenAI-compatible/Anthropic/Google/…), encrypted vault (DPAPI) |
| Agents | Multi-agent orchestration (planner→workers, approval-gated terminal, artifacts) |
| Security | Guard Engine (policies/budgets/decisions), Evidence Vault (SHA-256), Code Audit (approval-gated real tools), Security Center, OSINT Centre (v20) |
| Execution safety | Terminal approval gateway, workspace-root containment — **not** an OS sandbox (stated honestly) |
| MCP | Local stdio MCP manager with approval-gated calls |
| Frontend | 24 routes, grouped sidebar (Workspace / AI & Automation / Security / System), protected `/` Dashboard and `/intelligence` |

## Compatibility matrix (summary)

Full per-capability classification lives in code:
`backend/app/integrations/artex/compatibility.py` (30 capabilities, classes A–G),
exposed at `GET /api/artex/capabilities`.

Key conclusions:

- **No translation of the Go backend.** ARTEX runs as its own local services
  (Docker images built from the vendored source); elevyn.log integrates through
  a loopback HTTP adapter. This preserves ARTEX's runner/sandbox/proxy design
  instead of replacing it with elevyn's terminal gateway.
- **No duplicate registries.** elevyn keeps its Tools/Skills/Agents/Providers;
  ARTEX keeps its internal registries. The adapter maps roles, permissions and
  payloads; it does not fork them.
- **Dual graphs stay dual.** ARTEX asset/exploration graphs remain in ARTEX
  PostgreSQL; elevyn OSINT entities/relationships mirror them via idempotent
  sync plans (`synchronization.plan_sync`) with provenance preserved.
- **Databases stay separate.** elevyn SQLite (v20) is never merged destructively
  with ARTEX PostgreSQL. Ownership: elevyn owns investigations/evidence-vault
  records it creates; ARTEX owns task execution state.
- **Already-covered capabilities are not rebuilt** (evidence vault, approvals,
  budgets, MCP management, memory/RAG, workspace) — class D in the matrix.
- **Gated/excluded by design:** browser extension install (manual only),
  Ghidra/Android/JEPA sidecars (extra infrastructure), web search (needs
  security redesign + provider keys before enablement).
