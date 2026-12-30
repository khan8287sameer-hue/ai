# ARTEX Integration Architecture (elevyn.log)

**Date:** 2026-12-30

## Boundary decision

ARTEX is integrated as a **separate, locally-built service stack** — not
translated to Python and not merged into elevyn's process:

```
┌──────────────────────────── elevyn.log ────────────────────────────┐
│ Next.js UI (24 routes incl. Integrations → ARTEX Engine tab)       │
│ FastAPI :8000                                                      │
│   app/integrations/artex/  (config, client, health, permissions,   │
│                             compatibility, adapter, synchronization)│
│   app/api/artex.py         (/api/artex/status|capabilities|sync-plan)│
│   app/api/osint.py, security, guard, terminal approvals, vault     │
│ SQLite (schema v20)                                                │
└───────────────┬────────────────────────────────────────────────────┘
                │ loopback HTTP only (127.0.0.1:8787, /api/health)
┌───────────────▼──────────────── ARTEX (vendored) ──────────────────┐
│ third_party/artex/  (exact fork source @ 556506c7, AGPL-3.0)       │
│ Docker: postgres:16 · artex (server+web) · artex-runner · worker   │
│         egress-proxy · recording proxy :8788 (internal)            │
│ PostgreSQL (ARTEX-owned task/graph/traffic state)                  │
└────────────────────────────────────────────────────────────────────┘
```

## Why a service boundary

- ARTEX execution isolation (runner/worker/egress/sandbox/landlock) is
  security-critical and Go-implemented; reimplementing it in Python would
  silently weaken it. elevyn's terminal gateway is explicitly **not** presented
  as a substitute sandbox.
- Independent upgrade path: elevyn can patch its adapter without touching
  ARTEX internals; ARTEX can be rebuilt from vendored source without elevyn.
- elevyn remains fully functional when ARTEX is down (status endpoint reports
  `reachable: false` honestly; no elevyn feature hard-depends on it).

## Module map (`backend/app/integrations/artex/`)

| File | Responsibility |
|---|---|
| `config.py` | Env config (`ARTEX_BASE_URL`, timeout, enabled); loopback-only validation unless `ARTEX_ALLOW_NONLOOPBACK=1` |
| `client.py` | Async httpx client; `health()` probes `/api/health` + `/api/ready`, never raises |
| `health.py` | `probe_artex()` wrapper used by the API |
| `permissions.py` | elevyn-side dispatch policy (passive default, per-job authorization) + ARTEX→elevyn role mapping |
| `compatibility.py` | 30-capability A–G classification matrix (single source of truth, exposed via API) |
| `adapter.py` | Pure payload mapping (ARTEX finding→evidence item, asset→entity) with provenance hashes |
| `synchronization.py` | Idempotent diff planning (`create`/`skip` lists) |
| `models.py` | Pydantic response models |
| `__init__.py` | Records exact vendored source commit/repo |

API: `backend/app/api/artex.py` — `GET /api/artex/status`,
`GET /api/artex/capabilities`, `POST /api/artex/sync-plan`.

## Data ownership

| Data | Owner |
|---|---|
| elevyn investigations, OSINT entities/observations/evidence, guard decisions, approvals | elevyn SQLite |
| ARTEX tasks, intents, exploration graph, traffic recordings, runner state | ARTEX PostgreSQL |
| Provider secrets / runner token | elevyn Secrets Vault (DPAPI) / local `.env` (never committed) |
| Mirrored records | elevyn OSINT rows with `metadata.artex_*` provenance ids; ARTEX rows unchanged |

## Failure behaviour

- ARTEX down → `/api/artex/status` reports unreachable with the connection
  error; Integrations tab shows the start command; elevyn routes unaffected.
- ARTEX returns 401/403 → reported as "reachable, authentication required".
- Invalid non-loopback config → 400 `invalid_config` (no silent remote calls).
