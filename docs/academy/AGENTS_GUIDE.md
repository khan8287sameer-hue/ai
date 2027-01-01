# Agents Academy Guide

**Verified:** 2026-12-31
**Source:** `GET /api/capabilities/agents` (QA snapshot after capability refresh), `ROLE_MAP` in `backend/app/services/capability_service.py`, `POST/GET /api/agents/*` and agent persistence in SQLite.

## 1. Model

elevyn.log defines **12 specialist agent role mappings**. `ensure_capability_agents()` seeds/updates one database row per role in the existing `agents` table:

- Default model: `qwen3.5:4b`
- Permission profile: `restricted`
- `is_enabled = 1`, `is_active = 0` at seed time
- Each role has a purpose, operating instructions, granted **tools** (derived from tool categories + extra tools), and granted **skills** (derived from skill categories + extra skills)
- Grants are capability declarations, not execution guarantees. A granted tool still needs `health_status = operational`; approval-gated tools still need human approval; pending skills still return `409 skill_not_wired`.

The Agents Academy live panel (`LiveAgentsPanel`) cross-references grants with live tool health and skill states so unavailable tools and pending skills are visibly non-executable.

## 2. All 12 roles

| Role | Name | Tools | Skills | Responsibility | Operating instructions |
|---|---|---|---|---|---|
| `osint-analyst` | OSINT Analyst | 15 | 16 | Passive OSINT collection and enrichment from public sources | Collect public-source evidence only; cite sources/timestamps; report unknowns honestly |
| `network-investigator` | Network Investigator | 12 | 8 | Network inventory, DNS and traffic investigation | Work from DNS/routing evidence outward; never scan beyond authorised scope |
| `web-security-analyst` | Web Security Analyst | 8 | 9 | Web configuration and header/TLS security review | Assess public responses/configurations; active testing needs authorisation and approval |
| `code-security-auditor` | Code Security Auditor | 15 | 10 | Static analysis, secrets and dependency auditing | Report only tool-produced findings with file/line evidence; never print secret values |
| `threat-intelligence-analyst` | Threat Intelligence Analyst | 21 | 12 | IOC enrichment and threat-intelligence correlation | Record provider, verdict and confidence per IOC; separate observation from inference |
| `forensics-analyst` | Forensics Analyst | 10 | 10 | File, log and timeline forensic triage | Work on copies, hash originals, never execute unknown samples on the host |
| `developer` | Developer | 11 | 31 | Day-to-day coding, debugging and testing in the workspace | Read the codebase before editing, make the smallest change, run the real tests |
| `devops-engineer` | DevOps Engineer | 16 | 17 | Cloud, container and infrastructure configuration work | Review IaC/container configs read-only first; infrastructure changes need approval |
| `qa-engineer` | QA Engineer | 7 | 15 | Test execution, regression checks and defect reporting | Report real test output verbatim; never report an unrun suite as passing |
| `ai-engineer` | AI Engineer | 6 | 18 | Model/provider configuration and RAG/embedding operations | Use configured AI providers and internal embedding pipeline; state model trade-offs |
| `general-assistant` | General Assistant | 6 | 16 | Foundation tasks: files, git, logs and documents | Stay inside approved workspace roots; cite evidence; ask before destructive actions |
| `security-orchestrator` | Security Orchestrator | 6 | 17 | Cross-domain security investigation planning and verification | Decompose into verifiable steps, prefer operational built-in tools, verify independently |

## 3. Tool grants

| Role | Granted tool IDs |
|---|---|
| `osint-analyst` | `amass`, `crtsh`, `ct-lookup`, `dns-lookup`, `dnsx`, `http-headers`, `httpx-pd`, `photon`, `rdap-lookup`, `reconng`, `sherlock`, `spiderfoot`, `subfinder`, `theharvester`, `whois-rdap` |
| `network-investigator` | `dig`, `dns-lookup`, `iperf3`, `netcat`, `nmap`, `nslookup`, `ping`, `suricata`, `tcpdump`, `tracert`, `wireshark`, `zeek` |
| `web-security-analyst` | `burp`, `curl`, `http-headers`, `nikto`, `nuclei`, `testssl`, `whatweb`, `zap` |
| `code-security-auditor` | `aws-cli`, `azure-cli`, `bandit`, `checkov`, `eslint`, `gcloud`, `gitleaks`, `kubectl`, `npm-audit`, `pip-audit`, `ruff`, `semgrep`, `sonarqube`, `terraform`, `trivy` |
| `threat-intelligence-analyst` | `abuseipdb`, `amass`, `crtsh`, `ct-lookup`, `dnsx`, `httpx-pd`, `misp`, `opencti`, `otx`, `photon`, `rdap-lookup`, `reconng`, `sherlock`, `sigma`, `spiderfoot`, `subfinder`, `theharvester`, `urlscan`, `virustotal`, `whois-rdap`, `yara` |
| `forensics-analyst` | `autopsy`, `binwalk`, `capa`, `exiftool`, `file`, `file-info`, `floss`, `ghidra`, `strings`, `volatility` |
| `developer` | `docker`, `docker-compose`, `file-info`, `gh`, `git`, `node`, `npm`, `postgresql`, `python`, `redis`, `sqlite` |
| `devops-engineer` | `aws-cli`, `azure-cli`, `checkov`, `docker`, `docker-compose`, `gcloud`, `gh`, `git`, `kubectl`, `node`, `npm`, `postgresql`, `python`, `redis`, `sqlite`, `terraform` |
| `qa-engineer` | `coverage`, `jest`, `locust`, `newman`, `playwright`, `pytest`, `vitest` |
| `ai-engineer` | `embedding`, `gemini`, `mcp-manager`, `ollama`, `openai-compatible`, `openrouter` |
| `general-assistant` | `ct-lookup`, `dns-lookup`, `file-info`, `http-headers`, `rdap-lookup`, `vpn-status` |
| `security-orchestrator` | `ct-lookup`, `dns-lookup`, `file-info`, `http-headers`, `rdap-lookup`, `vpn-status` |

Remember: several granted tools are `not_installed` on the verified host (for example `amass`, `nmap`, `burp`, `nuclei`, `ghidra`, `exiftool`) or `unsupported`. A grant never upgrades health. `dnsx` is `missing_dependency` in the verified snapshot; with ARTEX stopped it joins `subfinder`/`httpx-pd`/`nuclei` as missing dependencies.

## 4. Skill grants

| Role | Granted skill IDs |
|---|---|
| `osint-analyst` | `asn-intelligence`, `certificate-intelligence`, `dns-intelligence`, `document-metadata-analysis`, `domain-intelligence`, `entity-relationship-mapping`, `evidence-verification`, `historical-website-analysis`, `intelligence-report-generation`, `ioc-correlation`, `ip-intelligence`, `passive-reconnaissance`, `repository-intelligence`, `subdomain-discovery`, `technology-fingerprinting`, `threat-intelligence-enrichment` |
| `network-investigator` | `dns-intelligence`, `dns-troubleshooting`, `firewall-configuration-review`, `network-inventory`, `network-log-analysis`, `network-traffic-analysis`, `packet-analysis`, `tls-diagnostics` |
| `web-security-analyst` | `api-security-review`, `authorized-web-assessment`, `cookie-security-review`, `cors-configuration-review`, `dependency-risk-assessment`, `owasp-configuration-review`, `security-header-analysis`, `tls-configuration-analysis`, `web-technology-assessment` |
| `code-security-auditor` | `authentication-review`, `authorization-review`, `container-security-review`, `dependency-vulnerability-audit`, `infrastructure-configuration-audit`, `javascript-security-audit`, `python-security-audit`, `secret-exposure-detection`, `secure-code-review`, `static-code-analysis` |
| `threat-intelligence-analyst` | `digital-evidence-organization`, `file-metadata-analysis`, `incident-report-generation`, `ioc-correlation`, `ioc-enrichment`, `log-correlation`, `malware-static-triage`, `sigma-rule-analysis`, `suspicious-file-triage`, `threat-intelligence-enrichment`, `timeline-reconstruction`, `yara-rule-analysis` |
| `forensics-analyst` | `digital-evidence-organization`, `file-metadata-analysis`, `incident-report-generation`, `ioc-enrichment`, `log-correlation`, `malware-static-triage`, `sigma-rule-analysis`, `suspicious-file-triage`, `timeline-reconstruction`, `yara-rule-analysis` |
| `developer` | `api-documentation-generation`, `api-integration`, `architecture-analysis`, `automated-test-generation`, `backend-debugging`, `bug-diagnosis`, `code-generation`, `code-refactoring`, `code-review`, `codebase-understanding`, `csv-processing`, `database-optimization-review`, `database-querying`, `documentation-research`, `error-diagnosis`, `file-analysis`, `folder-analysis`, `frontend-debugging`, `git-diff-review`, `git-operations`, `http-requests`, `json-processing`, `log-analysis`, `performance-profiling`, `powershell-scripting`, `process-monitoring`, `python-scripting`, `regression-testing`, `terminal-operations`, `test-execution`, `xml-processing` |
| `devops-engineer` | `api-documentation-generation`, `architecture-analysis`, `automated-test-generation`, `backend-debugging`, `bug-diagnosis`, `code-generation`, `code-refactoring`, `code-review`, `codebase-understanding`, `container-security-review`, `database-optimization-review`, `frontend-debugging`, `git-diff-review`, `infrastructure-configuration-audit`, `performance-profiling`, `regression-testing`, `test-execution` |
| `qa-engineer` | `api-documentation-generation`, `architecture-analysis`, `automated-test-generation`, `backend-debugging`, `bug-diagnosis`, `code-generation`, `code-refactoring`, `code-review`, `codebase-understanding`, `database-optimization-review`, `frontend-debugging`, `git-diff-review`, `performance-profiling`, `regression-testing`, `test-execution` |
| `ai-engineer` | `autonomous-investigation-planning`, `controlled-code-improvement`, `cross-source-correlation`, `evidence-based-reasoning`, `false-positive-analysis`, `intelligence-gap-analysis`, `model-selection`, `multi-agent-task-planning`, `multi-step-workflow-execution`, `python-scripting`, `result-verification`, `root-cause-analysis`, `security-remediation-planning`, `task-decomposition`, `technical-report-generation`, `tool-selection`, `vulnerability-triage`, `workflow-generation` |
| `general-assistant` | `api-integration`, `csv-processing`, `database-querying`, `documentation-research`, `error-diagnosis`, `file-analysis`, `folder-analysis`, `git-operations`, `http-requests`, `json-processing`, `log-analysis`, `powershell-scripting`, `process-monitoring`, `python-scripting`, `terminal-operations`, `xml-processing` |
| `security-orchestrator` | `autonomous-investigation-planning`, `controlled-code-improvement`, `cross-source-correlation`, `evidence-based-reasoning`, `false-positive-analysis`, `intelligence-gap-analysis`, `model-selection`, `multi-agent-task-planning`, `multi-step-workflow-execution`, `result-verification`, `root-cause-analysis`, `security-remediation-planning`, `task-decomposition`, `technical-report-generation`, `tool-selection`, `vulnerability-triage`, `workflow-generation` |

Verified skill state: 9 operational, 10 wired (1 blocked: `document-metadata-analysis` missing `exiftool`), 90 pending (`409 skill_not_wired`). Many granted skill IDs are pending, so they describe intended responsibility, not runnable automation.

## 5. Permissions and approvals

- Agent rows use `permission_profile = "restricted"`.
- Tool-level permissions and approvals still apply at execution time (`requires_approval`, risk, tool permissions). Editing an agent does not weaken backend approval gates.
- Agents are editable/deletable through the Agents workspace APIs; deletion/editing behaviours were QA-verified in the platform fixes.
- Agents cannot use a pending skill or non-operational tool simply because it appears in a grant list.

## 6. Orchestration and workflows

- Single-agent work: choose the closest role, inspect operational tools/skills, decompose the request, use approval-gated actions only with explicit approval, and verify results against real tool output.
- Multi-agent work: the `security-orchestrator` and `ai-engineer` planning skills describe decomposition/verification patterns, while execution still depends on wired operational workflows.
- Recommended pattern: (1) define scope and constraints, (2) split into verifiable subtasks, (3) assign a specialist per subtask, (4) check tool/skill health before execution, (5) require approvals for risky steps, (6) independently verify outputs and report partial/gaps honestly.
- No claim of autonomous multi-agent execution should be made unless the underlying jobs/tasks and workflows are actually wired and operational in the running environment.
