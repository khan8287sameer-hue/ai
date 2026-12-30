# Skill Ecosystem Catalog — Universal Capability Registry

**Date:** 2026-12-30 · **Schema:** v23 (`capability_skills`, `backend/app/db/schema.py`)
**Source of truth:** `SKILLS` in `backend/app/services/capability_catalog.py`. **Count:** 100 skills across 8 categories.
**Current execution counts:** **10 workflow-wired** — **9 executable now**, **1 wired but blocked by a missing required tool** (`document-metadata-analysis` needs `exiftool`); **90 pending** (empty workflow, guidance only).
**Test status:** passed 1, partial 9, not tested 90, not applicable 0.

**Metadata on every row:** `permissions`, `risk`, `input_schema`, `output_schema`, `timeout_seconds`, `docs`, `test_status`, `required_tools`, `workflow`, `instructions`; served by `GET /api/capabilities/skills/{id}` and shown in the `/skills` detail dialog.

**Status definitions:**
- `executable` — non-empty workflow and every declared required tool plus workflow step tool is `operational`; execution returns real step output.
- `wired (blocked)` — non-empty workflow, but at least one required tool is not operational; execution is refused with HTTP 409 `missing_tools`.
- `pending` — empty workflow; execution is refused with HTTP 409 `skill_not_wired`. The instructions guide an agent manually but no registry pipeline exists.

**Input/output schemas:** wired skills accept an object with their workflow input field (`target` or `path`) and return `{steps, inputs, result}`; pending skills declare an empty input object and no executable output. Full JSON Schemas and docs are stored per row and shown in the UI/API.

## Foundation (16 skills — 2 wired, 2 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `api-integration` | API Integration | intermediate | medium | 60s | network | curl | — | pending | not_tested |
| `csv-processing` | CSV Processing | beginner | low | 60s | read | python | — | pending | not_tested |
| `database-querying` | Database Querying | beginner | medium | 60s | read | sqlite, postgresql | — | pending | not_tested |
| `documentation-research` | Documentation Research | beginner | low | 60s | network | — | — | pending | not_tested |
| `error-diagnosis` | Error Diagnosis | intermediate | low | 60s | read, terminal | — | — | pending | not_tested |
| `file-analysis` | File Analysis | beginner | low | 30s | read | file-info | file-info(path) | executable | partial |
| `folder-analysis` | Folder Analysis | beginner | low | 60s | read | file-info | — | pending | not_tested |
| `git-operations` | Git Operations | beginner | medium | 60s | read, terminal | git | — | pending | not_tested |
| `http-requests` | HTTP Requests | beginner | low | 60s | network | curl, http-headers | — | pending | not_tested |
| `json-processing` | JSON Processing | beginner | low | 60s | read | python | — | pending | not_tested |
| `log-analysis` | Log Analysis | beginner | low | 30s | read | file-info | file-info(path) | executable | partial |
| `powershell-scripting` | PowerShell Scripting | beginner | medium | 60s | read, terminal | — | — | pending | not_tested |
| `process-monitoring` | Process Monitoring | intermediate | low | 60s | read | — | — | pending | not_tested |
| `python-scripting` | Python Scripting | beginner | medium | 60s | read, terminal | python | — | pending | not_tested |
| `terminal-operations` | Terminal Operations | beginner | medium | 60s | terminal | git | — | pending | not_tested |
| `xml-processing` | XML Processing | beginner | low | 60s | read | python | — | pending | not_tested |

## OSINT (16 skills — 7 wired, 6 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `asn-intelligence` | ASN Intelligence | advanced | low | 60s | network | rdap-lookup | — | pending | not_tested |
| `certificate-intelligence` | Certificate Intelligence | intermediate | low | 30s | network | ct-lookup | ct-lookup(target) | executable | partial |
| `dns-intelligence` | DNS Intelligence | intermediate | low | 30s | network | dns-lookup | dns-lookup(target) | executable | passed |
| `document-metadata-analysis` | Document Metadata Analysis | intermediate | low | 30s | read | file-info, exiftool | file-info(path) | wired (blocked) | partial |
| `domain-intelligence` | Domain Intelligence | intermediate | low | 30s | network | rdap-lookup | rdap-lookup(target) | executable | partial |
| `entity-relationship-mapping` | Entity Relationship Mapping | advanced | low | 60s | read, network | — | — | pending | not_tested |
| `evidence-verification` | Evidence Verification | intermediate | low | 60s | read, network | — | — | pending | not_tested |
| `historical-website-analysis` | Historical Website Analysis | advanced | low | 60s | network | curl | — | pending | not_tested |
| `intelligence-report-generation` | Intelligence Report Generation | intermediate | low | 60s | read | — | — | pending | not_tested |
| `ioc-correlation` | IOC Correlation | advanced | low | 60s | network, read | — | — | pending | not_tested |
| `ip-intelligence` | IP Intelligence | intermediate | low | 30s | network | rdap-lookup, dns-lookup | rdap-lookup(target) | executable | partial |
| `passive-reconnaissance` | Passive Reconnaissance | intermediate | medium | 60s | network | dnsx, subfinder, ct-lookup | — | pending | not_tested |
| `repository-intelligence` | Repository Intelligence | intermediate | low | 60s | network | gh, git | — | pending | not_tested |
| `subdomain-discovery` | Subdomain Discovery | intermediate | medium | 30s | network | ct-lookup, subfinder | ct-lookup(target) | executable | partial |
| `technology-fingerprinting` | Technology Fingerprinting | intermediate | low | 30s | network | http-headers | http-headers(target) | executable | partial |
| `threat-intelligence-enrichment` | Threat Intelligence Enrichment | advanced | medium | 60s | network | virustotal, abuseipdb, otx | — | pending | not_tested |

## Network (7 skills — 0 wired, 0 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `dns-troubleshooting` | DNS Troubleshooting | intermediate | low | 60s | network | nslookup, dig, dns-lookup | — | pending | not_tested |
| `firewall-configuration-review` | Firewall Configuration Review | advanced | high | 60s | read, terminal | suricata | — | pending | not_tested |
| `network-inventory` | Network Inventory | intermediate | high | 60s | network, terminal | nmap, ping, nslookup | — | pending | not_tested |
| `network-log-analysis` | Network Log Analysis | advanced | low | 60s | read | — | — | pending | not_tested |
| `network-traffic-analysis` | Network Traffic Analysis | advanced | high | 60s | read | wireshark, zeek, suricata | — | pending | not_tested |
| `packet-analysis` | Packet Analysis | advanced | high | 60s | read | wireshark, tcpdump | — | pending | not_tested |
| `tls-diagnostics` | TLS Diagnostics | intermediate | low | 60s | network | curl, testssl | — | pending | not_tested |

## Web security (9 skills — 1 wired, 1 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `api-security-review` | API Security Review | advanced | medium | 60s | network | curl, http-headers | — | pending | not_tested |
| `authorized-web-assessment` | Authorized Web Assessment | expert | critical | 60s | network, terminal | zap, nikto, nuclei | — | pending | not_tested |
| `cookie-security-review` | Cookie Security Review | intermediate | low | 60s | network | http-headers, curl | — | pending | not_tested |
| `cors-configuration-review` | CORS Configuration Review | intermediate | medium | 60s | network | curl | — | pending | not_tested |
| `dependency-risk-assessment` | Dependency Risk Assessment | intermediate | low | 60s | read, network | npm-audit, pip-audit | — | pending | not_tested |
| `owasp-configuration-review` | OWASP Configuration Review | advanced | low | 60s | read, network | — | — | pending | not_tested |
| `security-header-analysis` | Security Header Analysis | intermediate | low | 30s | network | http-headers | http-headers(target) | executable | partial |
| `tls-configuration-analysis` | TLS Configuration Analysis | intermediate | low | 60s | network | testssl, curl | — | pending | not_tested |
| `web-technology-assessment` | Web Technology Assessment | intermediate | low | 60s | network | http-headers, whatweb | — | pending | not_tested |

## Code security (10 skills — 0 wired, 0 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `authentication-review` | Authentication Review | expert | high | 60s | read | — | — | pending | not_tested |
| `authorization-review` | Authorization Review | expert | high | 60s | read | — | — | pending | not_tested |
| `container-security-review` | Container Security Review | advanced | medium | 60s | read, terminal | trivy, docker | — | pending | not_tested |
| `dependency-vulnerability-audit` | Dependency Vulnerability Audit | intermediate | medium | 60s | read, network, terminal | pip-audit, npm-audit | — | pending | not_tested |
| `infrastructure-configuration-audit` | Infrastructure Configuration Audit | advanced | medium | 60s | read, terminal | checkov, terraform | — | pending | not_tested |
| `javascript-security-audit` | JavaScript Security Audit | advanced | low | 60s | read | eslint, semgrep | — | pending | not_tested |
| `python-security-audit` | Python Security Audit | advanced | low | 60s | read, terminal | bandit, semgrep | — | pending | not_tested |
| `secret-exposure-detection` | Secret Exposure Detection | intermediate | medium | 60s | read, terminal | gitleaks | — | pending | not_tested |
| `secure-code-review` | Secure Code Review | advanced | low | 60s | read | semgrep | — | pending | not_tested |
| `static-code-analysis` | Static Code Analysis | intermediate | low | 60s | read, terminal | semgrep, bandit, ruff, eslint | — | pending | not_tested |

## Development (15 skills — 0 wired, 0 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `api-documentation-generation` | API Documentation Generation | intermediate | low | 60s | read | — | — | pending | not_tested |
| `architecture-analysis` | Architecture Analysis | advanced | low | 60s | read | — | — | pending | not_tested |
| `automated-test-generation` | Automated Test Generation | intermediate | low | 60s | read, terminal | pytest, playwright, vitest, jest | — | pending | not_tested |
| `backend-debugging` | Backend Debugging | intermediate | low | 60s | read, terminal | pytest, curl | — | pending | not_tested |
| `bug-diagnosis` | Bug Diagnosis | intermediate | low | 60s | read, terminal | pytest | — | pending | not_tested |
| `code-generation` | Code Generation | intermediate | low | 60s | read, terminal | python, node | — | pending | not_tested |
| `code-refactoring` | Code Refactoring | intermediate | medium | 60s | read, terminal | pytest, git | — | pending | not_tested |
| `code-review` | Code Review | intermediate | low | 60s | read | git | — | pending | not_tested |
| `codebase-understanding` | Codebase Understanding | intermediate | low | 60s | read | git | — | pending | not_tested |
| `database-optimization-review` | Database Optimization Review | advanced | low | 60s | read | sqlite, postgresql | — | pending | not_tested |
| `frontend-debugging` | Frontend Debugging | intermediate | low | 60s | read, terminal | playwright, node | — | pending | not_tested |
| `git-diff-review` | Git Diff Review | beginner | low | 60s | read | git | — | pending | not_tested |
| `performance-profiling` | Performance Profiling | advanced | low | 60s | read, terminal | python | — | pending | not_tested |
| `regression-testing` | Regression Testing | intermediate | low | 60s | terminal | pytest | — | pending | not_tested |
| `test-execution` | Test Execution | beginner | low | 60s | terminal | pytest, npm, node | — | pending | not_tested |

## Threat & forensics (10 skills — 0 wired, 0 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `digital-evidence-organization` | Digital Evidence Organization | intermediate | medium | 60s | read | file-info | — | pending | not_tested |
| `file-metadata-analysis` | File Metadata Analysis | intermediate | medium | 60s | read | exiftool, file, file-info | — | pending | not_tested |
| `incident-report-generation` | Incident Report Generation | advanced | low | 60s | read | — | — | pending | not_tested |
| `ioc-enrichment` | IOC Enrichment | advanced | medium | 60s | network | virustotal, abuseipdb, otx, urlscan | — | pending | not_tested |
| `log-correlation` | Log Correlation | advanced | medium | 60s | read | — | — | pending | not_tested |
| `malware-static-triage` | Malware Static Triage | expert | critical | 60s | read, terminal | strings, capa, floss, yara | — | pending | not_tested |
| `sigma-rule-analysis` | Sigma Rule Analysis | advanced | low | 60s | read | sigma | — | pending | not_tested |
| `suspicious-file-triage` | Suspicious File Triage | advanced | high | 60s | read | file-info, exiftool, strings | — | pending | not_tested |
| `timeline-reconstruction` | Timeline Reconstruction | advanced | medium | 60s | read | — | — | pending | not_tested |
| `yara-rule-analysis` | YARA Rule Analysis | advanced | low | 60s | read, terminal | yara | — | pending | not_tested |

## Advanced AI (17 skills — 0 wired, 0 executable)

| id | name | difficulty | risk | timeout | permissions | required tools | workflow | status | test |
|---|---|---|---|---|---|---|---|---|---|
| `autonomous-investigation-planning` | Autonomous Investigation Planning | expert | low | 60s | read, network | — | — | pending | not_tested |
| `controlled-code-improvement` | Controlled Code Improvement | expert | high | 60s | read, terminal | git, pytest | — | pending | not_tested |
| `cross-source-correlation` | Cross-Source Correlation | expert | low | 60s | read, network | — | — | pending | not_tested |
| `evidence-based-reasoning` | Evidence-Based Reasoning | advanced | low | 60s | read | — | — | pending | not_tested |
| `false-positive-analysis` | False Positive Analysis | advanced | low | 60s | read | — | — | pending | not_tested |
| `intelligence-gap-analysis` | Intelligence Gap Analysis | advanced | low | 60s | read, network | — | — | pending | not_tested |
| `model-selection` | Model Selection | advanced | low | 60s | read | ollama, openai-compatible, gemini, openrouter | — | pending | not_tested |
| `multi-agent-task-planning` | Multi-Agent Task Planning | expert | low | 60s | read | — | — | pending | not_tested |
| `multi-step-workflow-execution` | Multi-Step Workflow Execution | expert | medium | 60s | network, read, terminal | — | — | pending | not_tested |
| `result-verification` | Result Verification | advanced | low | 60s | read, terminal | — | — | pending | not_tested |
| `root-cause-analysis` | Root Cause Analysis | expert | low | 60s | read | — | — | pending | not_tested |
| `security-remediation-planning` | Security Remediation Planning | expert | high | 60s | read | — | — | pending | not_tested |
| `task-decomposition` | Task Decomposition | advanced | low | 60s | read | — | — | pending | not_tested |
| `technical-report-generation` | Technical Report Generation | advanced | low | 60s | read | — | — | pending | not_tested |
| `tool-selection` | Tool Selection | advanced | low | 60s | read | — | — | pending | not_tested |
| `vulnerability-triage` | Vulnerability Triage | advanced | high | 60s | read, network | nuclei, trivy | — | pending | not_tested |
| `workflow-generation` | Workflow Generation | expert | low | 60s | read | — | — | pending | not_tested |

## Workflow-wired skills (10 in code, 9 executable now)

| id | wired step | required tools | input schema | status | missing | timeout | test |
|---|---|---|---|---|---|---|---|
| `certificate-intelligence` | ct-lookup(target) | ct-lookup | target*: string | executable | — | 30s | partial |
| `dns-intelligence` | dns-lookup(target) | dns-lookup | target*: string | executable | — | 30s | passed |
| `document-metadata-analysis` | file-info(path) | file-info, exiftool | path*: string | wired (blocked) | exiftool | 30s | partial |
| `domain-intelligence` | rdap-lookup(target) | rdap-lookup | target*: string | executable | — | 30s | partial |
| `file-analysis` | file-info(path) | file-info | path*: string | executable | — | 30s | partial |
| `ip-intelligence` | rdap-lookup(target) | rdap-lookup, dns-lookup | target*: string | executable | — | 30s | partial |
| `log-analysis` | file-info(path) | file-info | path*: string | executable | — | 30s | partial |
| `security-header-analysis` | http-headers(target) | http-headers | target*: string | executable | — | 30s | partial |
| `subdomain-discovery` | ct-lookup(target) | ct-lookup, subfinder | target*: string | executable | — | 30s | partial |
| `technology-fingerprinting` | http-headers(target) | http-headers | target*: string | executable | — | 30s | partial |

## Related documents

`SKILL_EXECUTION_MATRIX.md` · `TOOL_ECOSYSTEM_CATALOG.md` · `AGENT_CAPABILITY_MATRIX.md` · `CAPABILITY_SECURITY_REPORT.md` · `CAPABILITY_AUDIT.md` · `IMPLEMENTATION_REPORT.md`
