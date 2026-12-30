# ARTEX Service Dependency Report

**Date:** 2026-12-30

## Services (vendored docker-compose.yml baseline)

| Service | Image (built locally) | Port | Depends on | Health |
|---|---|---|---|---|
| postgres | `postgres:16-alpine` (digest-pinned) | internal 5432 | — | `pg_isready` |
| artex | `artex:local` (Go server + embedded web UI) | 127.0.0.1:8787 (API/UI), 127.0.0.1:8788 (recording proxy) | postgres | `/api/health`, `/api/ready` |
| artex-runner | `artex-runner:local` | internal 8789 (token-auth) | artex (capture upstream) | `GET /v1/health` with Bearer token |
| artex-worker | `artex-worker:local` (spawned per task by runner) | internal | runner | runner-managed |
| artex-egress-proxy | `artex-egress-proxy:local` | internal egress network | runner/artix | compose profile |

Optional sidecars (not started by default): Ghidra
(`docker-compose.ghidra.yml`), JEPA (`docker-compose.jepa.yml`),
egress variants (`docker-compose.egress.yml`), bench/desktop/orbstack/selinux
variants.

## Build dependencies (first build only)

| Dependency | Pinning | Offline after bootstrap? |
|---|---|---|
| `golang:1.26.12-bookworm` | digest-pinned in Dockerfile | Cached locally after first pull |
| `node:22-bookworm-slim` (web build) | digest-pinned | Cached locally |
| `debian:bookworm-slim`, `python:3.12-slim-bookworm` | digest-pinned | Cached locally |
| Go modules (`go.sum`, module `github.com/Autumn-27/artex`) | lockfile | Downloaded at build; vendor for full offline (future) |
| npm packages (`web/package-lock.json`) | lockfile | Downloaded at web build; cached in layers |
| PostgreSQL 16 | digest-pinned | Cached locally |

## Runtime external dependencies

- **None mandatory.** ARTEX server (8787), runner (8789), workers, proxy and
  PostgreSQL all run locally. LLM providers are user-configured endpoints
  (Ollama at `host.docker.internal:11434` or hosted APIs with keys in vault).
- elevyn side: backend :8000, frontend :3000, Ollama :11434 (optional),
  ARTEX proxy targets `127.0.0.1:8787` only (loopback-enforced in config).

## elevyn integration dependency map

```
/artex (elevyn frontend :3000)
  -> GET /api/artex/status            (elevyn backend :8000)
  -> iframe /artex-app                (elevyn backend reverse proxy)
       -> http://127.0.0.1:8787/      (ARTEX Go server + embedded UI)
       -> /artex-api/*                (streaming proxy -> ARTEX /api/*)
       -> /_next/*, /tasks, ...       (catch-all proxy -> ARTEX SPA)
```

## Resource notes

- ARTEX worker/runner limits are governed by ARTEX compose + runner config
  (`ARTEX_WORKER_IMAGE`, egress images); elevyn does not override them.
- elevyn's own Guard budgets apply to elevyn-originated agent jobs; ARTEX
  internal budgets remain ARTEX's (`llmpool`, task budgets).
