# Dashboard Command Centre — Data Source Audit

**Date:** 2026-12-28  
**Status:** Implemented  
**Scope:** Inventory of every data source rendered on the Dashboard Command
Centre (`/`), with baseline values, endpoint, and state (live/empty/error/
unsupported). Real data only; nothing is fabricated.

---

## 1. Data-source inventory

| # | Panel | Source | Endpoint | Baseline value | State |
|---|---|---|---|---|---|
| 1 | Command Hero | Host telemetry | `GET /api/system/telemetry` | CPU/RAM/disk %, GPU, Ollana connected, 1 model (`qwen3.5:4b`), 0 running, backend PID/RSS/uptime | live |
| 2 | Command Hero | Active model | `GET /api/system/telemetry` + `overview.runtime.current_model` | `qwen3.5:4b` | live |
| 3 | Command Hero | Uptime / ops | `GET /api/system/telemetry` | backend start timestamp, PID | live |
| 4 | Command Hero | Approvals count | `GET /api/terminal/approvals?status=pending` | 0 pending at baseline | live (empty state honest) |
| 5 | Globe Panel | Workspace overview | `GET /api/visualizations/overview?window=` | 1 conversation, 9 messages, 1 activity event | live |
| 6 | Globe Panel | Geo / threat sources | `overview.not_available` | `available: false`, sources `[]` | unsupported (honest empty globe) |
| 7 | Globe Panel | Fallback | 2D canvas when WebGL unavailable | rendered | live |
| 8 | System Pulse | Telemetry history | `GET /api/system/pulse?limit=` | bounded ring, 5 s ticks, 1 h cap, grows from start | live |
| 9 | AI Activity | Activity events | `GET /api/activity?limit=` | 1 conversation event | live |
| 10 | AI Activity | Conversations | `GET /api/conversations?limit=5` | Conversation 1, 9 messages | live |
| 11 | Agent Network | Agents | `GET /api/agents` | `{agents: [], total: 0}` | empty ("configured, not executing") |
| 12 | Agent Network | Tools | `GET /api/tools` | empty | empty |
| 13 | Agent Network | Tool executions | `GET /api/tools/executions` | empty | empty |
| 14 | Model Provider | Installed/active models | `GET /api/models` + telemetry | `qwen3.5:4b` installed, active `qwen3.5:4b` | live |
| 15 | Model Provider | Ollama control | `POST /api/system/ollama/start|stop` | start fixed `ollama serve`; stop 409 if externally managed | live |
| 16 | Metrics Deck | Model usage / overview | `GET /api/visualizations/overview` | model_usage, runtime models | live |
| 17 | Command Controls | Ollana status | `GET /api/system/telemetry` | connected / disconnected | live |
| 18 | Terminal Panel | Terminal info | `GET /api/terminal/info` | supported: true, PowerShell + CMD available | live |
| 19 | Approvals Drawer | Pending approvals | `GET /api/terminal/approvals?status=pending` | 0 at baseline | live (empty state) |
| 20 | Connection Indicator | Ollana connected | telemetry `ollama.connected` | true/false | live |

---

## 2. Unsupported / unavailable sources (honest empty states)

These are **not** fabricated; they show `not_available` / empty / `supported:
false`:

- Geo dataset / GeoIP / threat intelligence feed → globe has no markers,
  `not_available` lists them, `threats` endpoint returns `available: false`.
- Agent orchestration engine → Agent Network shows configured nodes only,
  labelled "configured, not executing"; 0 agents at baseline.
- Token usage (prompt/completion) → not stored in `message.generation_metadata`;
  shown as not recorded, never estimated.
- GPU on non-Windows / without PDH → `supported: false` with reason.
- Background job/task queue → none; motion pause is UI-only.
- OS-level terminal sandbox → not implemented (terminal guard is textual
  defence-in-depth; documented in `INTEGRATED_TERMINAL_SECURITY_REPORT.md`).

---

## 3. Data-integrity rules applied

- Every rendered value has a source endpoint and last-updated timestamp.
- Loading / live / empty / error / unsupported states are distinct; no fake
  buttons or dummy inbox items.
- Baseline DB is intentionally sparse (0 projects/agents/tools/knowledge/
  memory/skills/repos); panels show honest empty states in normal operation.
- No seeded rows are left in the live DB after verification; baseline backup
  preserved at
  `backend/workspace/backups/elevyn_backup_20261228_024818.db`.
