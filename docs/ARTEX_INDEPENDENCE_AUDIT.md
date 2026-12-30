# ARTEX — Independence Audit

**Date:** 2026-12-30
**Question:** can elevyn.log + ARTEX build, run, and be maintained without the
original ARTEX GitHub repository, maintainers, hosted APIs, databases, or
execution services?

## Runtime independence — PASS (by construction, verified by code inspection)

- elevyn integration client (`backend/app/integrations/artex/client.py`)
  contacts only the configured loopback base URL (`127.0.0.1:8787`).
  `config.py` **rejects** non-loopback URLs unless `ARTEX_ALLOW_NONLOOPBACK=1`.
- No code path in `backend/app/integrations/artex/` or `backend/app/api/artex.py`
  references GitHub or any upstream host. (The fork URL appears only in
  documentation/provenance and the `ARTEX_SOURCE_REPO` constant.)
- ARTEX services run from **locally built Docker images**
  (`artex:local`, `artex-runner:local`, `postgres:16-alpine` digest-pinned)
  with a **local PostgreSQL volume**. No ARTEX-hosted API/database/execution
  service is involved at runtime.
- elevyn.log itself (UI, API, SQLite, Ollama) starts and works with ARTEX
  completely down — verified: `/api/artex/status` reports
  `reachable: false` honestly while elevyn routes continue to serve.

## Source independence — PASS with one approval-gated step

- Complete source is vendored in-tree (`third_party/artex/`, 3,101 files) with
  license + provenance + exact commit recorded. The app is recoverable from
  this repository alone.
- **Remaining step:** convert the plain copy to a `git subtree` import (or
  commit the copy as-is) so Git history is preserved in-repo. This requires a
  commit, which awaits explicit user approval per standing rules. Until then,
  full history resides in the local audit clone
  (`%LOCALAPPDATA%\Temp\opencode\artex-audit` at `556506c7…`); conversion
  commands are documented in `ARTEX_SOURCE_PROVENANCE.md`.
- No submodule is used (would reintroduce an upstream availability dependency).

## Build-time dependencies (documented residual risks)

| Dependency | Where | Offline behaviour |
|---|---|---|
| Docker base images (node:22, golang:1.26.12, debian bookworm-slim, python:3.12-slim — all digest-pinned in vendored Dockerfiles) | First `docker compose build` | Pulled once from Docker Hub; thereafter cached locally. Fully-offline rebuilds need a local registry mirror — future hardening. |
| Go modules (`go.sum`) | Docker build in `third_party/artex` | Fetched from the Go module proxy at build time. Mitigation: `go mod vendor` into the tree (future work; increases vendored size). |
| npm packages (`web/package-lock.json`) | ARTEX web build stage | Fetched at build time; cached in image layers afterwards. |
| PostgreSQL 16 image | compose | Digest-pinned; cached after first pull. |
| Ollama models (optional, elevyn-side) | User machine | `ollama pull` is a manual user action; elevyn never auto-downloads. |

## Failure simulation performed

- ARTEX stack down → elevyn starts, all 24 routes serve, `/api/artex/status`
  reports unreachable with the real connection error, Integrations tab shows
  the local start command. **PASS.**
- ARTEX stack building/starting from vendored source → images build locally
  (`artex-runner:local` verified built from vendor copy); server health is
  then probed via `/api/health` + `/api/ready`. **In progress at report time;
  final result recorded in `ARTEX_INTEGRATION_TEST_REPORT.md`.**
- Upstream-URL grep over the integration layer: only documentation/provenance
  references remain; no runtime calls. **PASS.**

## Verdict

elevyn.log is **operationally independent** of ARTEX upstream today.
**Permanently independent** requires: (1) the approval-gated commit of the
vendored tree (history conversion), and optionally (2) vendoring Go modules /
mirroring base images for fully-offline rebuilds. Both are documented above
with exact steps; neither blocks current local operation.
