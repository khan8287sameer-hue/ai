# Tool Execution Matrix — Detection & Status on This Machine

**Date:** 2026-12-30 · **Schema:** v23 (`capability_tools`, `backend/app/db/schema.py`) · **Detection:** live refresh on this host via `shutil.which`, version probes, and Docker entrypoint probes.

**Live totals:** 90 tools — **27 operational**, 46 not installed, 16 unsupported, 1 missing dependency, 0 other. Adapter split: api 6, binary 34, docker_artex 4, internal 4, none 42. Test status: not_applicable 42, partial 42, passed 6.

## Detection rules (implemented in `backend/app/services/capability_service.py`)

- `binary`: `shutil.which(binary_name)`; if found, a fixed version probe (`version_args`) runs and status becomes `operational`, else `not_installed`. The version probe is a detection health check (no approval gate) and uses the catalogue's fixed arguments, not user input.
- `api` / `internal`: marked `operational` by adapter availability at detection time; no network health probe is made at detection. Actual execution validates inputs and records upstream/input failures honestly as `failed` executions.
- `docker_artex`: requires `docker` on PATH, the `artex:local` image, and a successful `docker run --rm --entrypoint <binary> artex:local <version_args>` probe; missing Docker/image/entrypoint yields `missing_dependency`, probe failure yields `failed_health_check`.
- `none`: with a configured `binary_name`, health is `not_installed` when absent or `installed_misconfigured` when the binary exists but no runner is wired; with no binary it is `unsupported`.
- `enabled = 0` -> `disabled`. `unknown` means detection has not run yet.
- Approval column = `requires_approval`; binary and `docker_artex` rows require human approval through `terminal_approvals` before execution. Execution requires `enabled = 1` and health `operational`.

## A — OSINT & reconnaissance (13)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `amass` | `none` (`amass`) | no | medium | 300s | **not_installed** | not_applicable | binary `amass` not found; no runner wired |
| `crtsh` | `api` (alias `ct-lookup`) | no | low | 30s | **operational** | partial | in-process adapter (alias of `ct-lookup`) |
| `ct-lookup` | `api` | no | low | 30s | **operational** | passed | in-process API adapter (network call validated at execution time) |
| `dnsx` | `docker_artex` (`dnsx`) | yes | medium | 300s | **missing_dependency** | partial | docker/`artex:local` entrypoint `dnsx` probe failed (missing dependency) |
| `httpx-pd` | `docker_artex` (`httpx`) | yes | medium | 300s | **operational** | partial | entrypoint `httpx` in `artex:local` · `[INF] Current Version: v1.12.0` |
| `photon` | `none` (`photon`) | no | medium | 300s | **not_installed** | not_applicable | binary `photon` not found; no runner wired |
| `rdap-lookup` | `api` | no | low | 30s | **operational** | passed | in-process API adapter (network call validated at execution time) |
| `reconng` | `none` (`recon-ng`) | no | medium | 300s | **not_installed** | not_applicable | binary `recon-ng` not found; no runner wired |
| `sherlock` | `none` (`sherlock`) | no | low | 300s | **not_installed** | not_applicable | binary `sherlock` not found; no runner wired |
| `spiderfoot` | `none` (`spiderfoot`) | no | medium | 300s | **not_installed** | not_applicable | binary `spiderfoot` not found; no runner wired |
| `subfinder` | `docker_artex` (`subfinder`) | yes | medium | 300s | **operational** | partial | entrypoint `subfinder` in `artex:local` · `[INF] Current Version: v2.17.0` |
| `theharvester` | `none` (`theHarvester`) | no | medium | 300s | **not_installed** | not_applicable | binary `theHarvester` not found; no runner wired |
| `whois-rdap` | `api` (alias `rdap-lookup`) | no | low | 30s | **operational** | partial | in-process adapter (alias of `rdap-lookup`) |

## B — Network (12)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `dig` | `binary` (`dig`) | yes | low | 30s | **not_installed** | partial | binary `dig` not found on PATH |
| `dns-lookup` | `api` | no | low | 30s | **operational** | passed | in-process API adapter (network call validated at execution time) |
| `iperf3` | `none` (`iperf3`) | no | medium | 120s | **not_installed** | not_applicable | binary `iperf3` not found; no runner wired |
| `netcat` | `binary` (`nc`) | yes | high | 60s | **not_installed** | partial | binary `nc` not found on PATH |
| `nmap` | `none` (`nmap`) | no | high | 600s | **not_installed** | not_applicable | binary `nmap` not found; no runner wired |
| `nslookup` | `binary` (`nslookup`) | yes | low | 30s | **operational** | partial | found `C:\WINDOWS\system32\nslookup.EXE` |
| `ping` | `binary` (`ping`) | yes | low | 30s | **operational** | partial | found `C:\WINDOWS\system32\ping.EXE` |
| `suricata` | `none` (`suricata`) | no | high | 300s | **not_installed** | not_applicable | binary `suricata` not found; no runner wired |
| `tcpdump` | `none` (`tcpdump`) | no | high | 300s | **not_installed** | not_applicable | binary `tcpdump` not found; no runner wired |
| `tracert` | `binary` (`tracert`) | yes | low | 60s | **operational** | partial | found `C:\WINDOWS\system32\tracert.EXE` |
| `wireshark` | `none` (`wireshark`) | no | medium | 300s | **not_installed** | not_applicable | binary `wireshark` not found; no runner wired |
| `zeek` | `none` (`zeek`) | no | high | 300s | **not_installed** | not_applicable | binary `zeek` not found; no runner wired |

## C — Web (8)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `burp` | `none` | no | high | 900s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `curl` | `binary` (`curl`) | yes | medium | 60s | **operational** | partial | found `C:\WINDOWS\system32\curl.EXE` · `curl 8.23.0 (Windows) libcurl/8.23.0 Schannel zlib/1.3.2 WinIDN WinLDAP` |
| `http-headers` | `api` | no | low | 30s | **operational** | passed | in-process API adapter (network call validated at execution time) |
| `nikto` | `none` (`nikto`) | no | high | 600s | **not_installed** | not_applicable | binary `nikto` not found; no runner wired |
| `nuclei` | `docker_artex` (`nuclei`) | yes | high | 600s | **operational** | partial | entrypoint `nuclei` in `artex:local` · `[INF] Nuclei Engine Version: v3.11.1` |
| `testssl` | `none` (`testssl.sh`) | no | medium | 600s | **not_installed** | not_applicable | binary `testssl.sh` not found; no runner wired |
| `whatweb` | `none` (`whatweb`) | no | medium | 300s | **not_installed** | not_applicable | binary `whatweb` not found; no runner wired |
| `zap` | `none` (`zap.sh`) | no | high | 900s | **not_installed** | not_applicable | binary `zap.sh` not found; no runner wired |

## D — Code security & quality (9)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `bandit` | `binary` (`bandit`) | yes | low | 300s | **not_installed** | partial | binary `bandit` not found on PATH |
| `eslint` | `binary` (`eslint`) | yes | low | 300s | **not_installed** | partial | binary `eslint` not found on PATH |
| `gitleaks` | `binary` (`gitleaks`) | yes | low | 300s | **not_installed** | partial | binary `gitleaks` not found on PATH |
| `npm-audit` | `binary` (`npm`) | yes | medium | 300s | **operational** | partial | found `C:\Program Files\nodejs\npm.CMD` · `11.17.0` |
| `pip-audit` | `binary` (`pip-audit`) | yes | medium | 300s | **not_installed** | partial | binary `pip-audit` not found on PATH |
| `ruff` | `binary` (`ruff`) | yes | low | 120s | **not_installed** | partial | binary `ruff` not found on PATH |
| `semgrep` | `binary` (`semgrep`) | yes | low | 300s | **not_installed** | partial | binary `semgrep` not found on PATH |
| `sonarqube` | `none` | no | medium | 600s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `trivy` | `binary` (`trivy`) | yes | medium | 600s | **not_installed** | partial | binary `trivy` not found on PATH |

## E — Threat intelligence (8)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `abuseipdb` | `none` | no | low | 60s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `misp` | `none` | no | medium | 120s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `opencti` | `none` | no | medium | 120s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `otx` | `none` | no | low | 60s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `sigma` | `none` | no | low | 120s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `urlscan` | `none` | no | low | 60s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `virustotal` | `none` | no | low | 60s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `yara` | `binary` (`yara`) | yes | medium | 300s | **not_installed** | partial | binary `yara` not found on PATH |

## F — Forensics (9)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `autopsy` | `none` | no | medium | 900s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `binwalk` | `none` (`binwalk`) | no | medium | 300s | **not_installed** | not_applicable | binary `binwalk` not found; no runner wired |
| `capa` | `none` (`capa`) | no | medium | 600s | **not_installed** | not_applicable | binary `capa` not found; no runner wired |
| `exiftool` | `binary` (`exiftool`) | yes | low | 120s | **not_installed** | partial | binary `exiftool` not found on PATH |
| `file` | `binary` (`file`) | yes | low | 60s | **not_installed** | partial | binary `file` not found on PATH |
| `floss` | `none` (`floss`) | no | medium | 600s | **not_installed** | not_applicable | binary `floss` not found; no runner wired |
| `ghidra` | `none` | no | medium | 900s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `strings` | `binary` (`strings`) | yes | low | 120s | **not_installed** | partial | binary `strings` not found on PATH |
| `volatility` | `none` (`vol`) | no | medium | 900s | **not_installed** | not_applicable | binary `vol` not found; no runner wired |

## G — Development (10)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `docker` | `binary` (`docker`) | yes | medium | 120s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\DockerDesktop\resources\bin\docker.EXE` · `Docker version 29.10.1, build c48360f` |
| `docker-compose` | `binary` (`docker`) | yes | medium | 120s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\DockerDesktop\resources\bin\docker.EXE` · `Docker Compose version v5.8.1` |
| `gh` | `binary` (`gh`) | yes | medium | 120s | **not_installed** | partial | binary `gh` not found on PATH |
| `git` | `binary` (`git`) | yes | medium | 120s | **operational** | partial | found `C:\Program Files\Git\cmd\git.EXE` · `git version 2.55.0.windows.3` |
| `node` | `binary` (`node`) | yes | medium | 120s | **operational** | partial | found `C:\Program Files\nodejs\node.EXE` · `v24.19.0` |
| `npm` | `binary` (`npm`) | yes | medium | 120s | **operational** | partial | found `C:\Program Files\nodejs\npm.CMD` · `11.17.0` |
| `postgresql` | `none` (`psql`) | no | medium | 120s | **not_installed** | not_applicable | binary `psql` not found; no runner wired |
| `python` | `binary` (`python`) | yes | medium | 120s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\Python\Python312\python.EXE` · `Python 3.12.10` |
| `redis` | `binary` (`redis-cli`) | yes | medium | 120s | **not_installed** | partial | binary `redis-cli` not found on PATH |
| `sqlite` | `binary` (`sqlite3`) | yes | medium | 120s | **not_installed** | partial | binary `sqlite3` not found on PATH |

## H — Testing (7)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `coverage` | `binary` (`coverage`) | yes | low | 300s | **not_installed** | partial | binary `coverage` not found on PATH |
| `jest` | `none` | no | medium | 600s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `locust` | `none` (`locust`) | no | medium | 900s | **not_installed** | not_applicable | binary `locust` not found; no runner wired |
| `newman` | `none` (`newman`) | no | medium | 600s | **not_installed** | not_applicable | binary `newman` not found; no runner wired |
| `playwright` | `binary` (`playwright`) | yes | medium | 900s | **not_installed** | partial | binary `playwright` not found on PATH |
| `pytest` | `binary` (`pytest`) | yes | medium | 600s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\Python\Python312\Scripts\pytest.EXE` · `pytest 9.2.0` |
| `vitest` | `none` | no | medium | 600s | **unsupported** | not_applicable | no runner wired; no binary configured |

## I — Cloud (6)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `aws-cli` | `none` (`aws`) | no | high | 120s | **not_installed** | not_applicable | binary `aws` not found; no runner wired |
| `azure-cli` | `none` (`az`) | no | high | 120s | **not_installed** | not_applicable | binary `az` not found; no runner wired |
| `checkov` | `binary` (`checkov`) | yes | medium | 600s | **not_installed** | partial | binary `checkov` not found on PATH |
| `gcloud` | `none` (`gcloud`) | no | high | 120s | **not_installed** | not_applicable | binary `gcloud` not found; no runner wired |
| `kubectl` | `binary` (`kubectl`) | yes | high | 120s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\DockerDesktop\resources\bin\kubectl.EXE` · `Client Version: v1.36.1` |
| `terraform` | `binary` (`terraform`) | yes | high | 300s | **not_installed** | partial | binary `terraform` not found on PATH |

## J — AI & platform (6)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `embedding` | `internal` (`elevyn_embedding`) | no | low | 60s | **operational** | partial | in-process internal adapter (read-only) |
| `gemini` | `none` | no | medium | 180s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `mcp-manager` | `internal` (`elevyn_mcp`) | no | medium | 60s | **operational** | partial | in-process internal adapter (read-only) |
| `ollama` | `binary` (`ollama`) | yes | medium | 120s | **operational** | partial | found `C:\Users\Lenovo\AppData\Local\Programs\Ollama\ollama.EXE` · `ollama version is 0.40.26` |
| `openai-compatible` | `none` | no | medium | 180s | **unsupported** | not_applicable | no runner wired; no binary configured |
| `openrouter` | `none` | no | medium | 180s | **unsupported** | not_applicable | no runner wired; no binary configured |

## K — elevyn utility (built-in) (2)

| id | adapter | approval | risk | timeout | health | test | detection evidence |
|---|---|---|---|---|---|---|---|
| `file-info` | `internal` (`elevyn_fileinfo`) | no | low | 30s | **operational** | passed | in-process internal adapter (read-only) |
| `vpn-status` | `internal` (`elevyn_vpn`) | no | low | 30s | **operational** | passed | in-process internal adapter (read-only) |

## Precision notes

- **ARTEX container tools:** `subfinder`, `httpx-pd` and `nuclei` are operational via `docker run --rm --entrypoint <tool> artex:local` (host binaries are absent). `dnsx` is `missing_dependency`: its entrypoint probe in the verified `artex:local` image exited non-zero. Other tools present in the image but not catalogued (katana, ffuf, dalfox, sqlmap) are not claimed in this registry.
- **httpx collision:** the host `httpx` executable is Python's HTTP CLI; `httpx-pd` is only the ProjectDiscovery binary inside `artex:local` and never probes the host `httpx`.
- **API aliases:** `whois-rdap` and `crtsh` are aliases of the tested `rdap-lookup` and `ct-lookup` adapters; they are marked `partial` in `test_status` only because no alias-specific automated test exists.
- **VPN split:** `vpn-status` is an operational read-only internal tool; the WireGuard tunnel dependency itself is missing on this host (see `VPN_INTEGRATION_REPORT.md`). `vpn-status` does not route any other tool through the VPN.
- **`test_status`:** 6 adapters have dedicated end-to-end tests (`passed`); 42 binary/Docker/alias/internal adapters share generic runner and approval-path tests but lack per-tool invocation tests (`partial`); 42 discovery-only rows have no executable adapter (`not_applicable`). See `CAPABILITY_TEST_REPORT.md`.
- **No fabricated data:** any execution of a non-operational tool returns HTTP 409 (`tool_not_operational`/`unsupported_adapter`) and records a failed `capability_executions` row; an upstream/API failure records `failed`, never a synthetic result.

## Classification summary

| Classification | Count | Meaning |
|---|---:|---|
| Fully functional | 27 | Health `operational` and an executable adapter exists (note: binary/Docker tools still require human approval per run). |
| Missing dependency | 1 | `dnsx`: catalogued Docker entrypoint is unavailable in `artex:local`. |
| Not installed | 46 | Binary or Docker-capable tool is not available on this host/image; install hints are provided, never auto-installed. |
| Not supported | 16 | No runner is wired (`none` adapter) with no configured binary (`unsupported`); `installed_misconfigured` would count a found binary with no runner. Missing binaries on `none` entries are reported as `not_installed` in the live table above. |

## Related documents

`TOOL_ECOSYSTEM_CATALOG.md` · `CAPABILITY_TEST_REPORT.md` · `CAPABILITY_SECURITY_REPORT.md` · `docs/ARTEX_TOOL_EXECUTION_MATRIX.md` · `docs/CAPABILITY_AUDIT.md`
