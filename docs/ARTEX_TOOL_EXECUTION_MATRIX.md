# ARTEX Tool Execution Matrix

**Date:** 2026-12-30
**Detection:** `shutil.which()` on this Windows host + vendored Dockerfiles.
Statuses: Operational / Installed but misconfigured / Missing dependency /
Unsupported / Disabled / Failed health check. **No tool is marked operational
unless its execution path was tested.**

## Host binaries (verified 2026-12-30)

| Tool | Found | Status | Notes |
|---|---|---|---|
| git | Yes | Installed | Used by elevyn Git integration |
| curl (System32) | Yes | Installed | HTTP probing via approval-gated terminal |
| nslookup | Yes | Installed | DNS lookups available |
| docker (CLI) | Yes, daemon started locally | Installed | Builds ARTEX images from vendored source |
| httpx (Python CLI) | Yes | Installed (different tool) | NOT ProjectDiscovery httpx |
| amass (OWASP) | No | Missing dependency | Manual install only; never auto-installed |
| subfinder | No | Missing dependency | ProjectDiscovery; manual install only |
| dnsx | No | Missing dependency | ProjectDiscovery; manual install only |
| httpx (ProjectDiscovery) | No | Missing dependency | Distinct from Python httpx above |
| spiderfoot | No | Missing dependency | Python app; manual setup |
| theHarvester | No | Missing dependency | GPL-2.0 — license review before any bundling |
| recon-ng | No | Missing dependency | GPL-3.0 — license review required |
| sherlock | No | Missing dependency | Lawful public-username research only |
| photon | No | Missing dependency | GPL-3.0 |
| nmap | No | Missing dependency | Cyber scans report unavailable honestly |
| dig / whois | No | Missing dependency | Use nslookup / RDAP web instead |
| semgrep / bandit / gitleaks / trivy / pip-audit | No | Missing dependency | Code Audit reports no-tools honestly |

## ARTEX-internal tools (run inside ARTEX runner/worker images)

These execute inside ARTEX's isolated runner/worker containers, not on the
elevyn host directly. Their binaries ship in ARTEX's Dockerfiles
(`Dockerfile`, `Dockerfile.runner`, `Dockerfile.worker` in the vendored tree).

| Capability | Execution location | Status |
|---|---|---|
| Shell/tool commands from planner workers | artex-runner + worker image | Runner image built locally (`artex-runner:local`); e2e pending stack completion |
| Network egress control | egress-proxy image | Vendored; starts with compose egress profile |
| Traffic intercept/recording | intercept proxy in artex server | Vendored; starts with main stack |
| Ghidra analysis | Separate Ghidra service | Disabled (optional compose override) |
| Android/adb tooling | `cmd/artex-adb*` companion services | Disabled (needs devices) |
| MCP bridge/server | `cmd/artex-mcp-*` in ARTEX stack | Vendored; not yet connected to elevyn MCP manager |

## elevyn-side execution paths (existing, unchanged)

- Code Audit tools (bandit/semgrep/gitleaks/pip-audit/npm/trivy): detection
  honest, approval-gated — currently **none installed** on this host.
- Terminal approval gateway: all elevyn-initiated commands require human
  approval; ARTEX-internal execution is **not** routed through it (ARTEX has
  its own runner isolation + approvals, preserved by design).

## Dependencies to install manually (user-run installers only)

1. Docker Desktop (present; daemon must be started).
2. Optional recon binaries (Amass/Subfinder/dnsx/ProjectDiscovery httpx)
   from their official releases — after install, re-check detection in
   elevyn Diagnostics/Code Audit; status updates automatically.
3. Go toolchain only if building ARTEX outside Docker (not required;
   Docker multi-stage builds pin `golang:1.26.12`).
