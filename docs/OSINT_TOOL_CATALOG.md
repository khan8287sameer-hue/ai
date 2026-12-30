# ELEVYN.LOG — OSINT Tool Catalog

**Date:** 2026-12-30
**Detection method:** `shutil.which()` on the host (verified on this Windows machine).
Nothing is auto-installed. "Installed" below means a binary/PATH entry exists;
it does **not** mean the tool has been run or validated inside elevyn.log.

## Verified on this machine (2026-12-30)

| Tool | `shutil.which` | Notes |
|---|---|---|
| `git` | Found (`C:\Program Files\Git\cmd\git.EXE`) | Used by existing Git integration |
| `curl` | Found (`C:\WINDOWS\system32\curl.EXE`) | Windows built-in |
| `nslookup` | Found (`C:\WINDOWS\system32\nslookup.EXE`) | Windows built-in DNS lookup |
| `docker` | Found (Docker Desktop) | Sandbox daemon status is probed in Diagnostics; OS-level sandbox is **not** claimed |
| `httpx` | Found — **Python httpx CLI**, not ProjectDiscovery httpx | Name collision; do not confuse with ProjectDiscovery's httpx |
| `amass` | Not found | OWASP Amass not installed |
| `subfinder` | Not found | ProjectDiscovery Subfinder not installed |
| `dnsx` | Not found | ProjectDiscovery dnsx not installed |
| `spiderfoot` | Not found | Not installed |
| `theHarvester` | Not found | Not installed |
| `recon-ng` | Not found | Not installed |
| `sherlock` | Not found | Not installed (lawful public-username research only, if ever enabled) |
| `photon` | Not found | Not installed |
| `nmap` | Not found | Existing cyber diagnostic scans report this honestly |
| `dig` / `whois` | Not found | Use `nslookup` / RDAP web endpoints instead |

Security scanners used by Code Audit (bandit, semgrep, gitleaks, pip-audit,
trivy) were also **not detected** on this machine; Code Audit reports this
honestly and never fabricates findings.

## Candidate OSINT Tools (evaluation only — not registered as installed)

| Tool | Purpose | Platform notes | License posture | elevyn.log status |
|---|---|---|---|---|
| OWASP Amass | Subdomain/enum (passive + active modules) | Go binary; Windows builds exist | Apache-2.0 | **Not installed.** Manual install only; passive mode only by default |
| Subfinder | Passive subdomain discovery | Go binary; Windows builds exist | MIT | **Not installed.** CT/passive sources only |
| ProjectDiscovery dnsx | DNS resolution/validation | Go binary | MIT | **Not installed** |
| ProjectDiscovery httpx | HTTP probing/fingerprinting | Go binary (distinct from Python httpx) | MIT | **Not installed** (Python `httpx.EXE` present — different tool) |
| SpiderFoot | Automated OSINT collection | Python; Windows support varies | MIT | **Not installed** |
| theHarvester | Public-source email/host harvesting | Python | GPL-2.0 | **Not installed.** Requires license review before bundling |
| Recon-ng | Recon framework | Python; Windows support limited | GPL-3.0 | **Not installed.** License review required |
| Sherlock | Public username search | Python | MIT | **Not installed.** Lawful public research only; never credential activity |
| Photon | Crawler/OSINT | Python | GPL-3.0 | **Not installed.** Scope/safety review required |

## Integration Contract (for future wiring)

When a tool is manually installed by the user:

1. Register it in the **existing** `cyber_tools` registry (do not create a
   second registry) with accurate `installation_status`.
2. Run it only through the Terminal approval gateway
   (`terminal_approvals`) with the OSINT target validated against the
   investigation scope server-side.
3. Store each result as an `osint_observations` row with source, collector
   name/version, and evidence hash; promote verified rows to
   `osint_evidence_items`.
4. Never auto-install, never execute at investigation-creation time, and
   surface tool-unavailable states honestly in the UI.
