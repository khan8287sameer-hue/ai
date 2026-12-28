# Dashboard Command Centre — Pre-Implementation Audit

**Date:** 2026-12-28  
**Scope:** Redesign `/` (Dashboard) into an AI Command Centre. No push/deploy.  
**Status:** Complete (implementation verified; terminal backend + UI verified against live backend).

This audit records what the Dashboard currently is, which data is genuinely
available, which parts of the product are configuration-only or unsupported, and
what can therefore be built without fabricating a single value.

---

## 1. Current Dashboard

`frontend/src/app/page.tsx` (client component) is the only Dashboard
implementation. `/dashboard` (`frontend/src/app/dashboard/page.tsx`) redirects
to `/`. It renders:

1. `<CommandDeck />` — the Intelligence-era hero (`components/dashboard/command-deck.tsx`).
2. `<SystemOverview runtimeStatus={...} />` — hardcoded `CPU Usage: N/A`,
   `RAM Usage: N/A` cards (no telemetry source existed before this work).
3. `<QuickActions />` — six navigation links (`/chat`, `/projects`, `/git`,
   `/knowledge`, `/models`, `/tools`).
4. `<RecentActivity />` + `<RecentConversations />` + `<ConnectionIndicator />`.

Header: `sectionTitle="Dashboard"`, `sectionSubtitle="System overview and status"`.

### Findings

| Area | Finding |
|---|---|
| System telemetry | No CPU / RAM / disk / GPU endpoint existed. `SystemOverview` hardcoded `N/A`. |
| Ollama model switch | `settings.DEFAULT_MODEL` (env) was used by `/api/models`, `/api/runtime/status`, chat default model and visualization runtime, while the `application_settings.default_model` DB row was ignored. Switching a model had no effect. |
| Ollama start/stop | No backend control existed. Only safe scoped control is acceptable (fixed `ollama serve`, manage only a child process started by this backend). |
| Agents | `/api/agents` returns real configuration rows (`is_enabled`, `is_active` flags). There is **no orchestration engine**: no task assignment, no agent-to-agent messaging, no pause/resume runtime. Baseline DB has 0 agents. |
| Tools | CRUD registry only; tool execution is explicitly **simulated** (`simulated: true`), no real shell. Baseline DB has 0 tools / 0 executions. |
| Approvals | No approval queue/table exists in the backend. Nothing to approve or reject; UI must present an honest empty state, not a fake inbox. |
| Geo / threat feeds | No GeoIP, no local geo inventory, no threat intelligence connector. `/api/visualizations/threats` returns only *verified* events (`available: false` at baseline); demo threats live only in client demo code and must **not** be used on the Command Centre. |
| Coding sessions | Conversations and messages exist; no separate "coding session" runtime exists. Project files, projects, Git repositories exist as records (0 at baseline). |
| Tokens | Prompt/completion token counts are not stored in `message.generation_metadata`; token consumption must be shown as not recorded, never estimated. |
| Background operations | No backend job/task queue, so there is nothing to pause/cancel server-side. Motion pause is a UI-only preference and is labelled as such. |
| GPU | `psutil` has no GPU utilization. Windows PDH `\GPU Engine(*)\Utilization Percentage` works on this machine (~0.3 s via ctypes, vs ~1.9 s for `Get-Counter`). Must stay optional with honest `supported: false` fallback. |
| Pending terminal | `pywinpty==3.1.2` was installed during feasibility testing but no terminal backend/UI exists yet. Terminal links on the Dashboard must not point at a dead page until the `/terminal` route is implemented before commit. |

---

## 2. Data that IS genuinely available

| Source | Endpoint | Baseline value (local DB) |
|---|---|---|
| Local host telemetry | **New** `GET /api/system/telemetry` (psutil + loopback Ollama probe) | Live CPU/RAM/disk/GPU; backend PID/RSS/uptime; SQLite path/size; Ollama connected, 1 installed model (`qwen3.5:4b`), 0 running |
| Resource history | **New** `GET /api/system/pulse?limit=` (bounded in-memory ring, 5 s ticks, 1 h cap) | Grows from backend start; no backfill |
| Active model | **New** `PUT /api/system/model` (validated against Ollama `/api/tags`, persisted in `application_settings.default_model`) | Active = `qwen3.5:4b` |
| Scoped Ollama control | **New** `POST /api/system/ollama/start` / `stop` | Start = fixed `ollama serve`; stop refuses externally managed runtime (409) |
| Workspace overview | `GET /api/visualizations/overview?window=` | 1 conversation, 9 messages, 1 activity event, 1 model, 0 projects/agents/tools/knowledge/memory/skills/repos |
| AI graph | `GET /api/visualizations/ai-graph?window=` | Core → model edge, conversation node; orchestration not implemented |
| Verified threats | `GET /api/visualizations/threats?window=all` | `available: false`, 0 events, sources `[]` |
| Agents | `GET /api/agents` | `{agents: [], total: 0}` |
| Tools + runs | `GET /api/tools`, `GET /api/tools/executions` | empty |
| Activity | `GET /api/activity?limit=` | 1 conversation event |
| Conversations | `GET /api/conversations?limit=5` | Conversation 1, 9 messages |
| Search | `GET /api/search?q=` | real local search across conversations/projects/knowledge/memory |
| Settings | `GET/PATCH /api/settings` | `default_model`, streaming/memory flags |
| Models | `GET /api/models` | `qwen3.5:4b` installed; now reads DB active model |

`not_available` from `/api/visualizations/overview` names the missing
connectors (geo dataset, GeoIP, threat feed, agent orchestration, etc.) and is
reused on the globe panel to explain why the globe has no markers.

---

## 3. Existing libraries and reusables

- `three@^0.188.0`, `d3-geo`, `topojson-client`, `world-atlas` are already
  installed (used by the Intelligence Center). Three.js is chosen for the
  Command Centre globe because it is already a dependency, needs no R3F
  reconciler on this low-power iGPU, and can be limited to a single lazy-loaded
  canvas with on-demand rendering.
- `frontend/src/components/visualizations/hooks.ts` provides
  `useInView`, `useElementSize`, `usePrefersReducedMotion` — reusable for
  lazy mount and reduced-motion handling.
- `VizOverview`, `VizRuntime`, `getVizOverview`, `getVizThreats` types/fetchers
  in `frontend/src/lib/visualizations.ts`; `fetchJson` in `lib/api.ts`.
- `QuickActions`, `RecentActivity`, `RecentConversations`, `ConnectionIndicator`
  are preserved as supporting panels.
- CSS tokens `viz-*` (colors, `viz-panel`, `viz-scanlines`) exist; Command
  Centre adds `.dash-*` utilities for its distinct layered-graphite identity.

---

## 4. Risks and constraints captured before coding

1. **No fabricated signals.** Everything rendered must carry its source and
   last-updated time, and distinguish loading / live / empty / error /
   unsupported states.
2. **Baseline DB intentionally sparse.** Most panels (agents, tools, knowledge,
   activity) will show honest empty states in normal operation; populated
   states must be verified with temporary seeded data that is fully removed
   afterwards.
3. **No fake controls.** No pause/resume agent buttons, no approval queue with
   dummy items, no "launch security lab" for a route that doesn't exist. Every
   button calls a real endpoint or navigates to a real route.
4. **Polling budget.** Telemetry/pulse every 5 s only while the tab is visible;
   pause stops polling and animations; overview refreshed on demand and at a
   slower cadence; in-flight requests aborted on unmount.
5. **Low-power hardware** (Ryzen 5 5500U, 16 GB, iGPU): single WebGL canvas,
   lazy-mounted, DPR capped, renders on demand not continuously, offscreen
   rendering paused, 2D canvas fallback when WebGL is unavailable.
6. **Security.** No secrets exposed; model switch validated server-side;
   Ollama stop limited to backend-owned child process; loopback-only backend.

---

## 5. Planned deliverables

- Backend: `app/services/system_service.py`, `app/api/system.py`, DB-backed
  active model wiring, `psutil` in requirements, `tests/test_system.py`.
- Frontend: rewritten `app/page.tsx`; `components/dashboard/` modules (hero,
  globe, system pulse, AI activity, agent network, model/provider control,
  intelligence metrics, command controls, command palette, drawers, terminal
  panel placeholder integrated with the Terminal feature); `lib/dashboard.ts`.
- Docs: design, data-source audit, test report, implementation report.
- Then: Elevyn Integrated Terminal (dedicated page, dashboard compact panel,
  coding workspace panel, AI-assisted approval-gated commands).

---

## 6. Honest limitations at audit time

- No agent orchestration means the Agent Control Network shows registered
  configuration nodes only, labelled "configured, not executing".
- No approval queue, so approval centre is an explicit empty state.
- Token usage, geographic threat data, GPU on non-Windows / without PDH and
  coding-session runtime are unsupported / unavailable until real sources exist.

---

## 7. Implementation result (verified)

The Dashboard Command Centre redesign is implemented and live at `/`:

- **Navigation:** 14 sidebar items, including `/terminal` ("Terminal", `Terminal` icon) between Memory and Activity Logs.
- **Routes/endpoints:** `/api/system/*` (telemetry, pulse, model, ollama start/stop), `/api/visualizations/*`, `/api/terminal/*` (info, workspace, sessions, input, resize, cancel, stream WS, output, audit, approvals, assist, diagnose).
- **Schema:** DB migrated to v8 (`terminal_sessions_approvals`) adding `terminal_sessions`, `terminal_audit_events`, `terminal_approvals` tables plus indexes; baseline data preserved, no seeded rows left in the live DB.
- **Tests:** `tests/test_system.py` (7 passing) + `tests/test_terminal.py` (real PTY, policy, approvals, gateway, cleanup) + `tests/test_persistence.py` (schema v8 migration).
- **Terminal:** real ConPTY (pywinpty) PowerShell + CMD sessions, WebSocket streaming, approval-gated AI assist, one-shot execution gateway, secret redaction, textual policy guard (no OS sandbox — documented in `docs/INTEGRATED_TERMINAL_SECURITY_REPORT.md`).
- **Styling:** distinct `.dash-*` Command Centre identity (emerald/cyan hero, angular HUD panels) and `.term-*` terminal identity; xterm.js v6 + addon-fit, lazy 3D vs 2D globe, reduced-motion support.
- **Verification:** `npx tsc --noEmit` clean, `npm run lint` 0 errors, `npm run build` produces all 18 routes including `/terminal`, backend `pytest` 92 passing, live `/api/terminal/info` returns `supported: true`, and a real PowerShell session + approval-gated execution were verified against the running backend.

No push/deploy performed; all work committed locally only.

