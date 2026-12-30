# ARTEX — Deployment Guide (elevyn.log)

**Date:** 2026-12-30

ARTEX is deployed **from the vendored source** in `third_party/artex/`.
No upstream registry images are required beyond digest-pinned base images
pulled once at first build; afterwards everything runs from local images.

## Prerequisites

- Docker Desktop (or Docker Engine) running locally — elevyn.log itself does
  not need Docker; only the ARTEX stack does.
- ~45 MB vendored source (already in this repo) plus build cache space.

## 1. Configure secrets (local only, never commit)

In a PowerShell session (values shown are placeholders — choose your own):

```powershell
$env:POSTGRES_PASSWORD = "<strong-local-password>"
$env:ARTEX_RUNNER_TOKEN = "<random-local-token>"
```

## 2. Build and start the core ARTEX stack

```powershell
cd third_party\artex
docker compose up -d --build postgres artex artex-runner
docker compose ps
```

Published ports (loopback only):

| Service | Host port | Purpose |
|---|---|---|
| artex (API + web) | 127.0.0.1:8787 | ARTEX API/UI |
| recording proxy | 127.0.0.1:8788 | Traffic intercept (compose internal otherwise) |
| artex-runner | internal :8789 | Token-authenticated execution API |

## 3. Verify from elevyn.log

```powershell
Invoke-WebRequest http://127.0.0.1:8000/api/artex/status
```

Expected: `"reachable": true` once the stack is healthy. The Integrations
page → **ARTEX Engine** tab shows the same status in the UI.

## 4. Optional sidecars (off by default)

- Ghidra: `docker compose -f docker-compose.ghidra.yml up -d --build`
- JEPA: `docker compose -f docker-compose.jepa.yml up -d --build`
- Egress variants: `docker-compose.egress.yml`
- Browser extension: load `third_party/artex/extension/` manually in your
  browser (developer mode) — elevyn.log never auto-installs it.

## 5. elevyn.log configuration

| Variable | Default | Meaning |
|---|---|---|
| `ARTEX_BASE_URL` | `http://127.0.0.1:8787` | Local ARTEX server |
| `ARTEX_ENABLED` | `1` | Set `0` to disable probing entirely |
| `ARTEX_TIMEOUT_SECONDS` | `5` | Health-probe timeout |
| `ARTEX_ALLOW_NONLOOPBACK` | unset | Must be `1` to allow a non-loopback base URL |

## 6. Independence notes

- Start elevyn.log with `.\start-elevyn.ps1` — it works whether or not ARTEX
  is running.
- Rebuilding after any upstream disappearance works from `third_party/artex/`
  as long as Docker base images/module caches are present locally; see
  `ARTEX_INDEPENDENCE_AUDIT.md` for the remaining build-time dependencies.
- Stop ARTEX with `docker compose down` from `third_party/artex/`; elevyn.log
  data (SQLite) is unaffected. ARTEX data persists in its Docker volume
  (`pgdata`).
