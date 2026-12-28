# Advanced Visualization Report — Intelligence Center

Date: 2026-12-28
Route: `/intelligence` (sidebar item **Intelligence**, 13th destination)
Backend API: `/api/visualizations/overview`, `/topology`, `/ai-graph`, `/threats`
(window query: `24h` | `7d` | `30d` | `all`; any other value returns HTTP 422)

## 1. Goals and guardrails

The Intelligence Center turns real local elevyn.log records into a
command-center surface with live canvas/WebGL instruments rather than a grid of
generic charts. The following rules were enforced throughout:

- **No fabricated live data.** Every live visualization is built from real
  SQLite records, live local probes (Ollama on `http://127.0.0.1:11434`, safe
  Git reads) or the app's own OpenAPI route surface. Nothing is geo-located,
  inferred or simulated on the client.
- **Preview is quarantined.** The single *Illustrative Preview* switch only
  swaps the data source for the Workspace Topology and the Global Threat Globe.
  Both then carry an `ILLUSTRATIVE PREVIEW` watermark, and both datasets have
  their own banner. The AI Neural Matrix, Spectral Analytics Suite and Security
  Posture panels stay live in every mode.
- **Missing telemetry is labelled, not filled.** Assets without a data source
  (network inventory, vulnerability scans, SIEM/IDS events, packet flows,
  verified GeoIP feeds, code dependency analysis) appear in an explicit
  *not available* list inside the Security Posture panel.
- **Local-only.** No CDNs, no telemetry, no external requests at runtime. The
  world map geometry is bundled locally from `world-atlas` at build time.

## 2. Added dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `echarts` | 6.1.0 | Analytics suite (tree-shaken via `echarts/core`) |
| `three` (+ `@types/three`) | 0.188.0 | Optional 3D topology renderer (`OrbitControls` only) |
| `d3-geo` (+ `@types/d3-geo`) | 3.1.2 | Orthographic projection, graticule, arc interpolation |
| `topojson-client` + `world-atlas` | 3.1.0 / 2.0.2 | Local 110m land polygons (`land-110m.json`) |
| `@types/topojson-client`, `@types/topojson-specification` | dev | Type definitions |

`npm audit` reported 0 vulnerabilities after installation.

## 3. Backend data layer

`backend/app/services/visualization_service.py` (pure aggregation, read-only)
and `backend/app/api/visualizations.py` (four sync `def` routes so probes run
in the threadpool) expose:

| Endpoint | Returns |
|----------|---------|
| `GET /api/visualizations/overview?window=` | `counts` (all tables), `activity` (`total`, `by_type`, `by_status`, `timeline`, `heatmap`, `meta`, `events`), `knowledge`, `memory`, `agents`, `tools`, `skills`, `runtime`, `git`, `settings`, `security` (posture + API `surface`), `not_available`, `streaming_messages`, `generated_at`, `window_cutoff`, `data_source`, `db_path` |
| `GET /api/visualizations/topology?window=` | Real graph nodes/edges for persisted platforms, conversations, projects, knowledge, memory, agents, tools, skills, Git repositories, installed Ollama models, runtime services and subsystem hubs, plus recorded events mapped onto nodes |
| `GET /api/visualizations/ai-graph?window=` | Core orchestrator, model connections, specialist/subsystem hubs (`knowledge_hub`, `memory_hub`, `skills_hub`), agent/tool/skill/task nodes, real edges with `route` arrays for replaying recorded events, and an honest `orchestration` capability block |
| `GET /api/visualizations/threats?window=` | `available: false`, empty `verified_events` and `sources`, `message`, plus `demo_available: true` |

Design notes:

- No schema change and no new backend dependency. All four endpoints are
  read-only (`GET`).
- `_api_surface` derives the Security Posture sunburst from the app's own
  OpenAPI document (`/api/<area>`), so route counts stay correct as routers
  are added.
- Ollama is probed read-only at the fixed loopback URL; Git repository
  summaries use the existing safe Git service helpers.
- Recorded activity is merged from conversations/messages, agent activity,
  tool executions, knowledge/memory/skills mutations and Git events, then
  filtered by the aligned window cutoff so timeline bucket sums match window
  totals.
- The live threat endpoint is intentionally empty: no verified geographic
  threat feed is connected. Demo threat events never come from the backend.
- 6 backend tests in `backend/tests/test_visualizations.py` cover route
  shapes, invalid-window rejection (422), empty-window handling, preview
  isolation and honesty flags. Total backend suite: **67 passed**.

## 4. Visualizations

### 4.1 AI Neural Orchestration Matrix

- **Rendering:** custom Canvas 2D (`neural-matrix.tsx`) with pruned neon glow
  sprites and CSS overlays. No chart library.
- **Data source:** `GET /api/visualizations/ai-graph?window=` (live always).
- **Structure:** deterministic concentric orbit layout: orchestrator core in
  the centre, then models, subsystem hubs (knowledge/memory/skills), agents,
  tools and task nodes on outer orbits. Edge thickness/glow reflects real
  relationships; task nodes are existing conversations (labelled as persisted
  chat context, never as autonomous agent work).
- **Interactions:** zoom in/out/reset, wheel zoom, drag pan, click-to-select
  nodes or feed events, category legend toggles for all six categories,
  keyboard pan/zoom/reset/deselect (arrow keys, `+`/`-`, `0`, `Escape`), event
  feed with replay of recorded events, inspector showing persisted facts only.
- **Particles:** pulses replay only recorded events that carry `route` arrays;
  at most 18 pulses (`MAX_PULSES`), and only while in view, animations are not
  paused and reduced motion is off. With zero replayable events the canvas is
  static.
- **Honesty:** the `orchestration` flags state that memory retrieval is static
  top-5 prompt injection, knowledge is SQLite FTS5 (no RAG), skills are
  configuration records, and agents have configuration only with no autonomous
  loop.

### 4.2 Workspace Network Topology (2D + optional 3D)

- **Rendering:** 2D is custom Canvas 2D (`topology-explorer.tsx`). 3D is
  Three.js WebGL (`topology-3d.tsx`), lazy-loaded with `next/dynamic(...,
  { ssr: false })` only after the user selects 3D and falls back to the 2D
  renderer (with an explanation) if WebGL context creation fails.
- **Data source:** live from `GET /api/visualizations/topology?window=`; in
  preview mode from `buildDemoTopology()` in `viz-demo.ts` (watermarked
  synthetic fabric, never sent to or mixed with the backend).
- **Nodes/edges:** only persisted records, installed models, registered Git
  repositories and real relationships. Category colors and dynamic node
  sizing reflect real degree/status metadata.
- **Interactions:** search filter, category legend toggles, node selection
  with inspector, recorded event history feed (clicking an event selects the
  related node), zoom/pan/reset, keyboard pan/zoom, 2D/3D toggle. Directional
  flow particles appear only on edges backed by recorded events in the window
  (or on synthetic edges in preview, with preview wording).
- **3D performance:** DPR capped at 2, all geometry/material/texture assets
  disposed on unmount, `OrbitControls` with damping, rAF runs only while the
  panel is in view, animations are enabled, and active edges exist; pulse
  sprites are hard-capped at 36. The camera auto-fits narrow viewports until
  the user orbits.
- **Limits:** topology contains elevyn.log's own records and subsystem hubs,
  not scanned network hosts; no host discovery or port scanning exists.

### 4.3 Global Threat Globe

- **Rendering:** Canvas 2D with `d3-geo` orthographic projection, local
  110m land polygons (`world-atlas/land-110m.json` → `topojson-client`),
  graticule, dotted land fill, `geoInterpolate` great-circle arcs, plus DOM
  controls around the canvas (`threat-globe.tsx`).
- **Data source:** live from `GET /api/visualizations/threats?window=`. Since
  no verified feed is connected the live response has `available: false` with
  zero events, and the panel shows a truthful empty overlay. Preview mode
  uses 44 clearly watermarked synthetic events (`viz-demo.ts`) across valid
  cities only, with a synthetic-event inspector, region chips, category
  filters, timeline and event feed.
- **Interactions:** drag rotate, wheel or buttons zoom, reset view, keyboard
  rotate/zoom/reset/deselect; region chips (Global + 6 regions) drill the view
  to the region centroid/zoom; category chips filter markers and density
  columns; timeline scrubber limits events to the selected moment; event feed
  and marker selection fill the Event Inspector. Marker density columns show
  event counts per region.
- **Performance:** animation runs only when in view and allowed; tweening
  stops when paused; hover hit-testing is bounded; the projection/dotted land
  cache is recomputed on size or rotation changes, not per frame when idle.

### 4.4 Spectral Analytics Suite (ECharts)

- **Rendering:** ECharts 6.1 canvas, tree-shaken from `echarts/core`
  (`frontend/src/lib/echarts.ts`). Registered charts: Bar, Gauge, Heatmap,
  Line, Radar, Sankey, Sunburst, Treemap. Components: Aria, DataZoom, Graphic,
  Grid, Legend, Radar, Title, Tooltip, VisualMap. The analytics chunk is
  lazy-loaded by the Intelligence Center with `next/dynamic(..., { ssr:
  false })`.
- **Data source:** always live from `GET /api/visualizations/overview`. Preview
  mode never changes this suite. All eight charts live in one panel
  (`analytics-panel.tsx`, `data-testid="analytics-suite"`).
- **Charts:**
  1. **Operational Ring Gauges** (`viz-rings`) — multi-ring gauges with an
     HTML legend: tool completion, enabled agents, enabled skills, model
     runtime availability, Git clean ratio, knowledge coverage.
  2. **Activity Spectrum** (`viz-spectrum`) — stacked gradient areas of
     recorded activity per time bucket, split by activity type; switches to
     daily buckets for longer windows.
  3. **Activity Density Matrix** (`viz-heatmap`) — 7×24 UTC weekday/hour
     heatmap with a `visualMap` range slider; empty state when no events.
  4. **Workspace Coverage Radar** (`viz-radar`) — 9 independently scaled axes
     (projects, conversations, messages, memory, knowledge, agents, tools,
     skills, Git repositories) with raw-value tooltips; empty state when the
     whole workspace is empty.
  5. **Knowledge Treemap** (`viz-treemap`) — knowledge documents grouped by
     category/tag with breadcrumb drill-down; honest empty state at 0 docs.
  6. **Activity Flow — Subsystem → Outcome** (`viz-sankey`) — activity type to
     status flow; draggable nodes, source-colored links; empty state with no
     activity.
  7. **API Attack Surface Sunburst** (`viz-surface`) — `/api/<area>` → method
     hierarchy from OpenAPI with read-only vs mutating split; this is an
     inventory of the app's own routes, not a penetration test.
  8. **Repository Working-tree Breakdown** (`viz-repos`) — horizontal stacked
     bars of staged/modified/untracked files per registered repository; honest
     empty state at 0 repos.
- **Interactions:** tooltips, legend toggles, data-zoom sliders on the
  spectrum, visualMap range filtering on the heatmap, treemap breadcrumb drill,
  draggable Sankey nodes, sunburst ring drill, axis/row hover on the bars.
- **Performance:** charts render once per data/theme change (no continuous
  animation loop), animations are disabled globally when the user pauses or
  system reduced motion is set (`ANIMATIONS STATIC` badge), and `ResizeObserver`
  resizes instances.

### 4.5 Security Posture & Integrity Panel

- **Rendering:** React + Tailwind DOM (`security-telemetry.tsx`), no chart
  library.
- **Data source:** live `overview.security` + `overview.not_available`.
- **Content:** posture summary, README/safe defaults, provenance & data
  integrity notes, API route surface counts (read-only vs mutating), explicit
  list of unavailable telemetry, and the reminder that the Threat Globe live
  mode stays empty until a verified geo feed is connected.

### 4.6 Dashboard Command Deck hero (home route)

- **Rendering:** Canvas 2D neural pulse canvas + SVG progress rings + DOM KPI
  chips (`frontend/src/components/dashboard/command-deck.tsx`). Deliberately no
  ECharts or Three.js on `/` so the landing page stays light.
- **Data source:** live `GET /api/visualizations/overview?window=7d` and
  `/ai-graph?window=7d`, with source, generated-at time, connection state,
  error/retry state and a pause control. Particles replay recorded events only.
- **Purpose:** previews the Intelligence direction on the landing page and
  links to `/intelligence`; it is superseded visually by the full Dashboard
  Command Centre redesign documented separately.

### 4.7 Intelligence Center orchestration & HUD

- **Live/Preview toggle** (`intel-mode-live` / `intel-mode-preview`), window
  selector (24H / 7D / 30D / ALL), refresh, pause/resume animations, and
  status badges for connection, data layer, source, last-updated time.
- **Performance HUD:** measured FPS, JS heap (when the browser exposes
  `performance.memory`), WebGL availability, motion state and active renderer
  list.
- **Per-panel states:** loading, empty (honest), error with retry; failed
  endpoints mark the header `Degraded` and retry only the failed resources.
- **Preview banner:** explicitly explains that only Topology and the Globe
  switch to synthetic overlays and the other three panels remain live.
- **Navigation:** `/intelligence` added to `NAVIGATION_ITEMS` as **Intelligence**
  (Radar icon) directly after Dashboard (13 items total).

## 5. Performance considerations (Ryzen 5 5500U / 16 GB / iGPU)

- Heavy libraries are code-split: ECharts only loads inside `/intelligence`;
  Three.js only loads after choosing 3D topology; the home route loads neither.
- Every canvas visual uses `devicePixelRatio` capping, `ResizeObserver` with
  debounced resize, and `IntersectionObserver`-gated animation (`useInView`).
  Offscreen visuals stop their rAF loops.
- No polling timers: data refreshes on mount, window change, mode change, or
  explicit user refresh. Fetches are abortable (`AbortController`).
- Particle budgets: neural matrix ≤ 18 pulses; 2D topology ≤ 120 scene
  particles; 3D topology ≤ 36 pulse sprites; threat globe fixed per demo
  dataset. Reduced-motion preference and the Pause button both halt
  continuous animations and freeze ECharts animations.
- Preview mode skips live topology/threat fetches entirely.
- Measured in-app during verification: ~59 FPS on the Intelligence Center,
  JS heap ~41 MB of a 4192 MB cap, WebGL available, no console errors.

## 6. Accessibility

- Canvas elements expose descriptive `aria-label`s that include current
  node/event counts and keyboard instructions; controls are real `<button>`
  elements with `aria-pressed` state and visible focus rings.
- Keyboard support: topology and neural matrix pan/zoom/reset/deselect; the
  pause toggle, mode and window selectors are standard buttons.
- Color is never the only signal: labels, legends, icons and text badges
  accompany every category/status color. Reduced-motion media queries in
  `globals.css` disable decorative transitions.

## 7. Verification performed

Environment: Next.js 16.5.3 dev server at `localhost:3000`, FastAPI backend at
`127.0.0.1:8000`, in-app Chromium browser at an ~800×526 CSS px viewport and a
390 px same-origin iframe for mobile width.

Verified in-browser:

- Live mode: connection `CONNECTED · 127.0.0.1:8000`, source
  `LIVE_LOCAL_DATABASE`, 6 neural nodes / 6 real edges / 1 recorded event,
  6 live topology nodes, threat globe live empty overlay, 8 analytics panels
  (treemap and repos show honest empty states at the baseline database),
  security posture panel.
- Preview mode: preview banner, watermarks on topology and globe, demo
  topology with synthetic flows wording, globe populated with synthetic events
  and region/category filters working, inspector details for a synthetic
  event.
- Interactions: neural feed selection + inspector, legend toggle, zoom in/reset,
  topology legend toggle, topology 3D mount (`Three.js · lazy-loaded`, WebGL
  canvas created, no console errors), 2D switch back, window switches
  (7D → 24H), pause toggle (FPS → `Paused`, analytics badge `ANIMATIONS STATIC`),
  refresh.
- API failure state: with the backend stopped, the header switched to
  `Degraded · 2 endpoints failed` with retry; restarting the backend and
  retrying restored live data.
- Mobile 390 px iframe: no horizontal overflow on `/intelligence`
  (`scrollWidth === innerWidth`), HUD reflows to a single column.
- Existing home dashboard still renders its original sections with the
  Command Deck hero above them.

Not exercised in this batch (stated honestly):

- Populated treemap, Sankey, repositories bar and knowledge drill were not
  screenshot-verified against non-empty data because the baseline local
  database contains 0 knowledge documents and 0 repositories. Their option
  builders handle empty datasets with explicit empty states, which were
  verified. (Seeded-data verification is planned with the Dashboard Command
  Centre work.)
- Touch gestures (pinch/drag) on the canvases were not exercised on a physical
  touch device.
- WebGL failure fallback was verified by code path review and the 2D switch; an
  actual browser with WebGL disabled was not available in this environment.

## 8. Automated checks

| Check | Result |
|-------|--------|
| `npx tsc --noEmit` (frontend) | passed |
| `npm run lint` (frontend) | passed, 0 errors / 0 warnings |
| `npm run build` (frontend) | passed; 15 routes incl. `/intelligence` |
| `.venv\Scripts\python.exe -m pytest -q` (backend) | 67 passed, 1 pre-existing warning |

## 9. Known limitations

- The live Threat Globe has no geographic data source; it is intentionally
  empty. Preview events are synthetic and watermarked.
- The AI Neural Matrix reflects subsystem records, not an autonomous
  multi-agent orchestration engine (none exists).
- Analytics values on a fresh database are mostly zero or single digits; that
  is the honest state of the local data.
- ECharts charts share one lazy chunk; first paint of the analytics section
  occurs after that chunk loads (a loading state is shown).
