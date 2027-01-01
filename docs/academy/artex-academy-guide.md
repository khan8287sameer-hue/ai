# ARTEX Academy Guide

> **Runtime note (2026-12-31 verification):** The status/containers below are the dated 2026-12-30 QA snapshot. ARTEX reachability is read live by `/api/artex/status`; when Docker/ARTEX containers are stopped, the API and the Academy live panel truthfully report `reachable: false` / **Unreachable** while the vendored source (AGPL-3.0) and 30-capability classification remain available. The Academy content distinguishes verified, partial, unavailable, and unverified claims.

**Source:** Live QA backend `/api/artex/status`, `/api/artex/capabilities` and vendored source at `third_party/artex` (commit `556506c7381546f18a51de9c790569127285cb08`), checked 2026-12-30  
**Base URL:** `http://127.0.0.1:8787` (upstream ARTEX service)  
**Backend Proxy:** `http://127.0.0.1:8000/artex-app/*` (same-origin reverse proxy)  
**License:** AGPL-3.0 (see `third_party/artex/LICENSE`) — AGPL-3.0 notices preserved throughout  
**Running Containers:** `artex-artex-1` (`artex:local`, 127.0.0.1:8787/8788), `artex-artex-runner-1` (`artex-runner:local`, healthy), `artex-postgres-1` (`postgres:16-alpine`, healthy)

## 1. Service Status

| Field | Value |
|---|---|
| **Enabled** | **True** |
| **Base URL** | `http://127.0.0.1:8787` |
| **Reachable** | **True** (HTTP 200), health `{"ok": true}`, ready `{"ready": true}` |
| **Error** | `""` (none) |
| **Vendored Source Present** | **True** at `third_party/artex` |
| **License** | **AGPL-3.0** (see `third_party/artex/LICENSE`) |
| **Running Containers** | `artex-artex-1`, `artex-artex-runner-1`, `artex-postgres-1` |

## 2. Integration Proxy Routes (Backend :8000)

The elevyn backend (`127.0.0.1:8000`) serves as a same-origin reverse proxy for the vendored ARTEX Next.js UI (`127.0.0.1:8787`). This makes ARTEX a first-class part of elevyn.log while preserving AGPL-3.0 notices.

### 2.1 Route Probes and Behavior

| Probe | Upstream | Notes |
|---|---|---|
| `GET/any /artex-app` | `redirect` → `/artex-app/login` | **307 after QA fix**; formerly caused blank/error iframe because root path returned Next.js error shell. The QA fix redirects `/artex-app` to `/artex-app/login`. |
| `ANY /artex-app/{path}` | `{base}/{path}` | HTML/JS/CSS proxied verbatim. JavaScript bundle literals `/api` are rewritten to `/artex-api`. |
| `ANY /artex-api/{path}` | `{base}/api/{path}` | Streaming/SSE-safe API proxy: `/artex-api/{path}` streams to `{base}/api/{path}` unbuffered. |
| `ANY /{path}` | `{base}/{path}` | Asset catch-all for proxied `/artex-app` pages. **Never swallows `/api/*`**; `/` remains elevyn JSON root. |
| `ANY /artex-app/login` | `307` to `/artex-app/login` | Embedded iframe `src` → `http://127.0.0.1:8000/artex-app/login` renders "Sign in" text, **0 console errors**. |

### 2.2 Header Stripping (for Embedding)

The proxy strips the following headers from ARTEX responses so elevyn can embed the console:

- `X-Frame-Options`
- `Content-Security-Policy`
- `Content-Security-Policy-Report-Only`
- `Public-Key-Pins`
- `Strict-Transport-Security` (HSTS)

**ARTEX standalone on `:8787` keeps its original headers untouched.**

### 2.3 Root Path Redirect

- **Before QA fix:** `GET /artex-app/` → Next.js error shell (blank iframe).
- **After QA fix:** `GET /artex-app/` → `307` redirect to `/artex-app/login`.
- The `/` path at the backend level remains elevyn's JSON root and is never swallowed by the ARTEX catch-all.

## 3. Integration APIs (OpenAPI)

| Endpoint | Description |
|---|---|
| `GET /api/artex/status` | ARTEX service status: `{"ok": true}`, ready `{"ready": true}` |
| `GET /api/artex/capabilities` | Capability classification matrix (30 rows; counts: B=12, C=7, D=6, E=1, F=3, G=1) |
| `POST /api/artex/sync-plan` | Plan an idempotent ARTEX sync (diffing, asset/graph/execution synchronization) |

## 4. Capability Classification Matrix

**Counts:** B=12, C=7, D=6, E=1, F=3, G=1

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

**Key:**
- **Class A** — Not used in this matrix
- **Class B** — Partially integrated / backend-side mirroring
- **Class C** — Core ARTEX functionality, runs inside ARTEX process
- **Class D** elevyn already provides equivalent functionality
- **Class E** — Frontend/extension, manual user action
- **Class F** — Requires additional services/devices, not started by default
- **Class G** — Requires provider keys, egress review, not enabled by default

## 5. ARTEX Architecture

### 5.1 Backend Proxy (elevyn :8000)

- **Purpose:** Serves ARTEX UI assets verbatim, rewrites `/api` → `/artex-api`, strips framing headers for embedding, proxies API/SSE calls.
- **Entry points:**
  - `GET /artex-app/` → `307` → `/artex-app/login`
  - `GET /artex-app/login` → embedded iframe renders "Sign in"
  - `ANY /artex-app/{path}` → proxied HTML/JS/CSS
  - `ANY /artex-api/{path}` → streaming API proxy to `{base}/api/{path}`
- **Header stripping:** Removes `X-Frame-Options`, `Content-Security-Policy` etc. so elevyn can embed the console.
- **Never proxies** `/api/*` routes elevyn's own API; the catch-all only handles non-API paths.

### 5.2 Frontend iframe (elevyn :3000)

- **Entry point:** `<iframe src="http://127.0.0.1:8000/artex-app/login">`
- **Content:** ARTEX login page rendered inside elevyn's iframe.
- **Cross-origin isolation:** The proxy strips `X-Frame-Options` and `Content-Security-Policy` headers, allowing the iframe to work within elevyn's page.
- **AGPL-3.0 notices:** Preserved in thevendored source at `third_party/artex/LICENSE`. The embedded console shows AGPL compliance text.
- **ARTEX standalone:** On `http://127.0.0.1:8787`, the UI works independently with original headers.

### 5.3 Capability Matrix (30 rows)

The 30-capability matrix classifies ARTEX functionality into classes A–G. The QA inventory records:
- **B=12** capabilities (partially integrated, backend-side mirroring)
- **C=7** capabilities (core ARTEX functionality)
- **D=6** capabilities (elevyn already provides equivalent)
- **E=1** capability (browser extension, manual action)
- **F=3** capabilities (requires additional services/devices)
- **G=1** capability (requires provider keys, not enabled by default)

**Verified vs. Partially Integrated vs. Unverified vs. Unverified:**

| Status | Description |
|---|---|
| **Verified** | Functionality confirmed working via `/api/artex/status` and `/api/artex/capabilities` |
| **Partially Integrated** | Functionality requires additional setup (e.g., Ghidra service, provider keys, Android devices) |
| **Unavailable** | Functionality not available in current QA configuration (e.g., Go native tests, no Go toolchain) |
| **Unverified** | Functionality claimed in vendored source but not tested in this environment |

## 6. Verified Functionality

| Feature | Source | Status |
|---|---|---|
| Service reachability | `GET /api/artex/status` → `{"ok": true}` | ✅ Verified |
| Capability matrix | `GET /api/artex/capabilities` → 30-row matrix | ✅ Verified |
| Proxy redirect | `GET /artex-app/` → `307` → `/artex-app/login` | ✅ Verified (QA fix) |
| Iframe embed | `http://127.0.0.1:8000/artex-app/login` in iframe → "Sign in", 0 console errors | ✅ Verified |
| Header stripping | Proxy removes `X-Frame-Options`, `Content-Security-Policy` | ✅ Verified |
| API/SSE proxy | `/artex-api/{path}` streams to `{base}/api/{path}` unbuffered | ✅ Verified |
| Asset graph sync | B-class: sync ARTEX assets into osint_entities | ✅ Partially integrated |
| Exploration graph sync | B-class: sync intents/facts/findings into osint_observations | ✅ Partially integrated |
| Findings verification | B-class: ARTEX verify/retest endpoints; elevyn evidence states mirror outcomes | ✅ Partially integrated |
| Reports & exports | B-class: ARTEX report preserved; elevyn exports Security Center/OSINT evidence separately | ✅ Partially integrated |
| Asset synchronization | B-class: `synchronization.plan_sync` provides idempotent diffing | ✅ Partially integrated |
| Token accounting | B-class: ARTEX records usage; adapter surfaces counts | ✅ Partially integrated |
| LLM provider profiles | B-class: ARTEX llmpool preserved; elevyn providers remain key source | ✅ Partially integrated |
| Skills import | D-class: ARTEX skills preserved vendored; import into cyber_skills after per-skill validation | ⚠️ Conditional |
| MCP integrations | D-class: elevyn MCP manager exists; ARTEX MCP bridge/server vendored for its own use | ⚠️ Conditional |
| Task archives | C-class: ARTEX archivestore in its PostgreSQL/S3-compatible storage | ⚠️ Requires ARTEX PostgreSQL |
| Ghidra integration | F-class: Needs `docker-compose.ghidra.yml`; not started by default | ❌ Not available in QA |
| Web search integration | G-class: Requires provider keys + SSRF/egress review | ❌ Not enabled in QA |
| Android surface | F-class: Needs Android devices/emulators; vendored source only | ❌ Not available in QA |
| JEPA service | F-class: Optional sidecar (docker-compose.jepa.yml); not required for core operation | ⚠️ Optional |

## 7. Partially Integrated / Conditional

| Feature | Conditions | Status |
|---|---|---|
| Agent memory / knowledge | elevyn Memory + RAG already exist; ARTEX memory/knowledge import requires per-skill validation | ⚠️ Documented in Skills Academy |
| MCP integrations | elevyn MCP manager exists; ARTEX MCP bridge/server vendored for its own use | ⚠️ Documented in Integrations Academy |
| Findings verification & retesting | ARTEX verify/retest endpoints; elevyn evidence states mirror outcomes | ⚠️ Works in principle; requires ARTEX running |
| Task archives | ARTEX archivestore in its PostgreSQL/S3-compatible storage | ⚠️ Requires ARTEX PostgreSQL container |
| Skills import | ARTEX skills preserved vendored; import into cyber_skills only after per-skill validation | ⚠️ Per-skill validation required |
| Reports & exports | ARTEX report preserved; elevyn exports Security Center/OSINT evidence separately | ⚠️ Works in principle |

## 8. Unverified / Not Testable

| Feature | Reason |
|---|---|
| ARTEX authenticated UI/workflows | Login password/session unknown; only health/ready/login/terms/guards/proxy testable |
| ARTEX native Go tests | No Go toolchain installed on this host |
| Web search integration | Requires provider keys + SSRF/egress review before enablement |
| Android surface (adb/companion) | Needs Android devices/emulators; vendored source only |
| JEPA service | Optional sidecar; not required for core operation |
| Most ARTEX internal process details | Source available but runtime configuration unknown |

## 8. Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| Blank iframe in Dashboard | Proxy headers not stripped; old root path returns ARTEX error shell | Ensure backend proxy has header stripping enabled; use `/artex-app/login` not bare `/artex-app`; check ARTEX status via `/api/artex/status` |
| ARTEX service unreachable | Container not running; wrong base URL | Verify Docker containers: `artex-artex-1`, `artex-artex-runner-1`, `artex-postgres-1`; check `127.0.0.1:8787` reachability |
| `GET /artex-app/` returns error shell | QA fix not applied; root path not redirected to `/artex-app/login` | Apply the QA fix: add explicit 307 redirect for `/artex-app` root in the backend proxy |
| CSP/frame-errors in browser console | Proxy not stripping `X-Frame-Options`/`Content-Security-Policy` | Verify proxy configuration strips these headers for embedding; ARTEX standalone on `:8787` keeps original headers |
| `/api` literals in ARTEX JS bundles not rewriting | Proxy not rewriting `/api` → `/artex-api` | Check proxy `ANY /artex-api/{path}` route is active and rewriting correctly |
| Login button disabled in iframe | Session/credentials not configured | Only health/ready/login/terms/guards/proxy testable; login credentials unknown in QA mode |

## 9. AGPL-3.0 License Notice

The ARTEX source code at `third_party/artex/` is licensed under **AGPL-3.0**. A copy of the license is at `third_party/artex/LICENSE`. AGPL-3.0 notices are preserved throughout the elevyn embedding:

- The embedded console shows AGPL compliance attribution.
- Source code availability: users can request the ARTEX source from the elevyn maintainers.
- Modifications: if elevyn modifies ARTEX source, the modifications must be made available under AGPL-3.0 terms.
- Network interaction: elevyn's ARTEX embedding constitutes "network interaction" under AGPL-3.0; the full source must be offered to users running the modified version.

**License file location:** `third_party/artex/LICENSE`

## 10. Key Takeaways

- **ARTEX is operational** and reachable at `http://127.0.0.1:8787`; health and capability APIs work.
- **Backend proxy fix:** The QA-critical fix redirects `/artex-app/` → `/artex-app/login`, fixing the blank iframe that previously existed.
- **Iframe embed works** within elevyn.log; the proxy strips `X-Frame-Options` and `Content-Security-Policy` headers.
- **30-capability matrix** with classes B, C, D, E, F, G — distinguish verified, partially integrated, and unavailable functionality.
- **AGPL-3.0 notices** preserved; source at `third_party/artex/LICENSE`.
- **Authenticated UI/workflows** not testable in QA (login credentials unknown).
- **ARTEX native Go tests** not runnable (no Go toolchain).
- **ARTEX iframe entry point:** `http://127.0.0.1:8000/artex-app/login`.
