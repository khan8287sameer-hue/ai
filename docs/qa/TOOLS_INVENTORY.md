# Tools Inventory

Source: `GET /api/capabilities/tools` on the QA backend after capability refresh on 2026-12-30. **90 tools** registered.

## Summary

- Health: missing_dependency=1, not_installed=46, operational=27, unsupported=16
- Categories: ai=6, cloud=6, code=9, dev=10, forensics=9, network=12, osint=13, testing=7, threat=8, utility=2, web=8
- Execution contract: `POST /api/capabilities/tools/{tool_id}/execute` validates input against the tool schema; network tools are SSRF-guarded and approval-gated tools use the terminal approval gateway (`202 awaiting_approval`). Health checks use `POST /api/capabilities/tools/{tool_id}/health`; refresh uses `POST /api/capabilities/tools/refresh`.

| ID | Name | Category | Adapter | Health | Approval | Network | Risk | Description |
|---|---|---|---|---|---|---|---|---|
| `embedding` | Embedding service (internal) | ai | internal | operational | no | no | low | Knowledge-chunk embedding status via elevyn.log's RAG pipeline (api/none providers are external). |
| `gemini` | Google Gemini | ai | none | unsupported | no | yes | medium | Google Gemini models via API; managed via AI Providers. |
| `mcp-manager` | MCP Manager (internal) | ai | internal | operational | no | no | medium | elevyn.log Model Context Protocol server registry and tool-call audit. |
| `ollama` | Ollama | ai | binary | operational | yes | no | medium | Run local large language models (see also the AI Providers page). |
| `openai-compatible` | OpenAI-compatible providers | ai | none | unsupported | no | yes | medium | Chat/completion APIs speaking the OpenAI wire format; managed via AI Providers, not a local binary. |
| `openrouter` | OpenRouter | ai | none | unsupported | no | yes | medium | Unified API gateway to many LLMs; managed via AI Providers. |
| `aws-cli` | AWS CLI | cloud | none | not_installed | no | yes | high | Unified command-line interface for AWS services. |
| `azure-cli` | Azure CLI (az) | cloud | none | not_installed | no | yes | high | Command-line interface for Azure resources. |
| `checkov` | Checkov | cloud | binary | not_installed | yes | no | medium | Static analysis for Terraform/Kubernetes/cloud configurations. |
| `gcloud` | Google Cloud CLI | cloud | none | not_installed | no | yes | high | Manage Google Cloud Platform resources from the command line. |
| `kubectl` | kubectl | cloud | binary | operational | yes | no | high | Command-line client for Kubernetes clusters. |
| `terraform` | Terraform | cloud | binary | not_installed | yes | no | high | Infrastructure-as-code provisioning tool. |
| `bandit` | Bandit | code | binary | not_installed | yes | no | low | Security-oriented Python AST linter for common vulnerabilities. |
| `eslint` | ESLint | code | binary | not_installed | yes | no | low | JavaScript/TypeScript linting (run per-project via npx or a local install). |
| `gitleaks` | Gitleaks | code | binary | not_installed | yes | no | low | Detect hardcoded secrets in git history and working trees. |
| `npm-audit` | npm audit | code | binary | operational | yes | yes | medium | Audit npm dependency trees for known vulnerabilities. |
| `pip-audit` | pip-audit | code | binary | not_installed | yes | yes | medium | Audit Python environments/requirements against the PyPI advisory database. |
| `ruff` | Ruff | code | binary | not_installed | yes | no | low | Extremely fast Python linter and formatter written in Rust. |
| `semgrep` | Semgrep | code | binary | not_installed | yes | no | low | Lightweight static analysis for security and correctness patterns. |
| `sonarqube` | SonarQube | code | none | unsupported | no | no | medium | Continuous code-quality and security-rule platform (server based). |
| `trivy` | Trivy | code | binary | not_installed | yes | yes | medium | Vulnerability, secret and IaC scanner for containers/filesystems; also bundled in the artex:local image meta. |
| `docker` | Docker Engine/CLI | dev | binary | operational | yes | no | medium | Container build and runtime CLI (daemon must be running for most commands). |
| `docker-compose` | Docker Compose | dev | binary | operational | yes | no | medium | Multi-container orchestration via compose files (docker compose plugin). |
| `gh` | GitHub CLI (gh) | dev | binary | not_installed | yes | yes | medium | Official GitHub command-line client. |
| `git` | Git | dev | binary | operational | yes | no | medium | Distributed version control system. |
| `node` | Node.js | dev | binary | operational | yes | no | medium | JavaScript runtime built on V8. |
| `npm` | npm | dev | binary | operational | yes | no | medium | Node package manager. |
| `postgresql` | PostgreSQL client (psql) | dev | none | not_installed | no | yes | medium | Command-line client for PostgreSQL databases. |
| `python` | Python | dev | binary | operational | yes | no | medium | Python programming language interpreter. |
| `redis` | Redis CLI | dev | binary | not_installed | yes | no | medium | Command-line client for Redis servers. |
| `sqlite` | SQLite 3 CLI | dev | binary | not_installed | yes | no | medium | Command-line shell for SQLite databases (elevyn itself uses the Python sqlite3 module). |
| `autopsy` | Autopsy | forensics | none | unsupported | no | no | medium | Digital forensics platform for disk-image analysis. |
| `binwalk` | Binwalk | forensics | none | not_installed | no | no | medium | Firmware analysis: find and extract embedded files/blobs. |
| `capa` | capa | forensics | none | not_installed | no | no | medium | Identify capabilities in executable files (FLARE capa rules). |
| `exiftool` | ExifTool | forensics | binary | not_installed | yes | no | low | Read/write metadata (EXIF/IPTC/XMP) in images, documents and media. |
| `file` | file | forensics | binary | not_installed | yes | no | low | Identify file types from magic bytes (Unix file(1)). |
| `floss` | FLOSS | forensics | none | not_installed | no | no | medium | Extract obfuscated strings from malicious binaries. |
| `ghidra` | Ghidra | forensics | none | unsupported | no | no | medium | Software reverse-engineering framework (disassembler/decompiler). |
| `strings` | strings | forensics | binary | not_installed | yes | no | low | Extract printable strings from binary files. |
| `volatility` | Volatility 3 | forensics | none | not_installed | no | no | medium | Memory-forensics framework for analyzing RAM images. |
| `dig` | dig | network | binary | not_installed | yes | yes | low | DNS lookup utility (BIND9 dig). Not shipped with Windows; provided by BIND or the artex image. |
| `dns-lookup` | DNS lookup | network | api | operational | no | yes | low | Resolve a hostname to A/AAAA/CNAME addresses via the OS resolver. |
| `iperf3` | iperf3 | network | none | not_installed | no | yes | medium | Network throughput / bandwidth measurement. |
| `netcat` | netcat (nc) | network | binary | not_installed | yes | yes | high | TCP/UDP swiss-army knife for raw connections and banners. |
| `nmap` | Nmap | network | none | not_installed | no | yes | high | Network discovery and security auditing scanner (ports, services, OS fingerprinting). |
| `nslookup` | nslookup | network | binary | operational | yes | yes | low | Query DNS servers for host/address records (ships with Windows). |
| `ping` | ping | network | binary | operational | yes | yes | low | ICMP echo reachability and latency check. |
| `suricata` | Suricata | network | none | not_installed | no | no | high | High-performance network IDS/IPS and threat-detection engine. |
| `tcpdump` | tcpdump | network | none | not_installed | no | no | high | Command-line packet capture and analysis. |
| `tracert` | tracert | network | binary | operational | yes | yes | low | Trace the route packets take to a network host (ships with Windows). |
| `wireshark` | Wireshark | network | none | not_installed | no | no | medium | Deep packet inspection and protocol analysis GUI / tshark CLI. |
| `zeek` | Zeek | network | none | not_installed | no | no | high | Network security monitoring with connection/protocol logs. |
| `amass` | Amass | osint | none | not_installed | no | yes | medium | Offensive and defensive attack-surface mapping and asset discovery. |
| `crtsh` | crt.sh certificate search | osint | api | operational | no | yes | low | Subdomains and certificates discovered via public Certificate Transparency logs. |
| `ct-lookup` | Certificate Transparency lookup | osint | api | operational | no | yes | low | Subdomain names seen in public CT logs for a domain. |
| `dnsx` | dnsx | osint | docker_artex | missing_dependency | yes | yes | medium | Fast multi-purpose DNS toolkit (resolve, probe, brute-force). Registered for the artex image; detection reports it missing if the image lacks the binary. |
| `httpx-pd` | httpx (ProjectDiscovery) | osint | docker_artex | operational | yes | yes | medium | Fast HTTP probing toolkit; the ProjectDiscovery build exists only inside the artex:local image (the host httpx is the Python client and is NOT this tool). |
| `photon` | Photon | osint | none | not_installed | no | yes | medium | Lightning-fast OSINT crawler that extracts URLs, emails and secrets from a site. |
| `rdap-lookup` | RDAP lookup | osint | api | operational | no | yes | low | Registration records (handle, status, events, entities) for a domain or IP. |
| `reconng` | Recon-ng | osint | none | not_installed | no | yes | medium | Full-featured web reconnaissance framework with marketplace modules. |
| `sherlock` | Sherlock | osint | none | not_installed | no | yes | low | Hunt usernames across hundreds of social networks. |
| `spiderfoot` | SpiderFoot | osint | none | not_installed | no | yes | medium | Automated OSINT gathering and attack-surface reconnaissance framework. |
| `subfinder` | Subfinder | osint | docker_artex | operational | yes | yes | medium | Passive subdomain discovery across many sources; runs inside the artex:local image. |
| `theharvester` | theHarvester | osint | none | not_installed | no | yes | medium | Harvests emails, subdomains, hosts and employee names from public sources. |
| `whois-rdap` | WHOIS / RDAP lookup | osint | api | operational | no | yes | low | Registration data for a domain, IP or AS number via the public RDAP service. |
| `coverage` | coverage.py | testing | binary | not_installed | yes | no | low | Code-coverage measurement for Python. |
| `jest` | Jest | testing | none | unsupported | no | no | medium | JavaScript testing framework. |
| `locust` | Locust | testing | none | not_installed | no | yes | medium | Developer-friendly load testing framework in Python. |
| `newman` | Newman | testing | none | not_installed | no | no | medium | Command-line collection runner for Postman collections. |
| `playwright` | Playwright | testing | binary | not_installed | yes | no | medium | Cross-browser end-to-end testing for web apps. |
| `pytest` | pytest | testing | binary | operational | yes | no | medium | Python testing framework. |
| `vitest` | Vitest | testing | none | unsupported | no | no | medium | Vite-native unit testing framework for JS/TS. |
| `abuseipdb` | AbuseIPDB | threat | none | unsupported | no | yes | low | IP address abuse/reputation reports. No API-key infra is wired in elevyn yet; use elevyn OSINT providers. |
| `misp` | MISP | threat | none | unsupported | no | yes | medium | Threat-intelligence sharing platform (server based). |
| `opencti` | OpenCTI | threat | none | unsupported | no | yes | medium | Open-source threat-intelligence platform (server based). |
| `otx` | AlienVault OTX | threat | none | unsupported | no | yes | low | OpenThreat Exchange pulses and IOC reputation. No API-key infra is wired in elevyn yet. |
| `sigma` | Sigma | threat | none | unsupported | no | no | low | Generic signature format for SIEM/log detection rules. |
| `urlscan` | urlscan.io | threat | none | unsupported | no | yes | low | Sandbox URL scanning and public scan search. No API-key infra is wired in elevyn yet. |
| `virustotal` | VirusTotal | threat | none | unsupported | no | yes | low | File/URL/IP reputation lookups. No API-key infra is wired in elevyn yet; use elevyn OSINT providers. |
| `yara` | YARA | threat | binary | not_installed | yes | no | medium | Pattern matching for malware classification with rules. |
| `file-info` | File info | utility | internal | operational | no | no | low | Metadata, hash and (for text) line count/sample for files inside approved workspace roots. |
| `vpn-status` | VPN status | utility | internal | operational | no | no | low | Current WireGuard/VPN control-plane status from elevyn.log. |
| `burp` | Burp Suite | web | none | unsupported | no | yes | high | Web security testing proxy and scanner suite. |
| `curl` | curl | web | binary | operational | yes | yes | medium | Command-line HTTP(S) client for fetching URLs and inspecting transfers. |
| `http-headers` | HTTP headers | web | api | operational | no | yes | low | Fetch a public URL and report status + selected response headers (SSRF-guarded). |
| `nikto` | Nikto | web | none | not_installed | no | yes | high | Web server vulnerability scanner (dangerous files, outdated software, misconfigurations). |
| `nuclei` | Nuclei | web | docker_artex | operational | yes | yes | high | Template-based vulnerability scanner; runs inside the artex:local image (also present on some ARTEX hosts). |
| `testssl` | testssl.sh | web | none | not_installed | no | yes | medium | Test TLS/SSL encryption on servers (ciphers, protocols, flaws). |
| `whatweb` | WhatWeb | web | none | not_installed | no | yes | medium | Website technology fingerprinting. |
| `zap` | OWASP ZAP | web | none | not_installed | no | yes | high | Web application security scanner (DAST) with passive and active modes. |

## Testing note

All 90 tools were exercised through the registry for inventory/detection and safe execution/error paths as recorded in `TEST_EVIDENCE.md`. Non-operational tools return honest unavailable/precondition errors instead of being executed or installed. No software was installed during QA.
