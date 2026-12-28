# Complete UI Upgrade — Data Audit

**Date:** 2026-12-28  
**Scope:** Data sources consumed by all upgraded frontend routes  
**Rule:** Real data only — no fabricated statistics, agents, activity, or usage

---

## 1. Data Sources by Route

| Route | Backend Endpoint(s) | Data Type | Baseline State | Honest Empty/Unsupported |
|---|---|---|---|---|
| `/chat` | `GET /api/runtime/status`, `GET /api/models`, `POST /api/conversations`, `POST /api/conversations/{id}/messages/stream` | Conversations, messages, model status | 1 conversation, 9 messages, model `qwen3.5:4b` | No conversations = empty state; Ollama offline = offline badge |
| `/projects` | `GET /api/projects`, `POST /api/projects`, `PATCH /api/projects/{id}`, `DELETE /api/projects/{id}`, `GET/POST/DELETE /api/projects/{id}/files` | Projects, project files | 0 projects | Empty state with "Create project" action |
| `/agents` | `GET /api/agents`, `POST /api/agents`, `PATCH /api/agents/{id}`, `DELETE /api/agents/{id}` | Agent configuration | 0 agents | Empty state; honest note that agents are configuration-only |
| `/models` | `GET /api/models`, `POST /api/models/pull`, `DELETE /api/models/{name}` | Ollama models | 1 model (`qwen3.5:4b`) | Empty state; pull/delete actions available |
| `/tools` | `GET /api/tools`, `POST /api/tools`, `PATCH /api/tools/{id}`, `DELETE /api/tools/{id}`, `POST /api/tools/{id}/execute`, `GET /api/tools/executions` | Tool definitions, executions | 0 tools, 0 executions | Empty state; honest note that execution is simulated |
| `/skills` | `GET /api/skills`, `POST /api/skills`, `PATCH /api/skills/{id}`, `DELETE /api/skills/{id}` | Skill definitions | 0 skills | Empty state; honest note about execution history not tracked |
| `/knowledge` | `GET /api/knowledge`, `POST /api/knowledge`, `PATCH /api/knowledge/{id}`, `DELETE /api/knowledge/{id}` | Knowledge documents | 0 documents | Empty state; honest note about ingestion not tracked |
| `/memory` | `GET /api/memory`, `POST /api/memory`, `PATCH /api/memory/{id}`, `DELETE /api/memory/{id}` | Memory entries | 0 entries | Empty state; retrieval toggle reflects backend state |
| `/terminal` | `GET/POST /api/terminal/sessions`, `POST /api/terminal/sessions/{id}/input`, `WS /api/terminal/sessions/{id}/stream`, `GET/POST /api/terminal/approvals`, `POST /api/terminal/assist` | PTY sessions, approvals | 0 sessions, 0 approvals | Empty state; PTY unsupported reported honestly (501) |
| `/activity` | `GET /api/activity` | Activity events | 1 event | Empty state; honest note about export not supported |
| `/settings` | `GET/PATCH /api/settings`, `POST/GET /api/backup` | Settings, backups | default_model, streaming, memory, thinking flags; 0 backups | Empty backup list with create action |
| `/git` | `GET /api/git/status`, `GET/POST /api/git/repositories`, `GET/PATCH/DELETE /api/git/repositories/{id}`, `GET/POST /api/git/repositories/{id}/status|diff|stage|unstage|discard|commit|commits|branches` | Git repos, status, commits, branches | 0 repos | Empty workspace with add repository action |

---

## 2. Data Integrity Rules Applied

- Every data-driven component reads from a real API endpoint or persisted application data
- No dummy data, no fabricated agent activity, no fake model statistics, no invented project metrics
- Empty states show: title, description, relevant icon, and an actionable button when supported
- Unsupported states show: explanation of why unavailable, and any relevant action
- Connection errors shown honestly (Ollama offline, backend unreachable)
- Token/usage indicators derived from real message content lengths only (never estimated from model internals)

---

## 3. Unsupported / Unavailable Features (Documented Honestly)

| Feature | Route | Documentation |
|---|---|---|
| Agent orchestration engine | `/agents` | "Agents are configuration-only; autonomous orchestration not yet implemented" |
| Tool real execution | `/tools` | "Tool execution is simulated; no process started on this machine" |
| Skill execution history | `/skills` | "Execution history and agent assignments not tracked" |
| Knowledge ingestion progress | `/knowledge` | "Ingestion progress and relationship graphs not tracked" |
| Activity export | `/activity` | "Export functionality requires backend support not yet implemented" |
| OS-level terminal sandbox | `/terminal` | Documented in `INTEGRATED_TERMINAL_SECURITY_REPORT.md` as unsupported |
| Model benchmarking/comparison | `/models` | "Requires real evaluation data not collected by this build" |
| Project health indicators | `/projects` | "Not tracked in this build; shown as unavailable rather than fabricated" |

---

## 4. Secrets

- No API keys, tokens, or credentials exposed in frontend responses
- All credential handling is server-side
- Settings Security section is informational only
