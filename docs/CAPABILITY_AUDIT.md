# Capability Audit — Tools & Skills Ecosystem

**Date:** 2026-12-30
**Scope:** elevyn.log (`C:\Users\Lenovo\elevyn.log`) — native systems, ARTEX, MCP, terminal gateway, VPN, providers, schema, tests.
**Nature:** Phase 0 audit of pre-existing systems, updated after implementation for accuracy. The Phase 0 audit itself was documentation-only; the subsequent implementation is recorded in `IMPLEMENTATION_REPORT.md` and `CAPABILITY_TEST_REPORT.md`.

## Method and evidence

- Host detection run 2026-12-30 via `shutil.which`, version probes, and Docker entrypoint probes (results reproduced in `TOOL_EXECUTION_MATRIX.md`).
- Schema inspected in `backend/app/db/schema.py` (`SCHEMA_VERSION = 23` after the metadata migration; Phase 0 inspected the initial v22 registry schema).
- Live registry verified via `GET /api/capabilities/summary`: **90 tools** (27 operational, 46 not_installed, 16 unsupported, 1 missing_dependency), **100 skills** (9 operational, 10 workflow-wired, 1 wired-blocked, 90 pending), **12 mapped agent roles**.
- ARTEX vendored tree inspected under `third_party/artex/skills`.
- No tool was installed and no binary was auto-downloaded by this expansion; detection only probes what is present.

## Native elevyn systems found (pre-expansion)

| System | Where | State on 2026-12-30 |
|---|---|---|
| Native tools registry | `tools` table, `backend/app/db/schema.py` | Operational (existing UI/API; legacy definitions) |
| Native skills registry | `skills` table | Operational (existing UI/API) |
| Cyber tools registry | `cyber_tools` table + `backend/app/services/cyber_tool_detector.py` | Structural; per-tool host state is mostly missing installs (see matrix) |
| Cyber skills registry | `cyber_skills` / `cyber_skill_executions` tables | Structural; see `docs/OSINT_SKILL_CATALOG.md` (no OSINT skill was marked operational there) |
| Agents / orchestration | `agents`, `agent_jobs`, `agent_job_tasks`, `guard_*` tables | Operational; Guard budgets decisions in `guard_policies`/`guard_tasks`/`guard_decisions` |
| Terminal gateway | `terminal_sessions`, `terminal_approvals`, `terminal_audit_events`; `backend/app/services/terminal_approvals.py`, `terminal_policy.py` | Operational — the approval gate for binary/Docker execution |
| MCP | `mcp_tool_calls` table and MCP manager | Operational for configured servers; no new MCP server is claimed by this expansion |
| AI providers | `ai_providers` table, vault-backed keys | Operational; default model `qwen3.5:4b` (`backend/app/core/config.py: DEFAULT_MODEL`) |
| OSINT Centre | schema v20 tables (`osint_*`) | Operational data layer; collectors depend on tools below |
| VPN | schema v21 (`vpn_peers`), `/api/vpn/*`, `/vpn` page | Control plane operational; tunnel disabled on this host (WireGuard not installed) — see `VPN_INTEGRATION_REPORT.md` |
| Projects / Git / RAG / Memory | `local_projects`, `git_repositories`, `knowledge_*`, `memory_entries` | Operational; inputs to file/log analysis skills |

## ARTEX (vendored, separate stack)

- Source: `third_party/artex/`; Docker image `artex:local`.
- Stack state at audit time: postgres + runner + server containers healthy on `127.0.0.1:8787`; `GET /api/health` → `{"ok":true}`.
- elevyn serving: same-origin reverse proxy at `/artex` (elevyn backend `/artex-app` + `/artex-api`); see `docs/ARTEX_DEPLOYMENT_GUIDE.md`.
- Image contents verified at audit time: nuclei, ProjectDiscovery httpx, subfinder, katana, ffuf, dalfox, sqlmap. Host binaries for these are **not** installed; they run only via the ARTEX runner/container.
- Catalog coverage: only subfinder/httpx-pd/nuclei are seeded as `docker_artex` tools; katana/ffuf/dalfox/sqlmap are in the image but **not catalogued**. Conversely `dnsx` is catalogued as `docker_artex` but its entrypoint probe failed in the verified image → `missing_dependency`.
- ARTEX skills: 23 directories vendored under `third_party/artex/skills` (ad-network-audit … third-party-code-review). None is imported into elevyn's registry as operational.
- Role mapping (verified): `backend/app/integrations/artex/permissions.py` `map_role` — planner→planner, worker→worker, researcher→researcher, explorer→security_researcher, verifier→reviewer, retester→reviewer, unknown→worker.

## Universal Capability Registry (schema v23)

New tables in `backend/app/db/schema.py`: `capability_tools`, `capability_skills`, `capability_executions`. Status vocabulary in `capability_tools.health_status`: `operational`, `installed_misconfigured`, `not_installed`, `unsupported`, `missing_dependency`, `disabled`, `failed_health_check`, `unknown`. Schema v23 adds metadata columns: tools get `permissions`, `input_schema`, `output_schema`, `docs`, `test_status`; skills get `input_schema`, `output_schema`, `timeout_seconds`, `docs`, `test_status` (with idempotent additive migration for existing databases).

Seed data (`backend/app/services/capability_catalog.py`): **90 tools**, **100 skills**, **12 agent roles** (seeded into existing `agents` table rows #2–#13). Detection is `shutil.which` + fixed version probes + Docker entrypoint probes at runtime; nothing is auto-installed. The landed 90-tool catalog is authoritative (the expansion brief's "~48 tools" was superseded).

### No-duplicates rule (explicit)

- The new registry **links** existing systems; it does not replace them.
- It does **not** replace `tools`, `skills`, `cyber_tools`, or `cyber_skills` — those tables, pages, and services remain the native registries.
- No duplicate ARTEX stack, VPN engine, terminal gateway, or provider store was created. `vpn-status` reads the existing VPN service; `docker_artex` tools run through the existing ARTEX container/runner.
- `whois-rdap` and `crtsh` are retained only as documented alias rows dispatching to the existing `rdap-lookup` / `ct-lookup` adapters; they are not duplicate tables or services.
- Consequence: a capability can be visible in the universal registry while its execution still depends on the native system it links to.

## Classification (final live state)

| Capability area | Classification | Evidence / note |
|---|---|---|
| Host binaries operational (14): `curl`, `docker`, `docker-compose`, `git`, `kubectl`, `node`, `npm`, `npm-audit`, `nslookup`, `ollama`, `ping`, `pytest`, `python`, `tracert` | Fully functional (host) | `shutil.which` found; execution still approval-gated where binary |
| API adapters operational (6): `dns-lookup`, `http-headers`, `rdap-lookup`, `ct-lookup`, `whois-rdap`, `crtsh` | Fully functional (adapters) | socket / public endpoints / Python httpx with resolve-and-validate SSRF guard including redirect re-validation; aliases marked `partial` test status |
| Internal readers operational (4): `file-info`, `vpn-status`, `mcp-manager`, `embedding` | Fully functional (readers) | `file-info` workspace-confined; `vpn-status` reports WireGuard disabled honestly; others read status counts only |
| ARTEX container tools catalogued (3): `subfinder`, `httpx-pd`, `nuclei` | Fully functional (via ARTEX container) | `artex:local` image entrypoints respond; **not** host-installed; execution approval-gated. katana/ffuf/dalfox/sqlmap in image are uncatalogued |
| `dnsx` | Missing dependency | Catalogued as `docker_artex`; entrypoint probe in verified `artex:local` failed → `missing_dependency` |
| 46 host tools catalogued but not installed | Not installed | Includes `nmap`, `wireshark`, `dig`, `semgrep`, `bandit`, `gitleaks`, `trivy`, `ruff`, `eslint`, `sqlite`, `postgresql`, `redis`, `exiftool`, `strings`, `file`, `yara`, `checkov`, `terraform`, `gh`, `playwright`, `coverage`, plus `adapter = none` rows with a configured binary that is absent (`zap`, `nikto`, `whatweb`, `testssl`, `nmap`, `wireshark`, `tcpdump`, `zeek`, `suricata`, `iperf3`, `amass`, `photon`, `reconng`, `sherlock`, `spiderfoot`, `theharvester`, `aws-cli`, `azure-cli`, `gcloud`, `postgresql`, `binwalk`, `volatility`, `capa`, `floss`, `locust`, `newman`) (`TOOL_EXECUTION_MATRIX.md`) |
| 16 discovery-only tools with adapter `none` and no binary configured | Not supported | `burp`, `virustotal`, `abuseipdb`, `otx`, `urlscan`, `misp`, `opencti`, `sigma`, `autopsy`, `ghidra`, `sonarqube`, `jest`, `vitest`, `openai-compatible`, `gemini`, `openrouter`; listed in matrix (note some external services are unsupported only because no adapter/provider is wired here, not because they are inherently impossible) |
| 10 workflow-wired skills — **9 executable now**, 1 wired-blocked (`document-metadata-analysis` needs `exiftool`) | Fully functional (9) / Missing dependency (1) | `dns-intelligence` tested end-to-end (`passed`); the other 9 wired skills are `partial` automated coverage; `document-metadata-analysis` fails closed with 409 `missing_tools` |
| 90 pending skills (empty workflow) | Imported but not connected | Registered instructions/guidance, no registry pipeline; execute returns 409 `skill_not_wired` and records failed attempt |
| ARTEX 23 vendored skills | Imported but not connected | Vendored under `third_party/artex/skills`; not elevyn-operational |
| WireGuard tunnel | Missing dependency | Control plane works; `vpn-status` reader operational; WireGuard for Windows not installed on host so toggle disabled |
| Duplicates created by expansion | **None across native tables/services** | Alias rows documented; no `tools`/`skills`/`cyber_tools`/`cyber_skills` replacement; no duplicate VPN/ARTEX/terminal/provider store |
| Broken claims found | Name collision fixed by distinct ids | `httpx` (Python) vs `httpx-pd` (ProjectDiscovery via Docker); docs/registry use distinct ids and never probe host `httpx` for PD |

## Implementation delta after audit

- Schema v23 metadata columns and migration (`SCHEMA_COLUMN_MIGRATIONS`).
- Metadata enrichment in `capability_catalog.py` (`permissions`, `input_schema`, `output_schema`, `docs`, `test_status`, skill `timeout_seconds`).
- Service upsert preserving runtime detection/user controls; version extraction strips ANSI codes and skips ASCII-art banners; `http-headers` redirect SSRF re-validation; skill `required_tools` precondition enforcement; schema v23 tests.
- Frontend `/tools` and `/skills` panels now show live detection, metadata, execution results, agent mapping, and a Back button on both pages; page subtitles distinguish legacy registries from live capability execution.
- See `IMPLEMENTATION_REPORT.md` and `CAPABILITY_TEST_REPORT.md`.

## Tests baseline

Post-expansion backend suite result is recorded in `CAPABILITY_TEST_REPORT.md` (targeted capability tests cover seeding, metadata, filters, detection, API adapters, SSRF/redirect blocking, approvals, argument safety, workspace confinement, skills, agents, summary, audit, and migration). See `docs/MASTER_TEST_REPORT.md` for earlier suites.

## Cross-references

`TOOL_ECOSYSTEM_CATALOG.md` · `TOOL_EXECUTION_MATRIX.md` · `SKILL_ECOSYSTEM_CATALOG.md` · `SKILL_EXECUTION_MATRIX.md` · `AGENT_CAPABILITY_MATRIX.md` · `VPN_INTEGRATION_REPORT.md` · `CAPABILITY_SECURITY_REPORT.md` · `CAPABILITY_TEST_REPORT.md` · `PLATFORM_USER_GUIDE.md` · `IMPLEMENTATION_REPORT.md` · `docs/OSINT_TOOL_CATALOG.md` · `docs/ARTEX_TOOL_EXECUTION_MATRIX.md`
