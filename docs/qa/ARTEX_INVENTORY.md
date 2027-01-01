# ARTEX Inventory

Source: live QA backend `/api/artex/status`, `/api/artex/capabilities` and vendored source at `third_party/artex` (commit `556506c7381546f18a51de9c790569127285cb08`), checked 2026-12-30.

## Service status (live QA probe)

- Enabled: **True**
- Base URL: `http://127.0.0.1:8787`
- Reachable: **True** (HTTP 200), health `{"ok": true}`, ready `{"ready": true}`
- Error: ``
- Vendored source present: **True** at `third_party/artex`
- License: **AGPL-3.0 (see third_party/artex/LICENSE)** (AGPL-3.0 notices preserved)
- Running containers (Docker): `artex-artex-1` (`artex:local`, 127.0.0.1:8787/8788), `artex-artex-runner-1` (`artex-runner:local`, healthy), `artex-postgres-1` (`postgres:16-alpine`, healthy)

## Vendored ARTEX UI routes (Next.js app directory)

Auth: `/login`, `/setup`. Main app: `/dashboard`, `/function/tasks`, `/function/tasks/detail`, `/function/findings`, `/function/findings/detail`, `/function/assets`, `/function/browser`, `/function/commands`, `/function/llm-records`, `/function/sync`, `/function/traffic`, `/function/workspace`, `/system/agents`, `/system/agents/detail`, `/system/chat-bridge`, `/system/intercept`, `/system/intercept/approvals`, `/system/intercept/assets`, `/system/llm`, `/system/logs`, `/system/mcp`, `/system/notify`, `/system/settings`, `/system/skills`, `/system/tools`, `/chat`.

The vendored `/` path has no page and returns a Next.js error shell. The QA fix redirects `/artex-app` to `/artex-app/login` in the backend proxy and points the embedded iframe at `/artex-app/login`; the "Open ARTEX Console" button opens the upstream `/login` entry.

## Integration proxy routes (excluded from OpenAPI)

| Probe | Upstream | Notes |
|---|---|---|
| `GET/any /artex-app` | redirect ? `/artex-app/login` | 307 after QA fix; fixes blank/error iframe caused by root error shell |
| `ANY /artex-app/{path}` | `{base}/{path}` | HTML/JS/CSS proxied; JS bundle `/api` literals rewritten to `/artex-api`; framing/CORP/COOP headers stripped so elevyn can embed it |
| `ANY /artex-api/{path}` | `{base}/api/{path}` | streaming/SSE-safe API proxy |
| `ANY /{path}` | `{base}/{path}` | asset catch-all for proxied `/artex-app` pages (never swallows `/api/*`); `/` remains elevyn JSON root |

## Integration APIs (OpenAPI)

- `GET /api/artex/status`
- `GET /api/artex/capabilities`
- `POST /api/artex/sync-plan`

## Capability classification matrix (30 rows)

Counts: B=12, C=7, D=6, E=1, F=3, G=1

| Class | Capability | Notes |
|---|---|---|
| C | Autonomous task planning | ARTEX planner service runs in its own process; elevyn orchestrator remains for local jobs |
| C | Planner/worker agents | Roles mapped via permissions.map_role; execution stays inside ARTEX |
| C | Intent decomposition & dispatch | ARTEX exploration/intents APIs |
| C | Worker execution (sandbox runner) | artex-runner + worker images; token-authenticated loopback service |
| C | Multi-round planning / shared context | ARTEX task state in its PostgreSQL database |
| B | Asset graph | Sync ARTEX assets into osint_entities via adapter; ARTEX keeps its own graph |
| B | Exploration graph | Sync intents/facts/findings into osint_observations/relationships |
| B | Graph anchors / coverage graph | Read via ARTEX API once service is reachable; no elevyn-side rewrite |
| D | Evidence-backed findings | elevyn Security Center evidence vault already exists; ARTEX findings sync as evidence items |
| C | Traffic recording (proxy :8788) | ARTEX intercept proxy is part of its stack; replay requires explicit approval |
| B | HTTP request/response evidence | Map traffic records to osint_evidence_items with hashes preserved |
| E | Browser extension | Vendored source preserved; extension install is a manual user action, not auto-enabled |
| D | Approval gates | elevyn terminal approval gateway + ARTEX approvals both enforced; neither bypasses the other |
| B | Scope enforcement / deny rules | enforced in ARTEX (guard) and elevyn OSINT scope fields; adapter checks both |
| D | Execution budgets | elevyn Guard tasks already budget turns/tokens/runtime |
| B | Tool invocation | ARTEX tools run inside its runner; elevyn registry shows status, does not re-implement |
| B | LLM provider profiles & failover | ARTEX llmpool preserved; elevyn providers remain the source of user keys via vault references |
| B | Token accounting | ARTEX records usage; adapter surfaces counts, elevyn keeps its own accounting for local jobs |
| D | Agent memory / knowledge | elevyn Memory + RAG already exist |
| B | Skills | ARTEX skills/ preserved vendored; import into cyber_skills only after per-skill validation (see catalog docs) |
| D | MCP integrations | elevyn MCP manager exists; ARTEX MCP bridge/server vendored for its own use |
| D | Workspace / projects | elevyn local projects already exist |
| B | Findings verification & retesting | ARTEX verify/retest endpoints; elevyn evidence states mirror outcomes |
| B | Reports & exports | ARTEX report/ preserved; elevyn exports Security Center/OSINT evidence separately |
| C | Task archives | ARTEX archivestore in its PostgreSQL/S3-compatible storage |
| B | Asset synchronization | synchronization.plan_sync provides idempotent diffing |
| F | Ghidra integration | Needs Ghidra service (docker-compose.ghidra.yml); not started by default |
| G | Web search integration | Requires provider keys + SSRF/egress review before enablement |
| F | Android surface (adb/companion) | Needs Android devices/emulators; vendored source only |
| F | JEPA service | Optional sidecar (docker-compose.jepa.yml); not required for core operation |
