# Tool Ecosystem Catalog — Universal Capability Registry

**Date:** 2026-12-30 · **Schema:** v23 (`capability_tools`, `backend/app/db/schema.py`)
**Source of truth:** `TOOLS` in `backend/app/services/capability_catalog.py`.
**Count:** 90 tools across 11 categories. Registration is not host presence — see `TOOL_EXECUTION_MATRIX.md`.
**Metadata on every row:** `permissions`, `input_schema`, `output_schema`, `docs`, `test_status`, `risk`, `timeout_seconds`, `requires_approval`; served by `GET /api/capabilities/tools/{id}` and shown in the `/tools` detail dialog.
**Rules:** adapter `none` = discovery only, no runner wired; `binary` / `docker_artex` execution is human-approval-gated through `terminal_approvals`; `api` / `internal` run in-process with input validation; elevyn never auto-installs binaries.

**Columns:** `input` lists JSON Schema properties (`*` = required, `args` is optional argv for binary/Docker tools); `output` shows the schema type and required keys. Full JSON Schemas and documentation are stored per row and viewable in the UI/API.

## A — OSINT & reconnaissance (13 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `amass` | Amass | OWASP / Apache-2.0 | `none` (`amass`) | none (not executable) | none | — | medium | 300s | no | Install Amass (see owasp-amass/amass releases) | not_applicable |
| `crtsh` | crt.sh certificate search | Sectigo crt.sh / Public CT log service | `api` (alias `ct-lookup`) | domain*: string | object{domain, certificate_count, count, names} | network:outbound | low | 30s | no | No install needed: queries crt.sh | partial |
| `ct-lookup` | Certificate Transparency lookup | Sectigo crt.sh / Public CT log service | `api` | domain*: string | object{domain, certificate_count, count, names} | network:outbound | low | 30s | no | No install needed: queries crt.sh | passed |
| `dnsx` | dnsx | ProjectDiscovery / MIT | `docker_artex` (`dnsx`) | args: array<string> | string | docker:run, process:execute, network:outbound, approval:required | medium | 300s | yes | The artex:local image must contain dnsx | partial |
| `httpx-pd` | httpx (ProjectDiscovery) | ProjectDiscovery / MIT | `docker_artex` (`httpx`) | args: array<string> | string | docker:run, process:execute, network:outbound, approval:required | medium | 300s | yes | Build the artex:local Docker image (contains the PD httpx) | partial |
| `photon` | Photon | S0NAT3 / GPL-3.0 | `none` (`photon`) | none (not executable) | none | — | medium | 300s | no | pip install photon | not_applicable |
| `rdap-lookup` | RDAP lookup | RDAP (rdap.org) / Public RDAP service | `api` | domain*: string | object{query, kind} | network:outbound | low | 30s | no | No install needed: uses the public RDAP service (rdap.org) | passed |
| `reconng` | Recon-ng | Recon-ng contributors / GPL-3.0 | `none` (`recon-ng`) | none (not executable) | none | — | medium | 300s | no | pip install recon-ng | not_applicable |
| `sherlock` | Sherlock | Sherlock project / MIT | `none` (`sherlock`) | none (not executable) | none | — | low | 300s | no | pip install sherlock | not_applicable |
| `spiderfoot` | SpiderFoot | SpiderFoot project / MIT | `none` (`spiderfoot`) | none (not executable) | none | — | medium | 300s | no | pip install spiderfoot | not_applicable |
| `subfinder` | Subfinder | ProjectDiscovery / MIT | `docker_artex` (`subfinder`) | args: array<string> | string | docker:run, process:execute, network:outbound, approval:required | medium | 300s | yes | Build the artex:local Docker image (it bundles subfinder) | partial |
| `theharvester` | theHarvester | Impactful Innovations / Apache-2.0 | `none` (`theHarvester`) | none (not executable) | none | — | medium | 300s | no | pip install theHarvester | not_applicable |
| `whois-rdap` | WHOIS / RDAP lookup | RDAP (IETF RFC 9082) / Public RDAP service | `api` (alias `rdap-lookup`) | domain*: string | object{query, kind} | network:outbound | low | 30s | no | No install needed: uses the public RDAP service (rdap.org) | partial |

## B — Network (12 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `dig` | dig | ISC / MPL-2.0 | `binary` (`dig`) | args: array<string> | string | process:execute, network:outbound, approval:required | low | 30s | yes | Install BIND9 dig (or use nslookup / the dns-lookup capability) | partial |
| `dns-lookup` | DNS lookup | elevyn.log (system resolver) / Internal | `api` | host*: string | object{host, addresses} | network:dns | low | 30s | no | Built in: no install needed | passed |
| `iperf3` | iperf3 | ESnet / BSD-3-Clause | `none` (`iperf3`) | none (not executable) | none | — | medium | 120s | no | Install iperf3 from https://iperf.fr | not_applicable |
| `netcat` | netcat (nc) | OpenBSD / BSD-3-Clause | `binary` (`nc`) | args: array<string> | string | process:execute, network:outbound, approval:required | high | 60s | yes | Install netcat (on Windows: Nmap's ncat ships with Nmap) | partial |
| `nmap` | Nmap | Insecure.org / GPL-2.0 | `none` (`nmap`) | none (not executable) | none | — | high | 600s | no | Install Nmap from https://nmap.org/download | not_applicable |
| `nslookup` | nslookup | Microsoft / ISC / Proprietary (OS component) / MPL-2.0 | `binary` (`nslookup`) | args: array<string> | string | process:execute, network:outbound, approval:required | low | 30s | yes | Ships with Windows | partial |
| `ping` | ping | Microsoft / iputils / Proprietary (OS component) / GPL-2.0 | `binary` (`ping`) | args: array<string> | string | process:execute, network:outbound, approval:required | low | 30s | yes | Ships with this OS | partial |
| `suricata` | Suricata | OISF / GPL-2.0 | `none` (`suricata`) | none (not executable) | none | — | high | 300s | no | Install Suricata from https://suricata.io | not_applicable |
| `tcpdump` | tcpdump | tcpdump.org / BSD-3-Clause | `none` (`tcpdump`) | none (not executable) | none | — | high | 300s | no | tcpdump is Unix-only; on Windows use Wireshark/tshark or the artex image | not_applicable |
| `tracert` | tracert | Microsoft / Proprietary (OS component) | `binary` (`tracert`) | args: array<string> | string | process:execute, network:outbound, approval:required | low | 60s | yes | Ships with Windows | partial |
| `wireshark` | Wireshark | Wireshark Foundation / GPL-2.0 | `none` (`wireshark`) | none (not executable) | none | — | medium | 300s | no | Install Wireshark from https://www.wireshark.org/download.html | not_applicable |
| `zeek` | Zeek | Zeek Project / BSD-3-Clause | `none` (`zeek`) | none (not executable) | none | — | high | 300s | no | Install Zeek (Linux/WSL or sensor host) from https://zeek.org | not_applicable |

## C — Web (8 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `burp` | Burp Suite | PortSwigger / Proprietary (community edition) | `none` | none (not executable) | none | — | high | 900s | no | Install Burp Suite Community from https://portswigger.net/burp | not_applicable |
| `curl` | curl | curl project (Daniel Stenberg) / MIT / curl | `binary` (`curl`) | args: array<string> | string | process:execute, network:outbound, approval:required | medium | 60s | yes | Ships with Windows 10/11 (curl.exe) | partial |
| `http-headers` | HTTP headers | elevyn.log (httpx) / Internal | `api` | url*: string | object{url, status, headers, final_url} | network:outbound | low | 30s | no | Built in: no install needed | passed |
| `nikto` | Nikto | CIRT / GPL-2.0 | `none` (`nikto`) | none (not executable) | none | — | high | 600s | no | Install Nikto from https://github.com/sullo/nikto | not_applicable |
| `nuclei` | Nuclei | ProjectDiscovery / MIT | `docker_artex` (`nuclei`) | args: array<string> | string | docker:run, process:execute, network:outbound, approval:required | high | 600s | yes | Build the artex:local Docker image (contains nuclei) | partial |
| `testssl` | testssl.sh | testssl.sh contributors / GPL-2.0 | `none` (`testssl.sh`) | none (not executable) | none | — | medium | 600s | no | Install testssl.sh from https://testssl.sh | not_applicable |
| `whatweb` | WhatWeb | Urban Airship / WhatWeb contributors / GPL-2.0 | `none` (`whatweb`) | none (not executable) | none | — | medium | 300s | no | Install WhatWeb (Linux/WSL)  | not_applicable |
| `zap` | OWASP ZAP | OWASP / Apache-2.0 | `none` (`zap.sh`) | none (not executable) | none | — | high | 900s | no | Install OWASP ZAP from https://www.zaproxy.org/download/ | not_applicable |

## D — Code security & quality (9 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `bandit` | Bandit | PyCQA / Apache-2.0 | `binary` (`bandit`) | args: array<string> | string | process:execute, approval:required | low | 300s | yes | pip install bandit | partial |
| `eslint` | ESLint | ESLint contributors / MIT | `binary` (`eslint`) | args: array<string> | string | process:execute, approval:required | low | 300s | yes | npm install -g eslint (or use npx eslint per project) | partial |
| `gitleaks` | Gitleaks | Gitleaks contributors / MIT | `binary` (`gitleaks`) | args: array<string> | string | process:execute, approval:required | low | 300s | yes | Install gitleaks from https://github.com/gitleaks/gitleaks | partial |
| `npm-audit` | npm audit | npm (OpenJS Foundation) / MIT | `binary` (`npm`) | args: array<string> | string | process:execute, network:outbound, approval:required | medium | 300s | yes | Install Node.js (includes npm) | partial |
| `pip-audit` | pip-audit | PyPA / MIT | `binary` (`pip-audit`) | args: array<string> | string | process:execute, network:outbound, approval:required | medium | 300s | yes | pip install pip-audit | partial |
| `ruff` | Ruff | Astral / MIT | `binary` (`ruff`) | args: array<string> | string | process:execute, approval:required | low | 120s | yes | pip install ruff | partial |
| `semgrep` | Semgrep | Semgrep Inc. / LGPL-2.1-only | `binary` (`semgrep`) | args: array<string> | string | process:execute, approval:required | low | 300s | yes | pip install semgrep | partial |
| `sonarqube` | SonarQube | SonarSource / Proprietary (community edition) | `none` | none (not executable) | none | — | medium | 600s | no | Run a SonarQube server (Docker) and configure it as an external service | not_applicable |
| `trivy` | Trivy | Aqua Security / Apache-2.0 | `binary` (`trivy`) | args: array<string> | string | process:execute, network:outbound, approval:required | medium | 600s | yes | Install trivy from https://trivy.dev/download/ (or use the artex image) | partial |

## E — Threat intelligence (8 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `abuseipdb` | AbuseIPDB | AbuseIPDB / Proprietary (free tier) | `none` | none (not executable) | none | — | low | 60s | no | Configure an AbuseIPDB key via the OSINT providers first | not_applicable |
| `misp` | MISP | MISP project (CIRCL) / AGPL-3.0 (server) | `none` | none (not executable) | none | — | medium | 120s | no | Run a MISP instance and configure it as a provider | not_applicable |
| `opencti` | OpenCTI | OpenCTI (FILIGRAN) / AGPL-3.0 (server) | `none` | none (not executable) | none | — | medium | 120s | no | Run an OpenCTI instance and configure it as a provider | not_applicable |
| `otx` | AlienVault OTX | AT&T Cybersecurity / Proprietary (free tier) | `none` | none (not executable) | none | — | low | 60s | no | Configure an OTX key via the OSINT providers first | not_applicable |
| `sigma` | Sigma | Sigma project / DRL-1.1 (Detection Rule License) | `none` | none (not executable) | none | — | low | 120s | no | Use Sigma rules with a SIEM; convert with sigma-cli | not_applicable |
| `urlscan` | urlscan.io | urlscan.io / Proprietary (free tier) | `none` | none (not executable) | none | — | low | 60s | no | Configure a urlscan.io key via the OSINT providers first | not_applicable |
| `virustotal` | VirusTotal | Google / VirusTotal / Proprietary (free tier) | `none` | none (not executable) | none | — | low | 60s | no | Add a VirusTotal API key via the Secrets Vault / OSINT providers first | not_applicable |
| `yara` | YARA | VirusTotal / YARA project / BSD-3-Clause | `binary` (`yara`) | args: array<string> | string | process:execute, approval:required | medium | 300s | yes | Install YARA from https://virustotal.github.io/yara/ | partial |

## F — Forensics (9 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `autopsy` | Autopsy | Sleuth Kit / Basis Technology / GPL-2.0 | `none` | none (not executable) | none | — | medium | 900s | no | Install Autopsy from https://www.autopsy.com/download/ | not_applicable |
| `binwalk` | Binwalk | Devtt / MIT | `none` (`binwalk`) | none (not executable) | none | — | medium | 300s | no | pip install binwalk (Linux recommended) | not_applicable |
| `capa` | capa | Mandiant (Google Cloud) / Apache-2.0 | `none` (`capa`) | none (not executable) | none | — | medium | 600s | no | pip install flare-capa | not_applicable |
| `exiftool` | ExifTool | Phil Harvey / GPL-1.0 / Artistic | `binary` (`exiftool`) | args: array<string> | string | process:execute, approval:required | low | 120s | yes | Install ExifTool from https://exiftool.org | partial |
| `file` | file | file project (Christos Zoulas) / BSD-2-Clause | `binary` (`file`) | args: array<string> | string | process:execute, approval:required | low | 60s | yes | Unix/WSL only; on Windows use the built-in file-info capability | partial |
| `floss` | FLOSS | Mandiant (Google Cloud) / Apache-2.0 | `none` (`floss`) | none (not executable) | none | — | medium | 600s | no | pip install flare-floss | not_applicable |
| `ghidra` | Ghidra | NSA / Ghidra contributors / Apache-2.0 | `none` | none (not executable) | none | — | medium | 900s | no | Install Ghidra from https://ghidra-sre.org | not_applicable |
| `strings` | strings | GNU Binutils (FSF) / GPL-3.0 | `binary` (`strings`) | args: array<string> | string | process:execute, approval:required | low | 120s | yes | Install binutils (Linux/WSL) or Sysinternals strings.exe | partial |
| `volatility` | Volatility 3 | Volatility Foundation / GPL-2.0 | `none` (`vol`) | none (not executable) | none | — | medium | 900s | no | pip install volatility3 | not_applicable |

## G — Development (10 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `docker` | Docker Engine/CLI | Docker, Inc. / Apache-2.0 | `binary` (`docker`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Docker Desktop from https://www.docker.com/products/docker-desktop/ | partial |
| `docker-compose` | Docker Compose | Docker, Inc. / Apache-2.0 | `binary` (`docker`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Docker Desktop (includes the compose plugin) | partial |
| `gh` | GitHub CLI (gh) | GitHub, Inc. / MIT | `binary` (`gh`) | args: array<string> | string | process:execute, network:outbound, approval:required | medium | 120s | yes | Install gh from https://cli.github.com | partial |
| `git` | Git | Git project (Linus Torvalds et al.) / GPL-2.0 | `binary` (`git`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Git from https://git-scm.com/download/win | partial |
| `node` | Node.js | Node.js contributors / MIT | `binary` (`node`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Node.js LTS from https://nodejs.org | partial |
| `npm` | npm | npm, Inc. / OpenJS Foundation / MIT | `binary` (`npm`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Node.js (includes npm) | partial |
| `postgresql` | PostgreSQL client (psql) | PostgreSQL Global Development Group / PostgreSQL | `none` (`psql`) | none (not executable) | none | — | medium | 120s | no | Install PostgreSQL from https://www.postgresql.org/download/ | not_applicable |
| `python` | Python | Python Software Foundation / PSF-2.0 | `binary` (`python`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Python from https://www.python.org/downloads/ | partial |
| `redis` | Redis CLI | Redis Ltd. / Redis contributors / BSD-3-Clause / RSALv2 | `binary` (`redis-cli`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Redis (or use a container/WSL) | partial |
| `sqlite` | SQLite 3 CLI | SQLite project (D. Richard Hipp et al.) / Public Domain | `binary` (`sqlite3`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install the SQLite tools from https://sqlite.org/download.html | partial |

## H — Testing (7 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `coverage` | coverage.py | Ned Batchelder / coverage.py contributors / Apache-2.0 | `binary` (`coverage`) | args: array<string> | string | process:execute, approval:required | low | 300s | yes | pip install coverage | partial |
| `jest` | Jest | Meta / Jest contributors / MIT | `none` | none (not executable) | none | — | medium | 600s | no | Install per project: npm install -D jest | not_applicable |
| `locust` | Locust | Locust contributors / MIT | `none` (`locust`) | none (not executable) | none | — | medium | 900s | no | pip install locust | not_applicable |
| `newman` | Newman | Postman / Apache-2.0 | `none` (`newman`) | none (not executable) | none | — | medium | 600s | no | npm install -g newman | not_applicable |
| `playwright` | Playwright | Microsoft / Apache-2.0 | `binary` (`playwright`) | args: array<string> | string | process:execute, approval:required | medium | 900s | yes | pip install playwright && playwright install | partial |
| `pytest` | pytest | pytest contributors / MIT | `binary` (`pytest`) | args: array<string> | string | process:execute, approval:required | medium | 600s | yes | pip install pytest | partial |
| `vitest` | Vitest | Vitest contributors (Vite team) / MIT | `none` | none (not executable) | none | — | medium | 600s | no | Install per project: npm install -D vitest | not_applicable |

## I — Cloud (6 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `aws-cli` | AWS CLI | Amazon Web Services / Apache-2.0 | `none` (`aws`) | none (not executable) | none | — | high | 120s | no | Install the AWS CLI from https://aws.amazon.com/cli/ | not_applicable |
| `azure-cli` | Azure CLI (az) | Microsoft / MIT | `none` (`az`) | none (not executable) | none | — | high | 120s | no | Install the Azure CLI from https://learn.microsoft.com/cli/azure/install-azure-cli | not_applicable |
| `checkov` | Checkov | Bridgecrew (Prisma Cloud) / Apache-2.0 | `binary` (`checkov`) | args: array<string> | string | process:execute, approval:required | medium | 600s | yes | pip install checkov | partial |
| `gcloud` | Google Cloud CLI | Google LLC / Apache-2.0 | `none` (`gcloud`) | none (not executable) | none | — | high | 120s | no | Install gcloud from https://cloud.google.com/sdk/docs/install | not_applicable |
| `kubectl` | kubectl | Kubernetes project (CNCF) / Apache-2.0 | `binary` (`kubectl`) | args: array<string> | string | process:execute, approval:required | high | 120s | yes | Install kubectl from https://kubernetes.io/docs/tasks/tools/ | partial |
| `terraform` | Terraform | HashiCorp / BUSL-1.1 / MPL-2.0 (older) | `binary` (`terraform`) | args: array<string> | string | process:execute, approval:required | high | 300s | yes | Install Terraform from https://www.terraform.io/downloads | partial |

## J — AI & platform (6 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `embedding` | Embedding service (internal) | elevyn.log / Internal | `internal` (alias `elevyn_embedding`) | none | object | read:rag | low | 60s | no | Built in: embeddings run through the Knowledge/RAG pipeline | partial |
| `gemini` | Google Gemini | Google DeepMind / Proprietary (API terms) | `none` | none (not executable) | none | — | medium | 180s | no | Configure a Google provider on the AI Providers page | not_applicable |
| `mcp-manager` | MCP Manager (internal) | elevyn.log / Internal | `internal` (alias `elevyn_mcp`) | none | object | read:mcp | medium | 60s | no | Built in: use the MCP page /api/mcp endpoints | partial |
| `ollama` | Ollama | Ollama (ollama/ollama) / MIT | `binary` (`ollama`) | args: array<string> | string | process:execute, approval:required | medium | 120s | yes | Install Ollama from https://ollama.com/download | partial |
| `openai-compatible` | OpenAI-compatible providers | OpenAI ecosystem / Various | `none` | none (not executable) | none | — | medium | 180s | no | Configure a provider on the AI Providers page | not_applicable |
| `openrouter` | OpenRouter | OpenRouter, Inc. / Proprietary (API terms) | `none` | none (not executable) | none | — | medium | 180s | no | Configure an OpenRouter provider on the AI Providers page | not_applicable |

## K — elevyn utility (built-in) (2 tools)

| id | name | vendor / license | adapter (binary/entrypoint) | input schema | output schema | permissions | risk | timeout | approval | install hint | test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `file-info` | File info | elevyn.log / Internal | `internal` (alias `elevyn_fileinfo`) | path*: string | object{path, is_dir} | read:workspace | low | 30s | no | Built in: paths must be inside TERMINAL_WORKSPACE_ROOTS | passed |
| `vpn-status` | VPN status | elevyn.log (WireGuard) / Internal | `internal` (alias `elevyn_vpn`) | none | object | read:vpn | low | 30s | no | Built in: see the VPN page | passed |

## Aliases and collisions

- `whois-rdap` dispatches to the same RDAP adapter as `rdap-lookup`; `crtsh` dispatches to the same Certificate Transparency adapter as `ct-lookup`. Both are retained as documented alias rows to preserve familiar tool names; they are not duplicate tables or services.
- `httpx-pd` is ProjectDiscovery httpx via `docker_artex`; the host `httpx` binary is the Python HTTP CLI and is not conflated with it.
- `docker-compose` uses the `docker` binary with `docker compose version`; `npm-audit` uses the `npm` binary.

## Status vocabulary

Tool health statuses stored in `capability_tools.health_status`: `operational`, `installed_misconfigured`, `not_installed`, `unsupported`, `missing_dependency`, `disabled`, `failed_health_check`, `unknown`. Execution is allowed only when `enabled = 1` and health is `operational`.

## Related documents

`TOOL_EXECUTION_MATRIX.md` · `SKILL_ECOSYSTEM_CATALOG.md` · `SKILL_EXECUTION_MATRIX.md` · `AGENT_CAPABILITY_MATRIX.md` · `CAPABILITY_SECURITY_REPORT.md` · `CAPABILITY_AUDIT.md` · `IMPLEMENTATION_REPORT.md`
