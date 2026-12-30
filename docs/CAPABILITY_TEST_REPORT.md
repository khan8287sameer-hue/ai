# Capability Test Report — Tools & Skills Ecosystem (schema v23)

**Date:** 2026-12-30
**Environment:** Windows host · Python 3.12.10 (`backend\.venv`) · Node.js v24.19.0 · Next.js 16.5.3 · Backend `127.0.0.1:8000` · Frontend `http://localhost:3000` · Live DB `backend/data/elevyn.db` (schema v23)

All results below are real command output observed on this host. Nothing was installed to make tests pass.

---

## 1. Backend tests

### Full suite

```powershell
cd C:\Users\Lenovo\elevyn.log\backend
.\.venv\Scripts\python.exe -m pytest -q
```

Result: **409 passed, 1 skipped, 1 warning in 150.14s** (warning is the pre-existing `pytest-asyncio` / Starlette TestClient deprecation, not a failure).

The suite includes:

- `tests/test_capabilities.py`: **31 passed, 1 warning in 5.19s**
- `tests/test_persistence.py`: updated to expect schema **v23** and migration tuple `(23, "capability_registry_metadata")` — passes within the full run.
- Existing Power Pack, OSINT, VPN, ARTEX integration, and platform tests — unchanged and passing.

### Capability test coverage (`backend/tests/test_capabilities.py`, 31 tests)

| Area | Tests | Evidence |
|---|---|---|
| Registry seed + counts | `test_seed_counts` | 90 tools, 100 skills seeded; 12 agents seeded in `agents` table. |
| Metadata completeness | `test_tool_and_skill_metadata_present` | Every tool/skill row carries permissions, input_schema, output_schema, docs, test_status (+ risk/timeout). |
| Migration v22 → v23 | `test_v23_metadata_columns_migrate_existing_tables` | Existing `capability_tools`/`capability_skills` tables receive additive columns via `SCHEMA_COLUMN_MIGRATIONS` (`permissions`, `input_schema`, `output_schema`, `docs`, `test_status`, `timeout_seconds`). |
| Filters + 404s | `test_tool_and_skill_filters`, `test_get_missing_tool_and_skill_404` | Category/health/search filters; unknown ids return 404. |
| Version sanitisation | `test_first_line_strips_ansi_codes` | ANSI escape sequences stripped before version extraction (ProjectDiscovery banners). |
| Detection | `test_detect_real_git_operational`, `test_detect_missing_binary_not_installed`, `test_detect_docker_tool_without_docker_missing_dependency`, `test_detect_api_tool_operational`, `test_tool_health_endpoint` | Real `git` detected; missing binary → `not_installed`; Docker tool without Docker → `missing_dependency`; API adapter → `operational`; single-tool health endpoint works. |
| API adapters | `test_dns_lookup_execute`, `test_rdap_and_ct_lookups_with_mock_transport` | DNS lookup executes; RDAP/CT parsers work against mocked transports. |
| SSRF / redirects | `test_http_headers_ssrf_blocked_for_loopback_and_private`, `test_http_headers_redirect_to_private_blocked`, `test_http_headers_follows_public_redirect_manually`, `test_http_headers_success_with_mock_transport` | Loopback/private/metadata targets → 403 `ssrf_blocked`; public redirect to private host → blocked without contacting it; legitimate public redirect followed with per-hop re-validation; success path returns allow-listed headers only. |
| Workspace confinement | `test_file_info_inside_and_outside_workspace` | Paths inside configured workspace root succeed; traversal/outside path → 403 `path_outside_workspace`; directory listing capped. |
| Internal VPN reader | `test_vpn_status_internal` | `vpn-status` reads existing VPN service status; honest WireGuard-missing split. |
| Approval gate + argument safety | `test_binary_execute_requires_approval_then_runs`, `test_binary_execute_without_approval_when_not_required`, `test_binary_execute_rejects_shell_metacharacters`, `test_execute_not_operational_tool_409` | Binary execution creates a pending terminal approval (`awaiting_approval`, approval_id), runs only with an approved `approval_id` (pending → 409 `approval_pending`), validated argv with `shell=False`, metacharacters rejected, non-operational tool → 409. |
| Skill execution + gating | `test_skill_execute_dns_intelligence`, `test_skill_missing_tools_409_listing`, `test_skill_blocked_when_declared_required_tool_missing`, `test_skill_not_wired_for_empty_workflow`, `test_skill_operational_flag` | Wired operational skill executes and returns step output; skill with a declared required tool that is missing (e.g. `exiftool` for `document-metadata-analysis`) → 409 `missing_tools`; pending skill → 409 `skill_not_wired`; `operational` flag computed from workflow + all required/step tools. |
| Agents | `test_agents_endpoint_seeds_twelve_agents` | 12 roles seeded/matched in existing `agents` table and returned by `/api/capabilities/agents`. |
| Summary + audit | `test_summary_counts`, `test_executions_are_audited` | Summary totals match registry; every execution attempt (success and failure) is recorded in `capability_executions`. |

### Not covered by automated tests (honest gaps)

- **Per-tool binary/Docker success paths:** 42 tool adapters are marked `test_status = partial` because they share generic runner/approval tests but have no dedicated end-to-end invocation test each. `docker_artex` execution through approval is exercised by shared binary/approval code paths and detection probes, not by an end-to-end Docker run in the test suite.
- **Live public network assertions:** unit tests mock transports for RDAP/CT/HTTP headers; live outbound calls were spot-checked only for `dns-lookup` in browser QA (and previously for `http-headers`/ARTEX tools in earlier platform work).
- **Rules-not-wired discovery rows:** 42 tools (`adapter = none`) have no executable adapter; their `test_status = not_applicable`.
- **Ollama inference:** not exercised by capability tests; AI endpoints may return 503 if Ollama is offline.
- **ARTEX Go native tests:** no Go toolchain on this host; documented in existing ARTEX reports. No ARTEX source changed in this expansion.
- **WireGuard tunnel:** WireGuard for Windows is not installed on this host, so tunnel bring-up/traffic routing could not be tested; only control-plane status and `vpn-status` reader are verified.

---

## 2. Frontend checks

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Exit 0, no diagnostics. |
| ESLint (changed/new files) | `npx eslint src/lib/capabilities.ts src/components/capabilities/CapabilityToolsPanel.tsx src/components/capabilities/CapabilitySkillsPanel.tsx src/components/ui/back-button.tsx src/app/tools/page.tsx src/app/skills/page.tsx --quiet` | Exit 0, 0 errors. |
| Production build | `npm run build` | Exit 0. Compiled successfully in 1.865s; TypeScript check 19.7s; 30/30 static pages generated. Route list includes `/`, `/tools`, `/skills`, `/vpn`, `/osint`, `/artex`, `/intelligence`, `/security`, `/chat`, and other existing pages (27 app pages + `/_not-found`). |

---

## 3. Browser QA (real browser at `http://localhost:3000`)

Executed against the live backend and live schema-v23 database.

### Tools page (`/tools`)

- **Header/subtitle:** shows legacy tool definitions note pointing to the capability panel above.
- **Back button:** present ("Go back to previous page").
- **Capability panel:** loaded **27 operational · 46 not installed · 90 total** (matches API).
- **Detail dialog for `DNS lookup`:** displays OPERATIONAL, API adapter, RISK LOW, ENABLED, TESTS PASSED, timeout 30s, TEST STATUS Passed, PERMISSIONS `NETWORK:DNS`, INPUT SCHEMA, OUTPUT SCHEMA, DOCUMENTATION, INSTALL HINT, plus Health check / Execute actions.
- **Execution:** executed `dns-lookup` with `host=example.com` → **COMPLETED in 531 ms**, returned real resolved addresses (`2606:4700:8395:72db:f239:99b:ef6b:ff98`, `104.20.23.154`, `172.66.147.243`). Stored as `capability_executions` id 11 (`completed`).
- **Filter:** health filter = `operational` → 27 tool cards, all OPERATIONAL; 0 not-installed/unsupported cards.
- **Back navigation:** navigated Dashboard → Tools via sidebar, clicked Back → returned to `/` (Dashboard).

### Skills page (`/skills`)

- **Header/subtitle:** notes capability skill registry above; Back button present.
- **Capability panel:** loaded **9 operational · 100 total** (matches API).
- **Agent assignments table:** rendered 12 roles with DB ids (e.g. `osint-analyst#2` tools 15 / skills 16, `network-investigator#3` 12 / 8, `web-security-analyst#4` 8 / 9).
- **Detail dialog for `DNS Intelligence`:** OPERATIONAL, INTERMEDIATE, RISK LOW, V1.0.0, TESTS PASSED, REQUIRED TOOLS `DNS-LOOKUP`, PERMISSIONS `NETWORK`, CATEGORY `osint`, TIMEOUT 30s, INPUT SCHEMA (`target`), OUTPUT SCHEMA, DOCUMENTATION, WORKFLOW STEPS (`{"tool":"dns-lookup","input":"target"}`).
- **Execution:** executed `dns-intelligence` with `target=example.com` → **COMPLETED in 375 ms**, result `{steps:[{tool:"dns-lookup", input:"target", status:"completed", output:{host:"example.com", addresses:[...]}}], result:"completed"}`. Stored as `capability_executions` id 12 (`completed`).
- **Blocked skill `Document Metadata Analysis`:** search shows **0 operational · 1 total**, badge **NEEDS SETUP**, `Missing: exiftool`. Detail dialog lists REQUIRED TOOLS `FILE-INFO`, `EXIFTOOL` with missing notice and "execution is blocked until those tools are installed"; execute dialog repeats the 409 `missing_tools` warning. Executing with `path=workspace/README.md` returned alert **"Skill 'document-metadata-analysis' is missing operational tools: exiftool."** and stored failed execution id 14 with `missing_tools: ["exiftool"]`.
- **Filter:** "Operational only" checked → 9 cards, all OPERATIONAL, 0 NEEDS SETUP.
- **Back navigation:** after navigating Dashboard → Skills, clicked Back → returned to `/`.
- **Console:** zero application console errors during all interactions. One benign Next.js dev HMR websocket message (`Page entered Back-Forward Cache`) appeared immediately after a manual page reload; it did not recur during navigation/interaction.

---

## 4. Live API smoke

| Check | Result |
|---|---|
| `GET /api/health` | `{"status":"ok","version":"0.1.0","environment":"development"}` |
| `GET /api/capabilities/summary` | tools total 90 / operational 27; by_health: operational 27, not_installed 46, unsupported 16, missing_dependency 1; skills total 100 / operational 9; agents mapped_roles 12; executions total 14 |
| `GET /api/capabilities/agents` | 12 roles with exact tool/skill id lists (see `AGENT_CAPABILITY_MATRIX.md`). |
| `GET /api/capabilities/executions` | 14 rows in live DB (QA/smoke history, ids 1–14): tool executions (`dns-lookup` completed ids 1, 5, 6, 8, 11, 13; `http-headers` failed id 3; `file-info` completed id 2; `git` awaiting_approval id 4), skill executions (`dns-intelligence` completed ids 7, 12; pending-skill failed ids 9, 10; blocked `document-metadata-analysis` failed id 14). These are real audit records kept for traceability, not fabricated results. |

---

## 5. Classification of verification state

| Area | Status |
|---|---|
| Backend automated suite | **Fully functional** — 409 passed, 1 skipped. |
| Capability backend tests | **Fully functional** — 31 passed (seed, metadata, migration, detection, SSRF/redirect, approval, workspace, skills gating, agents, summary, audit). |
| Frontend static checks | **Fully functional** — tsc 0, ESLint 0, production build passes (30 static pages). |
| Browser QA — Tools metadata + DNS execution + filter + Back | **Fully functional**. |
| Browser QA — Skills metadata + DNS Intelligence execution + blocked skill error + filter + Back | **Fully functional**. |
| WireGuard tunnel bring-up | **Not tested** — dependency (WireGuard for Windows) not installed on host. |
| ARTEX Go tests | **Not tested** — no Go toolchain on host (pre-existing limitation). |
| Per-tool binary/Docker success tests for 42 `partial` tools | **Not tested individually** — generic runner/approval tests only. |
| Mobile/responsive device QA | **Not tested** — desktop browser QA only; existing responsive Tailwind layout retained. |
| Live Ollama inference during capability execution | **Not tested** — capability tools do not call Ollama; model endpoints separate. |

---

## 6. Cross-references

`TOOL_ECOSYSTEM_CATALOG.md` · `TOOL_EXECUTION_MATRIX.md` · `SKILL_ECOSYSTEM_CATALOG.md` · `SKILL_EXECUTION_MATRIX.md` · `AGENT_CAPABILITY_MATRIX.md` · `CAPABILITY_SECURITY_REPORT.md` · `CAPABILITY_AUDIT.md` · `PLATFORM_USER_GUIDE.md` · `IMPLEMENTATION_REPORT.md`
