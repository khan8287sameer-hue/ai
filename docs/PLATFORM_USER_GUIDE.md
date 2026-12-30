# Platform User Guide — ELEVYN.LOG Tools & Skills Ecosystem

**Date:** 2026-12-30 · **Schema:** v23 · **Backend:** `127.0.0.1:8000` · **Frontend:** `http://localhost:3000`

ELEVYN.LOG is a local-first AI + cybersecurity workstation. The Tools & Skills Ecosystem adds a universal capability registry (`capability_tools`, `capability_skills`, `capability_executions`), live host detection, honest status reporting, human-approval-gated execution, and metadata (permissions, input/output schemas, risk, timeout, documentation, test status) on every tool and skill.

Nothing in this system auto-installs binaries, bypasses approval, establishes authorization for active security testing, or routes other tools through a VPN.

---

## 1. Starting the platform

### One-command launcher (recommended)

```powershell
cd C:\Users\Lenovo\elevyn.log
.\start-elevyn.ps1
```

Equivalent: `.\start-elevyn.cmd`, `npm start` (repo root), `npm run start:prod` (production frontend build then `next start`). The launcher checks prerequisites, warns if Ollama is not reachable on `127.0.0.1:11434`, starts the FastAPI backend, waits for `GET /api/health`, starts the Next.js frontend, and opens `http://localhost:3000`.

### Manual startup (development)

```powershell
# Backend (from repo root)
cd C:\Users\Lenovo\elevyn.log\backend
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

# Frontend (second terminal)
cd C:\Users\Lenovo\elevyn.log\frontend
npm run dev
```

- Open the UI at **`http://localhost:3000`**. In Next.js 16 dev mode, `127.0.0.1` is blocked by the dev origin rules; always use `localhost`.
- Backend binds to loopback only (`127.0.0.1:8000`); no authentication is needed because the app is local-only and protected by an Origin/Host guard + loopback CORS regex. Do not expose it publicly.
- **Ollama** is expected at `127.0.0.1:11434`. If it is offline, AI chat endpoints report unavailable/503; the rest of the app, including capability detection and execution, still works.
- **ARTEX** (vendored Cyber Range stack) runs separately via Docker at `127.0.0.1:8787` and is proxied same-origin under `/artex`. Its `artex:local` Docker image also supplies three catalogued `docker_artex` tools (`subfinder`, `httpx-pd`, `nuclei`).

### First-time setup

`.\setup-elevyn.ps1` checks Python 3.11+ (3.12 recommended) and Node.js, then installs backend/frontend dependencies. See `SINGLE_COMMAND_STARTUP.md` for full launcher details.

---

## 2. Where to find Tools and Skills

Open `http://localhost:3000`:

- **Tools** — sidebar → Tools (`/tools`). Shows the **Capability tools** panel (live detection + execution) above the legacy native tool definitions.
- **Skills** — sidebar → Skills (`/skills`). Shows the **Capability skills** panel above the legacy skill catalogue.
- Both pages have a **Back** button in the page header ("Go back to previous page"). It returns to the previous page in browser history, or to the Dashboard (`/`) when there is no history.

The legacy panels remain for existing native records; the capability panels are the live registry backed by schema v23.

---

## 3. Tools page — detection, metadata and execution

### Summary and filters

- Header line shows **operational** count, **not installed** count, and **total** (live on this host: 27 operational · 46 not installed · 90 total).
- **Search capability tools** — filters by id, name, description, vendor, category, binary name.
- **Filter by category** — `osint`, `network`, `web`, `code`, `threat`, `forensics`, `dev`, `testing`, `cloud`, `ai`, `utility`.
- **Filter by health status** — `operational`, `installed_misconfigured`, `not_installed`, `unsupported`, `missing_dependency`, `disabled`, `failed_health_check`, `unknown`.
- **Refresh detection** — calls `POST /api/capabilities/tools/refresh` and re-probes this host (`shutil.which`, fixed version probes, and Docker entrypoint probes for ARTEX tools). Results are reported in a toast: operational / not installed / total.

### Tool cards

Each card shows name, category, adapter kind (`binary`, `docker_artex`, `api`, `internal`, `none`), health status, description, detected version and binary path (or `—`), and "Approval required" when binary/Docker execution needs a human approval. Status is never fabricated: `Operational` requires an executable adapter whose detection succeeded.

### Detail dialog

Click a card to open its detail dialog. It displays:

- Health status, adapter, **RISK** badge, **ENABLED** state, **TESTS** badge (`passed` / `partial` / `not_tested` / `not_applicable`).
- Description, vendor, license, binary name/path, detected version, version arguments, **timeout** (`timeout_seconds`), **test status**, last checked timestamp.
- **Requirements** labels (approval required, network required, workspace read, etc.).
- **Permissions** badges (e.g. `network:dns`, `process:execute`, `docker:run`, `read:workspace`, `read:vpn`).
- **Input schema** and **Output schema** as JSON.
- **Documentation** text and **Install hint**.

From here:

- **Health check** re-detects this single tool (`POST /api/capabilities/tools/{id}/health`).
- **Execute** opens the execution dialog when the tool is operational. For `api`/`internal` tools, fields are generated from the input schema (e.g. `HOST` for DNS lookup, `URL` for HTTP headers, `PATH` for file info). For `binary`/`docker_artex` tools, an optional `args` field accepts space-separated or JSON list arguments and becomes an argv list (no shell).
  - API/internal executions run in-process and return a **COMPLETED** or **FAILED** result with duration and JSON output.
  - Binary/Docker executions create a pending terminal approval and return `awaiting_approval` with an `approval_id`. Approve or deny it in the existing **Terminal** approvals UI/API; approval is per run. Never assume approval was granted.
  - Refusals are honest: non-operational tools return HTTP 409 (`tool_not_operational` / `unsupported_adapter`), blocked skill execution returns `409 missing_tools`, pending skills return `409 skill_not_wired`; every attempt is written to `capability_executions`.

### What statuses mean

| Health status | Meaning |
|---|---|
| `operational` | Detection succeeded and an executable adapter exists (binary/Docker still need per-run approval). |
| `not_installed` | The catalogue knows a binary/service for this tool, but it is not present on this host/image. Install hint shown; never auto-installed. |
| `unsupported` | No runner is wired and no binary is configured (`adapter = none`). Discovery-only. |
| `missing_dependency` | Required runtime dependency missing (e.g. `dnsx` entrypoint unavailable in `artex:local`). |
| `installed_misconfigured` | Binary exists but no runner is wired / configuration incomplete. |
| `disabled` / `unknown` / `failed_health_check` | Disabled by user, not yet detected, or detection probe failed. |

Test status vocabulary: `passed` (dedicated end-to-end automated test), `partial` (generic runner/approval tests only), `not_tested`, `not_applicable` (discovery-only row, no executable adapter).

---

## 4. Skills page — workflows, blockers and agent mapping

### Summary and filters

- Header counts show **operational** skills and **total** (live on this host: 9 · 100).
- **Search capability skills**, **Filter by category**, and **Operational only** checkbox filter the grid.
- The **Agent assignments** table shows the 12 seeded capability roles with their database id (`role#id`), mapped tool count and mapped skill count.

### Skill cards and detail dialog

Cards show name, category, difficulty, risk badge, status (`OPERATIONAL` or `NEEDS SETUP`), description, and `Missing: <tool ids>` when required tools are unavailable.

The detail dialog adds:

- Version, **TESTS** badge, **INSTRUCTIONS**, **REQUIRED TOOLS** (and missing-tool notice explaining execution is blocked until installed), **PERMISSIONS**, **CATEGORY**, **TIMEOUT**, **INPUT SCHEMA**, **OUTPUT SCHEMA**, **DOCUMENTATION**, and **WORKFLOW STEPS**.

**Execute skill** opens a dialog with fields derived from the skill's input schema (e.g. `TARGET` for DNS Intelligence, `FILE PATH` for file/document/log skills).

### Status semantics

| Status | Meaning | Execution behavior |
|---|---|---|
| `executable` (operational) | Non-empty workflow and every declared required tool + workflow step tool is operational. | Runs workflow steps sequentially, returns step outputs, records `completed` or `failed`/`partial`. |
| `wired (blocked)` / Needs setup | Non-empty workflow but at least one required tool is not operational (live example: `document-metadata-analysis` needs `exiftool`). | Refused with HTTP 409 `missing_tools`; failed attempt recorded. |
| `pending` | Empty workflow — instructions are guidance only. | Refused with HTTP 409 `skill_not_wired`; failed attempt recorded. Manual agent use of the instructions is not a registry execution and must never be reported as `completed`. |

Live counts: **10 workflow-wired** — **9 executable now** — **1 wired-blocked** (`document-metadata-analysis` missing `exiftool`) — **90 pending**. See `SKILL_ECOSYSTEM_CATALOG.md` and `SKILL_EXECUTION_MATRIX.md`.

Wired skills that contain an approval-gated binary/Docker step would be refused with `409 approval_required` rather than silently creating approvals (no currently wired skill uses a binary/Docker step).

### Agent assignments

Twelve roles are seeded into the existing `agents` table (`ensure_capability_agents`, ids 2–13 on this host): `osint-analyst`, `network-investigator`, `web-security-analyst`, `code-security-auditor`, `threat-intelligence-analyst`, `forensics-analyst`, `developer`, `devops-engineer`, `qa-engineer`, `ai-engineer`, `general-assistant`, `security-orchestrator`. Mapping declares intended access scope only; it does not make missing tools present, does not approve binary/Docker runs, and does not grant authorization for active testing. Full matrix: `AGENT_CAPABILITY_MATRIX.md`.

---

## 5. Safety rules you must know

- **No auto-install:** missing tools stay missing; the UI shows an install hint for manual installation.
- **Approval gate:** `binary` and `docker_artex` execution requires a human decision through `terminal_approvals` (per run). Agent roles do not substitute for approval. `api`/`internal` tools are passive/read-only and do not require approval but are still input-validated and audited.
- **Automatic detection probes:** refresh/health detection runs fixed catalogue version probes for installed binaries and `docker run --rm --entrypoint <tool> artex:local <version_args>` for ARTEX tools without approval (fixed args, no user input). This is a host-trust trade-off documented in `CAPABILITY_SECURITY_REPORT.md`.
- **Argument validation:** user `args` must be a list of strings ≤ 500 chars without CR/LF/NUL or shell metacharacters; subprocesses run with `shell=False`. There is no per-flag allow-list — the approval prompt shows the exact command, and the human reviewer is the control.
- **SSRF guard (`http-headers`):** validates the initial URL and resolves DNS before connecting; rejects loopback, private, link-local/metadata, multicast, reserved and unspecified addresses with HTTP 403 `ssrf_blocked`. Redirects are followed manually (max 5 hops) and **each hop is re-validated** before requesting it. Response bodies are not stored; only allow-listed headers and cookie names are returned. This guards passive header checks only; it is not a general scanner proxy.
- **Workspace confinement (`file-info` and file/log/document skills):** paths must resolve (`Path.resolve()`, including symlinks) inside `TERMINAL_WORKSPACE_ROOTS` (default `workspace`); otherwise HTTP 403 `path_outside_workspace`. Large files are hashed in chunks; text preview is capped.
- **Active security testing:** requires explicit authorization plus backend scope/Guard policy; VPN use does not establish authorization and does not auto-route tools. ARTEX active dispatch additionally requires `can_dispatch` (authorized investigation + per-job grant).
- **VPN:** `vpn-status` is a read-only status reader only; it never creates tunnels or routes other tools. WireGuard is not installed on this host, so the VPN toggle is honestly disabled/off. See `VPN_GUIDE.md` and `VPN_INTEGRATION_REPORT.md` for manual WireGuard installation.
- **No sandbox claims:** after approval, binaries/Docker tools run with the user's host privileges.
- **Audit:** every attempt writes a `capability_executions` row (kind, tool/skill id, inputs, status, output, error, approval_id, duration, timestamps). Recent executions are available via `GET /api/capabilities/executions`.

---

## 6. API quick reference

Base URL `http://127.0.0.1:8000`; all paths below are under `/api`. Errors: `{"detail": {"detail": "...", "type": "<code>", ...details}}`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/capabilities/tools?category=&health=&q=&limit=&offset=` | List tools (`{tools, total}`). |
| POST | `/capabilities/tools/refresh` | Re-detect all tools (`{summary, tools}`). |
| GET | `/capabilities/tools/{tool_id}` | Get one tool with full metadata. |
| POST | `/capabilities/tools/{tool_id}/health` | Re-detect one tool. |
| POST | `/capabilities/tools/{tool_id}/execute` | Body `{inputs: {...}, approval_id?: int}`. Returns the execution record (202 when awaiting approval). |
| GET | `/capabilities/skills?category=&q=` | List skills (`{skills, total}`). |
| GET | `/capabilities/skills/{skill_id}` | Get one skill with metadata and missing tools. |
| POST | `/capabilities/skills/{skill_id}/execute` | Body `{inputs: {...}}`. Runs wired operational workflow or returns 409. |
| GET | `/capabilities/executions?kind=&tool_id=&skill_id=&limit=` | Execution history (max 200). |
| GET | `/capabilities/agents` | 12 role grants with tool/skill ids and agent DB ids. |
| GET | `/capabilities/summary` | Totals by health/category, skill counts, recent executions, mapped roles. |

Example:

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/capabilities/summary'
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8000/api/capabilities/tools/dns-lookup/execute' `
  -ContentType 'application/json' -Body '{"inputs":{"host":"example.com"}}'
```

---

## 7. Honest current state on this host (2026-12-30)

- Tools: **90 total** — **27 operational** (14 host binaries via PATH + 3 ARTEX container tools + 6 API/alias adapters + 4 internal readers), **46 not installed**, **16 unsupported** (no runner wired), **1 missing dependency** (`dnsx`). See `TOOL_EXECUTION_MATRIX.md`.
- Skills: **100 total** — **9 executable**, **1 wired-blocked**, **90 pending**. Only `dns-intelligence` has a dedicated end-to-end automated test (`passed`); the other wired skills are `partial`.
- Agents: **12 mapped roles**; most mapped tools are not installed on this host.
- VPN: control plane exists; WireGuard is not installed, so tunnel status is OFF/disabled honestly.
- ARTEX: unchanged; three catalogued tools run via `artex:local` (`subfinder`, `httpx-pd`, `nuclei`), Docker required; `dnsx` entrypoint probe fails (`missing_dependency`).
- Ollama: may be unreachable; AI chat routes can return 503 while the capability registry still works.
- Tests: backend `409 passed, 1 skipped` (including 31 capability tests); frontend TypeScript/ESLint clean and production build passes; browser QA confirms Tools/Skills metadata dialogs, DNS lookup + DNS Intelligence execution, blocked `document-metadata-analysis`, filters, and Back button navigation with 0 app console errors. Details in `CAPABILITY_TEST_REPORT.md`.

---

## 8. Troubleshooting

- **"Failed to load" / backend errors in UI:** confirm backend is listening on `127.0.0.1:8000` (`Invoke-RestMethod http://127.0.0.1:8000/api/health`) and open the frontend at `http://localhost:3000`.
- **Tool shows not installed:** install it manually (see the detail dialog install hint), then click **Refresh detection** or the tool's **Health check**.
- **Execution returns awaiting_approval:** approve/deny the pending request in the Terminal approvals UI/API. Check `GET /api/capabilities/executions?tool_id=<id>` for status.
- **Skill shows Needs setup:** install the listed missing tools (e.g. `exiftool`), refresh detection; the skill becomes executable only when every required tool is operational.
- **Skill execute says not wired (409):** pending skills have guidance only; no workflow exists.
- **VPN toggle disabled:** install WireGuard for Windows manually (`VPN_GUIDE.md`), then refresh `/api/vpn/status`.
- **Long detection refresh:** version probes and Docker entrypoint checks have timeouts; missing Docker/image yields `missing_dependency` rather than hanging.

---

## 9. Documentation map

- Catalogues: `TOOL_ECOSYSTEM_CATALOG.md`, `SKILL_ECOSYSTEM_CATALOG.md`
- Live matrices: `TOOL_EXECUTION_MATRIX.md`, `SKILL_EXECUTION_MATRIX.md`, `AGENT_CAPABILITY_MATRIX.md`
- Audits/reports: `CAPABILITY_AUDIT.md`, `CAPABILITY_SECURITY_REPORT.md`, `CAPABILITY_TEST_REPORT.md`, `VPN_INTEGRATION_REPORT.md`, `IMPLEMENTATION_REPORT.md`
- API: `MASTER_API_REFERENCE.md`; architecture/startup: `SINGLE_COMMAND_STARTUP.md`, `ARCHITECTURE.md`; ARTEX: `ARTEX_*.md`; OSINT: `OSINT_*.md`
