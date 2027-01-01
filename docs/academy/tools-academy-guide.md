# Tools Academy Guide

> **Live vs snapshot note (2026-12-31):** The counts below are the verified 2026-12-30 QA snapshot (live backend `:8000` still returns it). The Tools Academy live panel always computes counts from the current `GET /api/capabilities/tools` response. On a fresh QA database with ARTEX/Docker stopped, refresh re-detected 24 operational / 46 not_installed / 16 unsupported / 4 missing_dependency (`subfinder`, `dnsx`, `httpx-pd`, `nuclei`); the UI reports those truthfully and never claims unavailable tools are operational.

**Source:** `GET /api/capabilities/tools` on QA backend (2026-12-30), 90 tools registered  
**Health summary:** 27 operational, 46 not_installed, 16 unsupported, 1 missing_dependency (dnsx)  
**Categories:** ai=6, cloud=6, code=9, dev=10, forensics=9, network=12, osint=13, testing=7, threat=8, utility=2, web=8

## 1. Health Status Overview

| Status | Count | Description |
|---|---|---|
| `operational` | 27 | Tools that are detected, executable, and approved (if gated). Can be run via `POST /api/capabilities/tools/{tool_id}/execute`. |
| `not_installed` | 46 | Binaries not found on the host system. Executing returns honest "not available" error; no auto-install. |
| `unsupported` | 16 | Tools recognized but execution not supported in this environment (e.g., server-based tools without running instance). |
| `missing_dependency` | 1 | `dnsx` — fast DNS toolkit registered for the artex:local image; detection reports it missing if the image lacks the binary. |

## 2. Execution Contract

### POST `/api/capabilities/tools/{tool_id}/execute`

- **Input:** Must validate against the tool's JSON schema (per-tool definition in the registry).
- **SSRF Guard:** Network tools are guarded against server-side request forgery; only approved targets may be used.
- **Approval Gate:** Tools with `approval: true` return `202 awaiting_approval` until an approval is granted via the terminal approval gateway (`/api/terminal/approvals`).
- **Responses:**
  - `200 OK` — tool executed successfully (operational, no approval needed).
  - `202 Awaiting Approval` — tool is approval-gated; user must approve via the terminal gateway.
  - `409 Skill Not Wired` — **this code path actually applies to tools**, returning honest precondition error instead of pretending to run.
  - `400 Bad Request` — input failed schema validation.

### POST `/api/capabilities/tools/{tool_id}/health`

- Re-detects tool status. Useful after environment changes (e.g., installing a binary).
- Returns the same four health statuses: operational / not_installed / unsupported / missing_dependency.

### POST `/api/capabilities/tools/refresh`

- Triggers a full capability refresh. Detects newly available binaries, updates health statuses, and refreshes the tool registry.

## 3. Tool Categories and Examples

### AI (6 tools)
- `embedding` — internal elevyn.log RAG pipeline embedding service
- `ollama` — run local LLMs via Ollama binary (see also AI Providers page)
- `gemini` — Google Gemini via API; unsupported (managed via providers)
- `openai-compatible` — OpenAI wire format APIs; unsupported
- `openrouter` — unified LLM gateway; unsupported
- `mcp-manager` — Model Context Protocol server registry and tool-call audit

### Cloud (6 tools)
- `aws-cli` — not installed
- `azure-cli` — not installed
- `checkov` — not installed (static analysis for Terraform/Kubernetes)
- `gcloud` — not installed
- `kubectl` — **operational** — Kubernetes CLI (cluster must be running)
- `terraform` — not installed

### Code (9 tools)
- `bandit` — not installed (Python AST linter for vulnerabilities)
- `eslint` — not installed (JS/TS linting per-project via npx or local install)
- `gitleaks` — not installed (detects secrets in git history)
- `npm-audit` — **operational** — audits npm dependency trees for CVEs
- `pip-audit` — not installed (audits Python envs against PyPI advisory database)
- `ruff` — not installed (fast Python linter/formatter in Rust)
- `semgrep` — not installed (lightweight SAST)
- `sonarqube` — not installed (continuous code-quality platform, server based)
- `trivy` — not installed (vulnerability, secret, IaC scanner; also in artex:local image meta)

### Dev (10 tools)
- `docker` — **operational** — Container CLI (daemon must be running)
- `docker-compose` — **operational** — Multi-container via compose plugin
- `gh` — not installed (GitHub CLI)
- `git` — **operational** — Distributed version control
- `node` — **operational** — JavaScript runtime on V8
- `npm` — **operational** — Node package manager
- `postgresql` — not installed (psql client)
- `python` — **operational** — Python interpreter
- `redis` — not installed (CLI client)
- `sqlite` — **operational** — CLI shell for SQLite (elevyn uses Python sqlite3 module)

### Forensics (9 tools)
- `autopsy` — not installed (digital forensics platform)
- `binwalk` — not installed (firmware analysis)
- `capa` — not installed (identify capabilities in executables FLARE rules)
- `exiftool` — not installed (read/write EXIF/IPTC/XMP metadata)
- `file` — not installed (identify file types from magic bytes)
- `floss` — not installed (extract obfuscated strings from malicious binaries)
- `ghidra` — not installed (reverse-engineering framework)
- `strings` — not installed (extract printable strings from binaries)
- `volatility` — not installed (memory forensics framework)

### Network (12 tools)
- `amass` — not installed (attack-surface mapping)
- `crtsh` — **operational** — certificate search via public CT logs
- `ct-lookup` — **operational** — subdomains from CT logs
- `dnsx` — **missing_dependency** — fast DNS toolkit (artex image only)
- `dns-lookup` — **operational** — resolve hostname via OS resolver
- `iperf3` — not installed (network throughput measurement)
- `netcat` — not installed (TCP/UDP swiss-army knife)
- `nmap` — not installed (network discovery/auditing)
- `nslookup` — **operational** — query DNS records (ships with Windows)
- `ping` — **operational** — ICMP echo reachability/latency
- `suricata` — not installed (IDS/IPS engine)
- `tcpdump` — not installed (packet capture/analysis)
- `tracert` — **operational** — trace packet route (ships with Windows)
- `wireshark` — not installed (deep packet inspection GUI/tshark CLI)
- `zeek` — not installed (network security monitoring)

### OSINT (13 tools)
- `amass` — not installed (attack-surface mapping/asset discovery)
- `crtsh` — **operational** — certificate search via CT logs
- `ct-lookup` — **operational** — subdomains from CT logs
- `dnsx` — missing_dependency (fast DNS toolkit, artex image)
- `dns-lookup` — **operational** — resolve hostname
- `httpx-pd` — **operational** — fast HTTP probing (Python client; NOT the artex binary)
- `photon` — not installed (fast OSINT crawler URLs/emails/secrets)
- `rdap-lookup` — **operational** — registration records for domain/IP
- `reconng` — not installed (web reconnaissance framework)
- `sherlock` — not installed (username hunting across social networks)
- `spiderfoot` — not installed (automated OSINT gathering)
- `subfinder` — **operational** — passive subdomain discovery (runs in artex:local image)
- `theHarvester` — not installed (harvests emails/subdomains/hosts/employee names)
- `whois-rdap` — **operational** — registration data via public RDAP service

### Testing (7 tools)
- `coverage` — not installed (Python code-coverage measurement)
- `jest` — not installed (JS testing framework)
- `locust` — not installed (load testing in Python)
- `newman` — not installed (Postman collection runner)
- `playwright` — not installed (cross-browser E2E testing)
- `pytest` — **operational** — Python testing framework
- `vitest` — not installed (Vite-native JS/TS unit testing)

### Threat (8 tools)
- `abuseipdb` — not installed (IP abuse/reputation; no API key wired in elevyn yet; use OSINT providers)
- `misp` — not installed (threat-intelligence sharing platform, server based)
- `opencti` — not installed (open-source threat-intelligence platform, server based)
- `otx` — not installed (AlienVault OTX pulses/IOC reputation; no API key wired)
- `sigma` — not installed (signature format for SIEM/log detection)
- `urlscan` — not installed (sandbox URL scanning; no API key wired)
- `virustotal` — not installed (file/URL/IP reputation; no API key wired; use OSINT providers)
- `yara` — not installed (pattern matching for malware classification)

### Utility (2 tools)
- `file-info` — **operational** — metadata, hash, line count/sample for files in approved workspace
- `vpn-status` — **operational** — WireGuard/VPN status from elevyn.log

### Web (8 tools)
- `burp` — not installed (web security proxy/scanner suite)
- `curl` — **operational** — CLI HTTP(S) client for fetching URLs/inspecting transfers
- `http-headers` — **operational** — fetch URL and report status+selected headers (SSRF-guarded)
- `nikto` — not installed (web server vulnerability scanner, dangerous)
- `nuclei` — not installed (template-based vulnerability scanner; runs in artex:local image)
- `testssl` — not installed (Test TLS/SSL encryption; may be slow/503)
- `whatweb` — not installed (website technology fingerprinting)
- `zap` — not installed (OWASP ZAP DAST with passive/active modes)

## 4. Execution Workflow

### Step 1: List Tools
```
GET /api/capabilities/tools
```
Returns all 90 tools with health status, category, approval flag, and network flag.

### Step 2: Check Tool Health (optional)
```
POST /api/capabilities/tools/{tool_id}/health
```
Re-detects tool status. Useful after environment changes.

### Step 3: Execute Tool
```
POST /api/capabilities/tools/{tool_id}/execute
```
- Body must match the tool's JSON schema.
- If tool is `operational` and not approval-gated → `200 OK` with execution result.
- If tool is `operational` and approval-gated → `202 Awaiting Approval`; approve via `/api/terminal/approvals/{approval_id}/approve`.
- If tool is `not_installed`/`unsupported`/`missing_dependency` → `409` with honest error (never fakes executability).
- If input fails schema validation → `400`.

### Step 4: Handle Approvals (if needed)
- Approval-gated tools return `202`. The UI should show an "Approve" button that calls `/api/terminal/approvals/{approval_id}/approve`.
- After approval, re-execute the tool; it should return `200`.

### Step 5: Handle 409 (Pending/Not Wired)
- Neverpretends a tool executed. The honest 409 response is the expected behavior.
- See the skill parallel: `POST /api/capabilities/skills/{skill_id}/execute` also returns `409 skill_not_wired` for pending skills.

## 5. Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| Tool returns `409` | Tool is not installed/unsupported/missing dependency; or execution not wired | Do not attempt to auto-install. Document as known limitation. |
| Tool returns `202` | Tool is approval-gated | Grant approval via the terminal approval gateway (`/api/terminal/approvals/{id}/approve`). |
| Tool returns `400` | Input failed schema validation | Check the tool's JSON schema; ensure required fields are present and types match. |
| `dnsx` shows as `missing_dependency` | Binary not in host PATH or artex image not loaded | This is a known limitation; 27 tools are fully operational. |
| `npm-audit` / `pip-audit` seems slow | Network latency to PyPI/npm registry | This is expected; no workaround in QA environment. |
| Attempting to execute a `not_installed` tool causes app freeze | Missing SSRF guard or blocking call | The QA backend returns honest 409/400; never auto-installs. |

## 6. Key Takeaways

- **27 tools are operational** out of 90 total. These are the only tools safe to execute.
- **46 tools are not installed** — do not attempt to auto-install; returns honest errors.
- **16 tools are unsupported** — recognized but execution not supported in this environment.
- **1 tool has a missing dependency** (`dnsx` — artex image specific).
- **All execution goes through schema validation and approval gates.**
- **Never auto-install binaries or software.** This is a strict security policy.
- The full tool inventory with health statuses is available via `GET /api/capabilities/tools`.
