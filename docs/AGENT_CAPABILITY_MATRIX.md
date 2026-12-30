# Agent Capability Matrix — 12 Seeded Roles

**Date:** 2026-12-30 · **Schema:** v23 (`capability_tools`, `capability_skills`, `agents`) · **Verified against:** `GET /api/capabilities/agents`, `backend/app/services/capability_service.py::ROLE_MAP`, and live `agents` rows #2–#13 on this host.

The universal capability registry seeds **12 roles** into the existing `agents` table using `ensure_capability_agents()` (idempotent: matches by agent name, updates `allowed_tools`, or inserts a restricted enabled agent row; default model `qwen3.5:4b`). Mappings are **intended access scope only** — they do not make a missing tool present, do not approve binary/Docker runs, do not widen VPN/ARTEX permissions, and do not turn pending guidance into an execution workflow.

Current live snapshot: **90 tools (27 operational)**, **100 skills (10 workflow-wired, 9 executable, 1 wired-blocked, 90 pending)**. The counts below are from the live database; a mapped tool still executes only at its detected health status (`TOOL_EXECUTION_MATRIX.md`).

## Roles and grants

| DB id | Role slug | Agent name | Tool scope (categories + explicit extras) | Tools mapped (operational now) | Skill scope (categories + explicit extras) | Skills mapped (wired / operational now) |
|---:|---|---|---|---:|---|---:|
| 2 | `osint-analyst` | OSINT Analyst | `osint` + `dns-lookup`, `http-headers` | 15 (8) | `osint` | 16 (7 / 6) |
| 3 | `network-investigator` | Network Investigator | `network` | 12 (4) | `network` + `dns-intelligence`, `dns-troubleshooting` | 8 (1 / 1) |
| 4 | `web-security-analyst` | Web Security Analyst | `web` | 8 (3) | `web-security` | 9 (1 / 1) |
| 5 | `code-security-auditor` | Code Security Auditor | `code`, `cloud` | 15 (2) | `code-security` | 10 (0 / 0) |
| 6 | `threat-intelligence-analyst` | Threat Intelligence Analyst | `threat`, `osint` | 21 (6) | `threat-forensics` + `ioc-correlation`, `threat-intelligence-enrichment` | 12 (0 / 0) |
| 7 | `forensics-analyst` | Forensics Analyst | `forensics` + `file-info` | 10 (1) | `threat-forensics` + `file-metadata-analysis`, `timeline-reconstruction`, `log-correlation` | 10 (0 / 0) |
| 8 | `developer` | Developer | `dev` + `file-info` | 11 (7) | `development`, `foundation` | 31 (2 / 2) |
| 9 | `devops-engineer` | DevOps Engineer | `cloud`, `dev` | 16 (7) | `development` + `infrastructure-configuration-audit`, `container-security-review` | 17 (0 / 0) |
| 10 | `qa-engineer` | QA Engineer | `testing` + `pytest` | 7 (1) | `development` + `test-execution`, `regression-testing`, `automated-test-generation` | 15 (0 / 0) |
| 11 | `ai-engineer` | AI Engineer | `ai` + `ollama` | 6 (3) | `advanced-ai` + `model-selection`, `python-scripting` | 18 (0 / 0) |
| 12 | `general-assistant` | General Assistant | `utility` + `dns-lookup`, `http-headers`, `rdap-lookup`, `ct-lookup`, `vpn-status` | 6 (6) | `foundation` | 16 (2 / 2) |
| 13 | `security-orchestrator` | Security Orchestrator | explicit: `dns-lookup`, `http-headers`, `rdap-lookup`, `ct-lookup`, `file-info`, `vpn-status` | 6 (6) | `advanced-ai` + `evidence-based-reasoning`, `result-verification`, `vulnerability-triage` | 17 (0 / 0) |

Column notes:
- **Tools mapped** = all catalogue ids in the listed tool categories plus explicit extra tool ids. **Operational now** is the subset whose live `health_status = operational` on this host.
- **Skills mapped** = all catalogue ids in the listed skill categories plus explicit extra skill ids. **Wired / operational now** counts skills with a non-empty workflow; operational requires all declared `required_tools` plus workflow step tools to be operational. Only 9 skills are executable today because `document-metadata-analysis` is blocked on missing `exiftool`.
- Role name/slug pairs are the actual `ROLE_MAP` keys and `agents.name` values in the live database; no hypothetical roles are listed.

## Operational capability examples per role (honest view)

| Role slug | Operational tools actually mapped now | Wired skills actually mapped now |
|---|---|---|
| `osint-analyst` | `ct-lookup`, `crtsh`, `dns-lookup`, `http-headers`, `httpx-pd`, `rdap-lookup`, `subfinder`, `whois-rdap` | `certificate-intelligence`, `dns-intelligence`, `domain-intelligence`, `ip-intelligence`, `subdomain-discovery`, `technology-fingerprinting`; `document-metadata-analysis` is wired but blocked (`exiftool` missing) |
| `network-investigator` | `dns-lookup`, `nslookup`, `ping`, `tracert` | `dns-intelligence` |
| `web-security-analyst` | `curl`, `http-headers`, `nuclei` | `security-header-analysis` |
| `code-security-auditor` | `kubectl`, `npm-audit` | none (all code-security skills pending) |
| `threat-intelligence-analyst` | `ct-lookup`, `crtsh`, `httpx-pd`, `rdap-lookup`, `subfinder`, `whois-rdap` | none (all threat-forensics skills pending) |
| `forensics-analyst` | `file-info` | none (all threat-forensics skills pending) |
| `developer` | `docker`, `docker-compose`, `file-info`, `git`, `node`, `npm`, `python` | `file-analysis`, `log-analysis` |
| `devops-engineer` | `docker`, `docker-compose`, `git`, `kubectl`, `node`, `npm`, `python` | none (development skills pending) |
| `qa-engineer` | `pytest` | none (all development skills pending) |
| `ai-engineer` | `embedding`, `mcp-manager`, `ollama` | none (advanced-ai skills pending) |
| `general-assistant` | `ct-lookup`, `dns-lookup`, `file-info`, `http-headers`, `rdap-lookup`, `vpn-status` | `file-analysis`, `log-analysis` |
| `security-orchestrator` | `ct-lookup`, `dns-lookup`, `file-info`, `http-headers`, `rdap-lookup`, `vpn-status` | none (advanced-ai skills pending) |

## ARTEX role mapping (existing integration, unchanged)

`backend/app/integrations/artex/permissions.py::map_role` maps incoming ARTEX roles into elevyn/ARTEX roles: planner→planner, worker→worker, researcher→researcher, explorer→security_researcher, verifier→reviewer, retester→reviewer, unknown→worker. This is a one-way mapping inside the existing ARTEX integration; it is **not** a reverse per-agent ARTEX identity claim for the 12 capability roles. Active ARTEX dispatch additionally obeys `permissions.can_dispatch` (authorized investigation + per-job human grant); the capability agent mapping neither replaces nor bypasses that gate.

## Model, permissions and gates

- **Model:** `CAPABILITY_AGENT_MODEL = "qwen3.5:4b"` (`DEFAULT_MODEL` in `backend/app/core/config.py`). Agents may use configured local Ollama or hosted providers via the existing provider layer; model availability does not change capability/tool availability.
- **Guard engine:** `guard_policies` / `guard_tasks` / `guard_decisions` continue to budget turns/tokens/runtime and allow/deny agent tasks; agents cannot self-approve beyond policy scope.
- **Terminal approval:** binary and `docker_artex` tool executions always go through `terminal_approvals` regardless of agent role; `allowed_tools` is not an approval substitute.
- **Skill execution gates:** skills require a non-empty workflow and every declared required tool plus workflow step tool to be operational; skill runs with approval-gated workflow steps are refused with 409 `approval_required` (no implicit approval creation). Pending skills return 409 `skill_not_wired` and record the failed attempt.
- **VPN:** `vpn-status` is a read-only internal reader mapped only to `general-assistant` and `security-orchestrator` (and is not mapped to other roles). No role is granted tunnel-control or VPN auto-routing; WireGuard itself is not installed on this host (`VPN_INTEGRATION_REPORT.md`).
- **Scope of mapping:** `ensure_capability_agents()` stores mapped tool ids in `agents.allowed_tools`; `/api/capabilities/agents` reports both tool and skill ids. Capability execute endpoints themselves do not authenticate an agent identity — orchestration/Guard layers enforce agent scope. Mapping is a declared grant, not runtime authorization to bypass human approval or investigation scope.

## What mapping does not mean

- **Mapped ≠ operational:** e.g. `network-investigator` maps 12 tools but only 4 are operational; `code-security-auditor` maps 15 tools but only 2 are operational (`kubectl`, `npm-audit`); `qa-engineer` maps 7 tools but only `pytest` is installed.
- **Operational ≠ approval-free:** mapped `curl`, `git`, `docker`, `subfinder`, `httpx-pd`, `nuclei`, `pytest`, etc. still require human terminal approval per execution.
- **Pending skills (90) stay pending for every agent:** agents must report the blocker rather than improvise pipeline results. Manual agent use of pending instructions is not registry execution and must not be recorded as `capability_executions` success.
- **Wired-blocked:** `document-metadata-analysis` (mapped to `osint-analyst`) is not executable here because `exiftool` is `not_installed`; its `file-info` step does not silently replace ExifTool.
- **ARTEX execution stays inside ARTEX:** elevyn agents dispatch under `can_dispatch` and record outcomes; they do not reimplement ARTEX's runner/planner. See `docs/ARTEX_IMPLEMENTATION_REPORT.md`.
- **No auto-install, no VPN routing, no scope widening:** mapping never installs binaries, changes firewall/network egress, or grants authorization for active security testing. Active testing requires explicit authorization and backend scope/guard checks.

## Cross-references

`TOOL_ECOSYSTEM_CATALOG.md` · `SKILL_ECOSYSTEM_CATALOG.md` · `TOOL_EXECUTION_MATRIX.md` · `SKILL_EXECUTION_MATRIX.md` · `CAPABILITY_SECURITY_REPORT.md` · `VPN_INTEGRATION_REPORT.md` · `docs/MASTER_AGENT_REGISTRY.md` · `backend/app/integrations/artex/permissions.py`
