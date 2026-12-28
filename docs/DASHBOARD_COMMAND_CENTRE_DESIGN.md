# Dashboard Command Centre — Design

**Date:** 2026-12-28  
**Status:** Implemented and live-verified  
**Scope:** Redesign `/` (Dashboard) into an AI Command Centre for `elevyn.log`;
local-first, no push/deploy.

---

## 1. Design goals

- **Real data only.** Every panel carries its source, last-updated time, and
  status (live / loading / empty / error / unsupported). No fabricated stats,
  agents, activity or usage. Honest empty states; no fake buttons.
- **Distinct visual identity** from the Intelligence Center (`/intelligence`):
  layered graphite surfaces, an emerald/cyan command hero, angular HUD panels,
  a Three.js globe with a 2D canvas fallback, and `.dash-*` utilities.
- **Lazy 3D / reduced motion.** Three.js globe is lazy-loaded and renders on
  demand; a 2D canvas fallback is used when WebGL is unavailable; animations
  pause under `prefers-reduced-motion` and when the tab is hidden/paused.
- **No browser-side shell.** The terminal is a separate `/terminal` route plus
  compact panels; the backend (loopback `127.0.0.1:8000`) owns all PTY,
  approval and gateway logic.

---

## 2. Route and navigation

- `GET /` → `frontend/src/app/page.tsx` — Dashboard Command Centre (orchestrator).
- `GET /terminal` → `frontend/src/app/terminal/page.tsx` — Integrated Terminal.
- Sidebar `NAVIGATION_ITEMS` now has **14 items**, with "Terminal" (`/terminal`,
  `Terminal` icon) between Memory and Activity Logs.

The Dashboard renders:
1. `<CommandHero>` — identity, live status, model, uptime, ops, command input,
   quick actions, notifications/approvals counts.
2. `<GlobePanel>` — Three.js globe (lazy) with 2D canvas fallback; no fake
   markers; empty state when no geo data.
3. `<SystemPulsePanel>` — real telemetry history (psutil) + snapshot.
4. `<ActivityPanel>` / `<AgentNetworkPanel>` — activity stream and configured
   agent nodes ("configured, not executing").
5. `<ModelProviderPanel>` — active model, installed models, Ollama start/stop.
6. `<MetricsDeck>` — real model usage / overview metrics.
7. `<CommandControls>` — start/stop Ollama, pause, refresh, palette, drawers.
8. `<TerminalPanel>` — compact collapsible terminal (new).
9. `<CommandPalette>` (Ctrl+K) — full-text search across models/actions.
10. `<DetailDrawer>` / `<NotificationsDrawer>` / `<ApprovalsDrawer>`.

---

## 3. Styling and theming

- `frontend/src/app/globals.css`:
  - `.dash-hero`, `.dash-panel`, `.dash-orbit-spin*`, `.dash-scan-beam`,
    `.dash-blink`, `.dash-fade-in`, `.dash-drawer-in`, `.dash-rise`,
    `.dash-hairline`, `.dash-input`.
  - `@media (prefers-reduced-motion: reduce)` disables all decorative
    animations.
- Terminal adds `.term-panel`, `.term-panel-header`, `.term-viewport`,
  `.term-status-bar`, `.term-status-indicator` (running/stopped/unsupported),
  `.term-toolbar`, `.term-empty`, `.term-ai-panel`, `.term-ai-proposal`, and
  xterm.js CSS variable overrides (Geist Mono, emerald cursor, graphite bg).
- Distinct palettes: Command Centre = emerald/cyan/purple; Terminal =
  emerald/cyan on slate; AI panel = purple accent.

---

## 4. Frontend data integrity

- `cacheComponents: true`: no `new Date()`/`Date.now()` during render/prerender;
  client clock (`uiNowIso`) is state set in effects only.
- xterm.js mounted client-only via `next/dynamic({ ssr: false })`.
- All fetchers use `fetchJson` to `http://127.0.0.1:8000/api` (loopback only,
  no external network). AbortController used for in-flight request cleanup on
  unmount/refresh.
- Polling bounded (telemetry 5 s, overview 30 s, approvals 10 s) and halted
  while paused or tab hidden; visibilitychange refreshes stale data.

---

## 5. Backend contracts consumed

- `GET /api/system/telemetry` — CPU/RAM/disk/GPU, Ollana probe, backend PID,
  SQLite path/size.
- `GET /api/system/pulse?limit=` — bounded history ring.
- `PUT /api/system/model` — validated active-model switch.
- `POST /api/system/ollama/start|stop` — scoped Ollama control.
- `GET /api/visualizations/overview?window=` — runtime models, activity,
  not_available sources.
- `GET /api/terminal/info|sessions|...` — terminal capabilities/sessions.
- `GET /api/terminal/approvals?status=pending` — pending approval queue.

---

## 6. Docs

- `DASHBOARD_COMMAND_CENTRE_AUDIT.md` — baseline + implementation result.
- `DASHBOARD_COMMAND_CENTRE_DATA_SOURCE_AUDIT.md` — data-source inventory.
- `DASHBOARD_COMMAND_CENTRE_TEST_REPORT.md` — test results.
- `DASHBOARD_COMMAND_CENTRE_IMPLEMENTATION_REPORT.md` — implementation summary.
