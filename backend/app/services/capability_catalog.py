"""Static catalogue for the universal capability registry.

TOOLS and SKILLS are plain data seeded (INSERT OR IGNORE) into the
``capability_tools`` / ``capability_skills`` tables by
``app.services.capability_service.ensure_seeded``. Detection/execution fields
(binary_path, detected_version, health_status) are refreshed at runtime and
are never part of the catalogue.

Adapter kinds:
- ``binary``       -- a host executable run directly (approval-gated).
- ``api``          -- an in-process HTTP/DNS/RDAP lookup implemented in the
                      capability service (no approval, read-only).
- ``internal``     -- an in-process elevyn.log feature (no approval).
- ``docker_artex`` -- an executable inside the local ``artex:local`` image.
- ``none``         -- registered for discovery only; no runner is wired up, so
                      detection reports not_installed / unsupported honestly.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug


def _tool(
    tool_id: str,
    name: str,
    category: str,
    vendor: str = "",
    license: str = "",
    description: str = "",
    adapter_kind: str = "none",
    binary_name: str = "",
    version_args: Optional[List[str]] = None,
    install_hint: str = "",
    requires_network: bool = False,
    requires_approval: Optional[bool] = None,
    risk: str = "low",
    timeout_seconds: int = 60,
) -> Dict[str, Any]:
    if requires_approval is None:
        requires_approval = adapter_kind in ("binary", "docker_artex")
    return {
        "id": tool_id,
        "name": name,
        "category": category,
        "vendor": vendor,
        "license": license,
        "description": description,
        "adapter_kind": adapter_kind,
        "binary_name": binary_name,
        "version_args": list(version_args or []),
        "install_hint": install_hint,
        "requires_network": bool(requires_network),
        "requires_approval": bool(requires_approval),
        "risk": risk,
        "timeout_seconds": int(timeout_seconds),
    }


TOOLS: List[Dict[str, Any]] = [
    # ------------------------------------------------------------------ OSINT
    _tool("spiderfoot", "SpiderFoot", "osint", "SpiderFoot project", "MIT",
          "Automated OSINT gathering and attack-surface reconnaissance framework.",
          "none", "spiderfoot", [], "pip install spiderfoot", True, False, "medium", 300),
    _tool("amass", "Amass", "osint", "OWASP", "Apache-2.0",
          "Offensive and defensive attack-surface mapping and asset discovery.",
          "none", "amass", [], "Install Amass (see owasp-amass/amass releases)", True, False, "medium", 300),
    _tool("subfinder", "Subfinder", "osint", "ProjectDiscovery", "MIT",
          "Passive subdomain discovery across many sources; runs inside the artex:local image.",
          "docker_artex", "subfinder", ["-version"],
          "Build the artex:local Docker image (it bundles subfinder)", True, None, "medium", 300),
    _tool("theharvester", "theHarvester", "osint", "Impactful Innovations", "Apache-2.0",
          "Harvests emails, subdomains, hosts and employee names from public sources.",
          "none", "theHarvester", [], "pip install theHarvester", True, False, "medium", 300),
    _tool("reconng", "Recon-ng", "osint", "Recon-ng contributors", "GPL-3.0",
          "Full-featured web reconnaissance framework with marketplace modules.",
          "none", "recon-ng", [], "pip install recon-ng", True, False, "medium", 300),
    _tool("dnsx", "dnsx", "osint", "ProjectDiscovery", "MIT",
          "Fast multi-purpose DNS toolkit (resolve, probe, brute-force). Registered for the artex image; detection reports it missing if the image lacks the binary.",
          "docker_artex", "dnsx", ["-version"],
          "The artex:local image must contain dnsx", True, None, "medium", 300),
    _tool("httpx-pd", "httpx (ProjectDiscovery)", "osint", "ProjectDiscovery", "MIT",
          "Fast HTTP probing toolkit; the ProjectDiscovery build exists only inside the artex:local image (the host httpx is the Python client and is NOT this tool).",
          "docker_artex", "httpx", ["-version"],
          "Build the artex:local Docker image (contains the PD httpx)", True, None, "medium", 300),
    _tool("photon", "Photon", "osint", "S0NAT3", "GPL-3.0",
          "Lightning-fast OSINT crawler that extracts URLs, emails and secrets from a site.",
          "none", "photon", [], "pip install photon", True, False, "medium", 300),
    _tool("sherlock", "Sherlock", "osint", "Sherlock project", "MIT",
          "Hunt usernames across hundreds of social networks.",
          "none", "sherlock", [], "pip install sherlock", True, False, "low", 300),
    _tool("whois-rdap", "WHOIS / RDAP lookup", "osint", "RDAP (IETF RFC 9082)", "Public RDAP service",
          "Registration data for a domain, IP or AS number via the public RDAP service.",
          "api", "rdap-lookup", [], "No install needed: uses the public RDAP service (rdap.org)", True, False, "low", 30),
    _tool("crtsh", "crt.sh certificate search", "osint", "Sectigo crt.sh", "Public CT log service",
          "Subdomains and certificates discovered via public Certificate Transparency logs.",
          "api", "ct-lookup", [], "No install needed: queries crt.sh", True, False, "low", 30),
    # --------------------------------------------------------------- Network
    _tool("nmap", "Nmap", "network", "Insecure.org", "GPL-2.0",
          "Network discovery and security auditing scanner (ports, services, OS fingerprinting).",
          "none", "nmap", [], "Install Nmap from https://nmap.org/download", True, False, "high", 600),
    _tool("wireshark", "Wireshark", "network", "Wireshark Foundation", "GPL-2.0",
          "Deep packet inspection and protocol analysis GUI / tshark CLI.",
          "none", "wireshark", [], "Install Wireshark from https://www.wireshark.org/download.html", False, False, "medium", 300),
    _tool("tcpdump", "tcpdump", "network", "tcpdump.org", "BSD-3-Clause",
          "Command-line packet capture and analysis.",
          "none", "tcpdump", [], "tcpdump is Unix-only; on Windows use Wireshark/tshark or the artex image", False, False, "high", 300),
    _tool("dig", "dig", "network", "ISC", "MPL-2.0",
          "DNS lookup utility (BIND9 dig). Not shipped with Windows; provided by BIND or the artex image.",
          "binary", "dig", ["-v"], "Install BIND9 dig (or use nslookup / the dns-lookup capability)", True, None, "low", 30),
    _tool("nslookup", "nslookup", "network", "Microsoft / ISC", "Proprietary (OS component) / MPL-2.0",
          "Query DNS servers for host/address records (ships with Windows).",
          "binary", "nslookup", [], "Ships with Windows", True, None, "low", 30),
    _tool("tracert", "tracert", "network", "Microsoft", "Proprietary (OS component)",
          "Trace the route packets take to a network host (ships with Windows).",
          "binary", "tracert", [], "Ships with Windows", True, None, "low", 60),
    _tool("ping", "ping", "network", "Microsoft / iputils", "Proprietary (OS component) / GPL-2.0",
          "ICMP echo reachability and latency check.",
          "binary", "ping", [], "Ships with this OS", True, None, "low", 30),
    _tool("iperf3", "iperf3", "network", "ESnet", "BSD-3-Clause",
          "Network throughput / bandwidth measurement.",
          "none", "iperf3", [], "Install iperf3 from https://iperf.fr", True, False, "medium", 120),
    _tool("netcat", "netcat (nc)", "network", "OpenBSD", "BSD-3-Clause",
          "TCP/UDP swiss-army knife for raw connections and banners.",
          "binary", "nc", [], "Install netcat (on Windows: Nmap's ncat ships with Nmap)", True, None, "high", 60),
    _tool("zeek", "Zeek", "network", "Zeek Project", "BSD-3-Clause",
          "Network security monitoring with connection/protocol logs.",
          "none", "zeek", [], "Install Zeek (Linux/WSL or sensor host) from https://zeek.org", False, False, "high", 300),
    _tool("suricata", "Suricata", "network", "OISF", "GPL-2.0",
          "High-performance network IDS/IPS and threat-detection engine.",
          "none", "suricata", [], "Install Suricata from https://suricata.io", False, False, "high", 300),
    # -------------------------------------------------------------------- Web
    _tool("zap", "OWASP ZAP", "web", "OWASP", "Apache-2.0",
          "Web application security scanner (DAST) with passive and active modes.",
          "none", "zap.sh", [], "Install OWASP ZAP from https://www.zaproxy.org/download/", True, False, "high", 900),
    _tool("burp", "Burp Suite", "web", "PortSwigger", "Proprietary (community edition)",
          "Web security testing proxy and scanner suite.",
          "none", "", [], "Install Burp Suite Community from https://portswigger.net/burp", True, False, "high", 900),
    _tool("nikto", "Nikto", "web", "CIRT", "GPL-2.0",
          "Web server vulnerability scanner (dangerous files, outdated software, misconfigurations).",
          "none", "nikto", [], "Install Nikto from https://github.com/sullo/nikto", True, False, "high", 600),
    _tool("testssl", "testssl.sh", "web", "testssl.sh contributors", "GPL-2.0",
          "Test TLS/SSL encryption on servers (ciphers, protocols, flaws).",
          "none", "testssl.sh", [], "Install testssl.sh from https://testssl.sh", True, False, "medium", 600),
    _tool("whatweb", "WhatWeb", "web", "Urban Airship / WhatWeb contributors", "GPL-2.0",
          "Website technology fingerprinting.",
          "none", "whatweb", [], "Install WhatWeb (Linux/WSL) ", True, False, "medium", 300),
    _tool("nuclei", "Nuclei", "web", "ProjectDiscovery", "MIT",
          "Template-based vulnerability scanner; runs inside the artex:local image (also present on some ARTEX hosts).",
          "docker_artex", "nuclei", ["-version"],
          "Build the artex:local Docker image (contains nuclei)", True, None, "high", 600),
    _tool("curl", "curl", "web", "curl project (Daniel Stenberg)", "MIT / curl",
          "Command-line HTTP(S) client for fetching URLs and inspecting transfers.",
          "binary", "curl", ["--version"], "Ships with Windows 10/11 (curl.exe)", True, None, "medium", 60),
    # ------------------------------------------------------------------ Code
    _tool("semgrep", "Semgrep", "code", "Semgrep Inc.", "LGPL-2.1-only",
          "Lightweight static analysis for security and correctness patterns.",
          "binary", "semgrep", ["--version"], "pip install semgrep", False, None, "low", 300),
    _tool("gitleaks", "Gitleaks", "code", "Gitleaks contributors", "MIT",
          "Detect hardcoded secrets in git history and working trees.",
          "binary", "gitleaks", ["version"], "Install gitleaks from https://github.com/gitleaks/gitleaks", False, None, "low", 300),
    _tool("bandit", "Bandit", "code", "PyCQA", "Apache-2.0",
          "Security-oriented Python AST linter for common vulnerabilities.",
          "binary", "bandit", ["--version"], "pip install bandit", False, None, "low", 300),
    _tool("trivy", "Trivy", "code", "Aqua Security", "Apache-2.0",
          "Vulnerability, secret and IaC scanner for containers/filesystems; also bundled in the artex:local image meta.",
          "binary", "trivy", ["--version"], "Install trivy from https://trivy.dev/download/ (or use the artex image)", True, None, "medium", 600),
    _tool("sonarqube", "SonarQube", "code", "SonarSource", "Proprietary (community edition)",
          "Continuous code-quality and security-rule platform (server based).",
          "none", "", [], "Run a SonarQube server (Docker) and configure it as an external service", False, False, "medium", 600),
    _tool("ruff", "Ruff", "code", "Astral", "MIT",
          "Extremely fast Python linter and formatter written in Rust.",
          "binary", "ruff", ["--version"], "pip install ruff", False, None, "low", 120),
    _tool("eslint", "ESLint", "code", "ESLint contributors", "MIT",
          "JavaScript/TypeScript linting (run per-project via npx or a local install).",
          "binary", "eslint", ["--version"], "npm install -g eslint (or use npx eslint per project)", False, None, "low", 300),
    _tool("npm-audit", "npm audit", "code", "npm (OpenJS Foundation)", "MIT",
          "Audit npm dependency trees for known vulnerabilities.",
          "binary", "npm", ["--version"], "Install Node.js (includes npm)", True, None, "medium", 300),
    _tool("pip-audit", "pip-audit", "code", "PyPA", "MIT",
          "Audit Python environments/requirements against the PyPI advisory database.",
          "binary", "pip-audit", ["--version"], "pip install pip-audit", True, None, "medium", 300),
    # ---------------------------------------------------------------- Threat
    _tool("yara", "YARA", "threat", "VirusTotal / YARA project", "BSD-3-Clause",
          "Pattern matching for malware classification with rules.",
          "binary", "yara", ["--version"], "Install YARA from https://virustotal.github.io/yara/", False, None, "medium", 300),
    _tool("sigma", "Sigma", "threat", "Sigma project", "DRL-1.1 (Detection Rule License)",
          "Generic signature format for SIEM/log detection rules.",
          "none", "", [], "Use Sigma rules with a SIEM; convert with sigma-cli", False, False, "low", 120),
    _tool("virustotal", "VirusTotal", "threat", "Google / VirusTotal", "Proprietary (free tier)",
          "File/URL/IP reputation lookups. No API-key infra is wired in elevyn yet; use elevyn OSINT providers.",
          "none", "", [], "Add a VirusTotal API key via the Secrets Vault / OSINT providers first", True, False, "low", 60),
    _tool("abuseipdb", "AbuseIPDB", "threat", "AbuseIPDB", "Proprietary (free tier)",
          "IP address abuse/reputation reports. No API-key infra is wired in elevyn yet; use elevyn OSINT providers.",
          "none", "", [], "Configure an AbuseIPDB key via the OSINT providers first", True, False, "low", 60),
    _tool("otx", "AlienVault OTX", "threat", "AT&T Cybersecurity", "Proprietary (free tier)",
          "OpenThreat Exchange pulses and IOC reputation. No API-key infra is wired in elevyn yet.",
          "none", "", [], "Configure an OTX key via the OSINT providers first", True, False, "low", 60),
    _tool("urlscan", "urlscan.io", "threat", "urlscan.io", "Proprietary (free tier)",
          "Sandbox URL scanning and public scan search. No API-key infra is wired in elevyn yet.",
          "none", "", [], "Configure a urlscan.io key via the OSINT providers first", True, False, "low", 60),
    _tool("opencti", "OpenCTI", "threat", "OpenCTI (FILIGRAN)", "AGPL-3.0 (server)",
          "Open-source threat-intelligence platform (server based).",
          "none", "", [], "Run an OpenCTI instance and configure it as a provider", True, False, "medium", 120),
    _tool("misp", "MISP", "threat", "MISP project (CIRCL)", "AGPL-3.0 (server)",
          "Threat-intelligence sharing platform (server based).",
          "none", "", [], "Run a MISP instance and configure it as a provider", True, False, "medium", 120),
    # -------------------------------------------------------------- Forensics
    _tool("autopsy", "Autopsy", "forensics", "Sleuth Kit / Basis Technology", "GPL-2.0",
          "Digital forensics platform for disk-image analysis.",
          "none", "", [], "Install Autopsy from https://www.autopsy.com/download/", False, False, "medium", 900),
    _tool("volatility", "Volatility 3", "forensics", "Volatility Foundation", "GPL-2.0",
          "Memory-forensics framework for analyzing RAM images.",
          "none", "vol", [], "pip install volatility3", False, False, "medium", 900),
    _tool("exiftool", "ExifTool", "forensics", "Phil Harvey", "GPL-1.0 / Artistic",
          "Read/write metadata (EXIF/IPTC/XMP) in images, documents and media.",
          "binary", "exiftool", ["-ver"], "Install ExifTool from https://exiftool.org", False, None, "low", 120),
    _tool("file", "file", "forensics", "file project (Christos Zoulas)", "BSD-2-Clause",
          "Identify file types from magic bytes (Unix file(1)).",
          "binary", "file", [], "Unix/WSL only; on Windows use the built-in file-info capability", False, None, "low", 60),
    _tool("strings", "strings", "forensics", "GNU Binutils (FSF)", "GPL-3.0",
          "Extract printable strings from binary files.",
          "binary", "strings", [], "Install binutils (Linux/WSL) or Sysinternals strings.exe", False, None, "low", 120),
    _tool("binwalk", "Binwalk", "forensics", "Devtt", "MIT",
          "Firmware analysis: find and extract embedded files/blobs.",
          "none", "binwalk", [], "pip install binwalk (Linux recommended)", False, False, "medium", 300),
    _tool("ghidra", "Ghidra", "forensics", "NSA / Ghidra contributors", "Apache-2.0",
          "Software reverse-engineering framework (disassembler/decompiler).",
          "none", "", [], "Install Ghidra from https://ghidra-sre.org", False, False, "medium", 900),
    _tool("capa", "capa", "forensics", "Mandiant (Google Cloud)", "Apache-2.0",
          "Identify capabilities in executable files (FLARE capa rules).",
          "none", "capa", [], "pip install flare-capa", False, False, "medium", 600),
    _tool("floss", "FLOSS", "forensics", "Mandiant (Google Cloud)", "Apache-2.0",
          "Extract obfuscated strings from malicious binaries.",
          "none", "floss", [], "pip install flare-floss", False, False, "medium", 600),
    # ------------------------------------------------------------------- Dev
    _tool("git", "Git", "dev", "Git project (Linus Torvalds et al.)", "GPL-2.0",
          "Distributed version control system.",
          "binary", "git", ["--version"], "Install Git from https://git-scm.com/download/win", False, None, "medium", 120),
    _tool("gh", "GitHub CLI (gh)", "dev", "GitHub, Inc.", "MIT",
          "Official GitHub command-line client.",
          "binary", "gh", ["--version"], "Install gh from https://cli.github.com", True, None, "medium", 120),
    _tool("python", "Python", "dev", "Python Software Foundation", "PSF-2.0",
          "Python programming language interpreter.",
          "binary", "python", ["--version"], "Install Python from https://www.python.org/downloads/", False, None, "medium", 120),
    _tool("node", "Node.js", "dev", "Node.js contributors", "MIT",
          "JavaScript runtime built on V8.",
          "binary", "node", ["--version"], "Install Node.js LTS from https://nodejs.org", False, None, "medium", 120),
    _tool("npm", "npm", "dev", "npm, Inc. / OpenJS Foundation", "MIT",
          "Node package manager.",
          "binary", "npm", ["--version"], "Install Node.js (includes npm)", False, None, "medium", 120),
    _tool("docker", "Docker Engine/CLI", "dev", "Docker, Inc.", "Apache-2.0",
          "Container build and runtime CLI (daemon must be running for most commands).",
          "binary", "docker", ["--version"], "Install Docker Desktop from https://www.docker.com/products/docker-desktop/", False, None, "medium", 120),
    _tool("docker-compose", "Docker Compose", "dev", "Docker, Inc.", "Apache-2.0",
          "Multi-container orchestration via compose files (docker compose plugin).",
          "binary", "docker", ["compose", "version"], "Install Docker Desktop (includes the compose plugin)", False, None, "medium", 120),
    _tool("postgresql", "PostgreSQL client (psql)", "dev", "PostgreSQL Global Development Group", "PostgreSQL",
          "Command-line client for PostgreSQL databases.",
          "none", "psql", [], "Install PostgreSQL from https://www.postgresql.org/download/", True, False, "medium", 120),
    _tool("sqlite", "SQLite 3 CLI", "dev", "SQLite project (D. Richard Hipp et al.)", "Public Domain",
          "Command-line shell for SQLite databases (elevyn itself uses the Python sqlite3 module).",
          "binary", "sqlite3", ["--version"], "Install the SQLite tools from https://sqlite.org/download.html", False, None, "medium", 120),
    _tool("redis", "Redis CLI", "dev", "Redis Ltd. / Redis contributors", "BSD-3-Clause / RSALv2",
          "Command-line client for Redis servers.",
          "binary", "redis-cli", ["--version"], "Install Redis (or use a container/WSL)", False, None, "medium", 120),
    # --------------------------------------------------------------- Testing
    _tool("pytest", "pytest", "testing", "pytest contributors", "MIT",
          "Python testing framework.",
          "binary", "pytest", ["--version"], "pip install pytest", False, None, "medium", 600),
    _tool("playwright", "Playwright", "testing", "Microsoft", "Apache-2.0",
          "Cross-browser end-to-end testing for web apps.",
          "binary", "playwright", ["--version"], "pip install playwright && playwright install", False, None, "medium", 900),
    _tool("vitest", "Vitest", "testing", "Vitest contributors (Vite team)", "MIT",
          "Vite-native unit testing framework for JS/TS.",
          "none", "", [], "Install per project: npm install -D vitest", False, False, "medium", 600),
    _tool("jest", "Jest", "testing", "Meta / Jest contributors", "MIT",
          "JavaScript testing framework.",
          "none", "", [], "Install per project: npm install -D jest", False, False, "medium", 600),
    _tool("newman", "Newman", "testing", "Postman", "Apache-2.0",
          "Command-line collection runner for Postman collections.",
          "none", "newman", [], "npm install -g newman", False, False, "medium", 600),
    _tool("coverage", "coverage.py", "testing", "Ned Batchelder / coverage.py contributors", "Apache-2.0",
          "Code-coverage measurement for Python.",
          "binary", "coverage", ["--version"], "pip install coverage", False, None, "low", 300),
    _tool("locust", "Locust", "testing", "Locust contributors", "MIT",
          "Developer-friendly load testing framework in Python.",
          "none", "locust", [], "pip install locust", True, False, "medium", 900),
    # ----------------------------------------------------------------- Cloud
    _tool("terraform", "Terraform", "cloud", "HashiCorp", "BUSL-1.1 / MPL-2.0 (older)",
          "Infrastructure-as-code provisioning tool.",
          "binary", "terraform", ["--version"], "Install Terraform from https://www.terraform.io/downloads", False, None, "high", 300),
    _tool("kubectl", "kubectl", "cloud", "Kubernetes project (CNCF)", "Apache-2.0",
          "Command-line client for Kubernetes clusters.",
          "binary", "kubectl", ["version", "--client"], "Install kubectl from https://kubernetes.io/docs/tasks/tools/", False, None, "high", 120),
    _tool("checkov", "Checkov", "cloud", "Bridgecrew (Prisma Cloud)", "Apache-2.0",
          "Static analysis for Terraform/Kubernetes/cloud configurations.",
          "binary", "checkov", ["--version"], "pip install checkov", False, None, "medium", 600),
    _tool("aws-cli", "AWS CLI", "cloud", "Amazon Web Services", "Apache-2.0",
          "Unified command-line interface for AWS services.",
          "none", "aws", [], "Install the AWS CLI from https://aws.amazon.com/cli/", True, False, "high", 120),
    _tool("azure-cli", "Azure CLI (az)", "cloud", "Microsoft", "MIT",
          "Command-line interface for Azure resources.",
          "none", "az", [], "Install the Azure CLI from https://learn.microsoft.com/cli/azure/install-azure-cli", True, False, "high", 120),
    _tool("gcloud", "Google Cloud CLI", "cloud", "Google LLC", "Apache-2.0",
          "Manage Google Cloud Platform resources from the command line.",
          "none", "gcloud", [], "Install gcloud from https://cloud.google.com/sdk/docs/install", True, False, "high", 120),
    # -------------------------------------------------------------------- AI
    _tool("ollama", "Ollama", "ai", "Ollama (ollama/ollama)", "MIT",
          "Run local large language models (see also the AI Providers page).",
          "binary", "ollama", ["--version"], "Install Ollama from https://ollama.com/download", False, None, "medium", 120),
    _tool("openai-compatible", "OpenAI-compatible providers", "ai", "OpenAI ecosystem", "Various",
          "Chat/completion APIs speaking the OpenAI wire format; managed via AI Providers, not a local binary.",
          "none", "", [], "Configure a provider on the AI Providers page", True, False, "medium", 180),
    _tool("gemini", "Google Gemini", "ai", "Google DeepMind", "Proprietary (API terms)",
          "Google Gemini models via API; managed via AI Providers.",
          "none", "", [], "Configure a Google provider on the AI Providers page", True, False, "medium", 180),
    _tool("openrouter", "OpenRouter", "ai", "OpenRouter, Inc.", "Proprietary (API terms)",
          "Unified API gateway to many LLMs; managed via AI Providers.",
          "none", "", [], "Configure an OpenRouter provider on the AI Providers page", True, False, "medium", 180),
    _tool("mcp-manager", "MCP Manager (internal)", "ai", "elevyn.log", "Internal",
          "elevyn.log Model Context Protocol server registry and tool-call audit.",
          "internal", "elevyn_mcp", [], "Built in: use the MCP page /api/mcp endpoints", False, False, "medium", 60),
    _tool("embedding", "Embedding service (internal)", "ai", "elevyn.log", "Internal",
          "Knowledge-chunk embedding status via elevyn.log's RAG pipeline (api/none providers are external).",
          "internal", "elevyn_embedding", [], "Built in: embeddings run through the Knowledge/RAG pipeline", False, False, "low", 60),
    # ------------------------------------------- Built-in elevyn capabilities
    _tool("dns-lookup", "DNS lookup", "network", "elevyn.log (system resolver)", "Internal",
          "Resolve a hostname to A/AAAA/CNAME addresses via the OS resolver.",
          "api", "", [], "Built in: no install needed", True, False, "low", 30),
    _tool("http-headers", "HTTP headers", "web", "elevyn.log (httpx)", "Internal",
          "Fetch a public URL and report status + selected response headers (SSRF-guarded).",
          "api", "", [], "Built in: no install needed", True, False, "low", 30),
    _tool("rdap-lookup", "RDAP lookup", "osint", "RDAP (rdap.org)", "Public RDAP service",
          "Registration records (handle, status, events, entities) for a domain or IP.",
          "api", "", [], "No install needed: uses the public RDAP service (rdap.org)", True, False, "low", 30),
    _tool("ct-lookup", "Certificate Transparency lookup", "osint", "Sectigo crt.sh", "Public CT log service",
          "Subdomain names seen in public CT logs for a domain.",
          "api", "", [], "No install needed: queries crt.sh", True, False, "low", 30),
    _tool("file-info", "File info", "utility", "elevyn.log", "Internal",
          "Metadata, hash and (for text) line count/sample for files inside approved workspace roots.",
          "internal", "elevyn_fileinfo", [], "Built in: paths must be inside TERMINAL_WORKSPACE_ROOTS", False, False, "low", 30),
    _tool("vpn-status", "VPN status", "utility", "elevyn.log (WireGuard)", "Internal",
          "Current WireGuard/VPN control-plane status from elevyn.log.",
          "internal", "elevyn_vpn", [], "Built in: see the VPN page", False, False, "low", 30),
]


def _skill(
    name: str,
    category: str,
    instructions: str,
    difficulty: str = "beginner",
    required_tools: Optional[List[str]] = None,
    permissions: Optional[List[str]] = None,
    risk: str = "low",
    workflow: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    return {
        "id": _slugify(name),
        "name": name,
        "category": category,
        "difficulty": difficulty,
        "version": "1.0.0",
        "description": f"{name} capability in elevyn.log.",
        "instructions": instructions,
        "required_tools": list(required_tools or []),
        "permissions": list(permissions or ["read"]),
        "risk": risk,
        "workflow": list(workflow or []),
    }


# ---------------------------------------------------------------------------
# Skills (100). Workflow is wired ONLY for the executable skills marked below;
# every other skill is guidance for an agent, not an automatic pipeline.
# ---------------------------------------------------------------------------

_WF_DNS = [{"tool": "dns-lookup", "input": "target"}]
_WF_RDAP = [{"tool": "rdap-lookup", "input": "target"}]
_WF_CT = [{"tool": "ct-lookup", "input": "target"}]
_WF_HEADERS = [{"tool": "http-headers", "input": "target"}]
_WF_FILE = [{"tool": "file-info", "input": "path"}]

SKILLS: List[Dict[str, Any]] = [
    # ------------------------------------------------------------- Foundation
    _skill("File Analysis", "foundation",
           "Inspect a file inside an approved workspace root: confirm its size, type, hash and (for text) line count and sample before drawing conclusions. Never guess contents you have not read.",
           "beginner", ["file-info"], ["read"], "low", _WF_FILE),
    _skill("Folder Analysis", "foundation",
           "List a folder inside an approved workspace root, note entry count and names, then drill into only the files relevant to the task.",
           "beginner", ["file-info"], ["read"]),
    _skill("Terminal Operations", "foundation",
           "Plan shell commands precisely, keep working directories inside approved workspace roots, and route every execution through the human approval gateway.",
           "beginner", ["git"], ["terminal"], "medium"),
    _skill("Python Scripting", "foundation",
           "Write small, focused Python scripts using only the standard library unless a project dependency exists; run them with python and report real output.",
           "beginner", ["python"], ["read", "terminal"], "medium"),
    _skill("PowerShell Scripting", "foundation",
           "Write defensive PowerShell (explicit paths, -LiteralPath where needed, no execution-policy bypass) and test on read-only commands first.",
           "beginner", [], ["read", "terminal"], "medium"),
    _skill("Git Operations", "foundation",
           "Use git status/diff/log to understand repository state before changing anything; never discard user work with destructive commands.",
           "beginner", ["git"], ["read", "terminal"], "medium"),
    _skill("HTTP Requests", "foundation",
           "Make only the requests the task requires, inspect status and headers before trusting a body, and never send credentials to untrusted hosts.",
           "beginner", ["curl", "http-headers"], ["network"], "low"),
    _skill("API Integration", "foundation",
           "Read the provider documentation, validate request/response shapes with real calls, and handle rate limits and error payloads explicitly.",
           "intermediate", ["curl"], ["network"], "medium"),
    _skill("JSON Processing", "foundation",
           "Parse JSON structurally (never with regex or string slicing), validate required keys, and preserve unknown fields instead of dropping them.",
           "beginner", ["python"], ["read"]),
    _skill("CSV Processing", "foundation",
           "Use a real CSV parser, detect the delimiter and encoding from the data, and report row counts and malformed rows instead of silently skipping them.",
           "beginner", ["python"], ["read"]),
    _skill("XML Processing", "foundation",
           "Parse XML with a safe parser (no external entities/DTD), and state the root element and namespaces you actually found.",
           "beginner", ["python"], ["read"]),
    _skill("Log Analysis", "foundation",
           "Read a log file's size, line count and sample lines, then search for error patterns, timestamps and recurring failures with evidence.",
           "beginner", ["file-info"], ["read"], "low", _WF_FILE),
    _skill("Documentation Research", "foundation",
           "Ground answers in fetched documentation: quote the relevant section, name the source, and say when documentation is missing or stale.",
           "beginner", [], ["network"]),
    _skill("Error Diagnosis", "foundation",
           "Reproduce the failure first, read the exact error and stack trace, form one hypothesis at a time, and verify the fix against the original reproduction.",
           "intermediate", [], ["read", "terminal"]),
    _skill("Process Monitoring", "foundation",
           "Identify processes by name and PID, check their state and resource use, and never kill a process you cannot positively identify.",
           "intermediate", [], ["read"]),
    _skill("Database Querying", "foundation",
           "Run read-only SELECT queries against the SQLite database (or psql where configured), explain the schema you used, and never modify data without approval.",
           "beginner", ["sqlite", "postgresql"], ["read"], "medium"),
    # ------------------------------------------------------------------- OSINT
    _skill("Domain Intelligence", "osint",
           "Look up registration (RDAP) data for the domain and summarise registrar, status and key dates; treat a failed lookup as unknown, not as a negative finding.",
           "intermediate", ["rdap-lookup"], ["network"], "low", _WF_RDAP),
    _skill("Passive Reconnaissance", "osint",
           "Collect only public-source data (DNS, CT logs, RDAP, search-indexed pages) and label every fact with its source and collection time.",
           "intermediate", ["dnsx", "subfinder", "ct-lookup"], ["network"], "medium"),
    _skill("DNS Intelligence", "osint",
           "Resolve the target host and report the concrete addresses returned by the resolver; distinguish NXDOMAIN/no-data from a transient failure.",
           "intermediate", ["dns-lookup"], ["network"], "low", _WF_DNS),
    _skill("Subdomain Discovery", "osint",
           "Enumerate subdomains from Certificate Transparency logs (and subfinder in the artex image when available), deduplicate, and cap/report the count honestly.",
           "intermediate", ["ct-lookup", "subfinder"], ["network"], "medium", _WF_CT),
    _skill("IP Intelligence", "osint",
           "Resolve the host, then look up RDAP network data for the resulting IP to identify the allocating organisation and status.",
           "intermediate", ["rdap-lookup", "dns-lookup"], ["network"], "low", _WF_RDAP),
    _skill("ASN Intelligence", "osint",
           "Identify the autonomous system announcing an IP/prefix and note the organisation and registration range from RDAP/range data.",
           "advanced", ["rdap-lookup"], ["network"], "low"),
    _skill("Certificate Intelligence", "osint",
           "Query Certificate Transparency logs for the domain and list the unique hostnames seen; a missing entry is absence of evidence, not proof of absence.",
           "intermediate", ["ct-lookup"], ["network"], "low", _WF_CT),
    _skill("Technology Fingerprinting", "osint",
           "Fetch the target's public response headers and note server, framework and content fingerprints; corroborate with page content before asserting a technology.",
           "intermediate", ["http-headers"], ["network"], "low", _WF_HEADERS),
    _skill("Repository Intelligence", "osint",
           "Inspect a public repository's README, license, recent commits and dependency files before trusting or reusing its code.",
           "intermediate", ["gh", "git"], ["network"]),
    _skill("Historical Website Analysis", "osint",
           "Use web archives (for example the Wayback Machine CDX API) to see how a site changed over time, and date every observation.",
           "advanced", ["curl"], ["network"]),
    _skill("Document Metadata Analysis", "osint",
           "Read a document's size, type, hash and text sample inside the workspace (and ExifTool metadata where available) before attributing authorship or dates.",
           "intermediate", ["file-info", "exiftool"], ["read"], "low", _WF_FILE),
    _skill("Threat Intelligence Enrichment", "osint",
           "Enrich an IOC through the configured elevyn threat-intelligence providers and record which provider produced each verdict and when.",
           "advanced", ["virustotal", "abuseipdb", "otx"], ["network"], "medium"),
    _skill("IOC Correlation", "osint",
           "Correlate indicators (domains, IPs, hashes, certificates) into clusters, showing the shared evidence that links each pair.",
           "advanced", [], ["network", "read"]),
    _skill("Entity Relationship Mapping", "osint",
           "Build an entity graph (domains, IPs, certificates, organisations) only from observed evidence, and mark inferred edges as inferred.",
           "advanced", [], ["read", "network"]),
    _skill("Evidence Verification", "osint",
           "Re-run each key lookup, compare timestamps/hashes, and downgrade or retract any claim that cannot be reproduced.",
           "intermediate", [], ["read", "network"]),
    _skill("Intelligence Report Generation", "osint",
           "Write the report from collected evidence only: findings, sources, confidence, gaps and exact reproduction steps; never fill gaps with guesses.",
           "intermediate", [], ["read"]),
    # ----------------------------------------------------------------- Network
    _skill("Network Inventory", "network",
           "Inventory hosts and services you are authorised to inspect (DNS, ARP/routing tables, approved scans) and record last-seen times.",
           "intermediate", ["nmap", "ping", "nslookup"], ["network", "terminal"], "high"),
    _skill("DNS Troubleshooting", "network",
           "Work from the resolver outward: check local resolution, then authoritative answers, then TTL/negative-caching effects before proposing a fix.",
           "intermediate", ["nslookup", "dig", "dns-lookup"], ["network"]),
    _skill("Packet Analysis", "network",
           "Open captures in Wireshark/tshark only for traffic you are authorised to inspect; summarise protocol counts and anomalies with timestamps.",
           "advanced", ["wireshark", "tcpdump"], ["read"], "high"),
    _skill("Network Traffic Analysis", "network",
           "Baseline normal traffic volume and destinations first, then flag deviations with packet/log evidence rather than intuition.",
           "advanced", ["wireshark", "zeek", "suricata"], ["read"], "high"),
    _skill("TLS Diagnostics", "network",
           "Check protocol/certificate negotiation, expiry and chain validity for a host, and separate handshake failures from application errors.",
           "intermediate", ["curl", "testssl"], ["network"]),
    _skill("Network Log Analysis", "network",
           "Parse firewall/proxy/DNS logs by timestamp and source, then correlate repeated denied or anomalous flows.",
           "advanced", [], ["read"]),
    _skill("Firewall Configuration Review", "network",
           "Review exported firewall rules for overly broad allows, shadowed rules and missing deny logging; change nothing without approval.",
           "advanced", ["suricata"], ["read", "terminal"], "high"),
    # ------------------------------------------------------------ Web Security
    _skill("Security Header Analysis", "web-security",
           "Fetch the public response headers and assess CSP, HSTS, X-Content-Type-Options, Referrer-Policy and frame protections with severity notes.",
           "intermediate", ["http-headers"], ["network"], "low", _WF_HEADERS),
    _skill("TLS Configuration Analysis", "web-security",
           "Assess TLS versions, ciphers and certificate details for the hostname and report deprecated settings explicitly.",
           "intermediate", ["testssl", "curl"], ["network"]),
    _skill("Web Technology Assessment", "web-security",
           "Fingerprint server/framework technologies from headers and page assets, then map each to known end-of-life or vulnerable versions only with a cited source.",
           "intermediate", ["http-headers", "whatweb"], ["network"]),
    _skill("OWASP Configuration Review", "web-security",
           "Review a web config against the OWASP cheat-sheet controls relevant to the observed stack, reporting each gap with evidence.",
           "advanced", [], ["read", "network"]),
    _skill("API Security Review", "web-security",
           "Review an API's authentication, authorisation, rate limiting and error handling from its specification and observed responses.",
           "advanced", ["curl", "http-headers"], ["network"], "medium"),
    _skill("Cookie Security Review", "web-security",
           "Inspect Set-Cookie attributes (Secure, HttpOnly, SameSite, expiry) from real responses and flag session cookies missing protections by name only (never values).",
           "intermediate", ["http-headers", "curl"], ["network"]),
    _skill("CORS Configuration Review", "web-security",
           "Test Access-Control-Allow-Origin/Methods behaviour with and without Origin headers, and flag wildcard-plus-credentials combinations.",
           "intermediate", ["curl"], ["network"], "medium"),
    _skill("Dependency Risk Assessment", "web-security",
           "Inventory front-end/back-end dependencies and known advisories (npm audit / pip-audit where available) with exact versions.",
           "intermediate", ["npm-audit", "pip-audit"], ["read", "network"]),
    _skill("Authorized Web Assessment", "web-security",
           "Only test systems the user owns or is authorised to test: confirm scope first, stay passive by default, and stop at the first sign of impact.",
           "expert", ["zap", "nikto", "nuclei"], ["network", "terminal"], "critical"),
    # ------------------------------------------------------------ Code Security
    _skill("Static Code Analysis", "code-security",
           "Run the installed SAST tools (semgrep/bandit/ruff/eslint) read-only over the target and report only findings the tools actually produced.",
           "intermediate", ["semgrep", "bandit", "ruff", "eslint"], ["read", "terminal"]),
    _skill("Secret Exposure Detection", "code-security",
           "Run gitleaks (and manual review of config/env handling) to find committed secrets; report locations and types, never the secret values.",
           "intermediate", ["gitleaks"], ["read", "terminal"], "medium"),
    _skill("Dependency Vulnerability Audit", "code-security",
           "Run pip-audit/npm audit (network tools need approval) and list advisories with fixed versions; do not upgrade anything automatically.",
           "intermediate", ["pip-audit", "npm-audit"], ["read", "network", "terminal"], "medium"),
    _skill("Secure Code Review", "code-security",
           "Review code change-by-change for injection, authz, crypto and input-validation flaws, citing file and line for every claim.",
           "advanced", ["semgrep"], ["read"]),
    _skill("Python Security Audit", "code-security",
           "Combine Bandit output with manual review of eval/exec, subprocess, pickle, SQL construction and deserialisation paths.",
           "advanced", ["bandit", "semgrep"], ["read", "terminal"]),
    _skill("JavaScript Security Audit", "code-security",
           "Review JS/TS for XSS sinks (innerHTML, dangerouslySetInnerHTML), prototype pollution and unsafe redirects, corroborated by ESLint where useful.",
           "advanced", ["eslint", "semgrep"], ["read"]),
    _skill("Infrastructure Configuration Audit", "code-security",
           "Audit Terraform/Kubernetes/CI configs with Checkov (and manual review) for public exposure, privileged containers and missing limits.",
           "advanced", ["checkov", "terraform"], ["read", "terminal"], "medium"),
    _skill("Container Security Review", "code-security",
           "Review Dockerfiles and image contents (Trivy where available) for base-image CVEs, root users, embedded secrets and unnecessary packages.",
           "advanced", ["trivy", "docker"], ["read", "terminal"], "medium"),
    _skill("Authentication Review", "code-security",
           "Trace login/session/token flows end-to-end: storage, expiry, rotation, brute-force protection and error-message leakage.",
           "expert", [], ["read"], "high"),
    _skill("Authorization Review", "code-security",
           "Verify every endpoint enforces server-side authorisation (not just UI hiding), checking object-level access per role with concrete examples.",
           "expert", [], ["read"], "high"),
    # ------------------------------------------------------------ Development
    _skill("Codebase Understanding", "development",
           "Map the entry points, module boundaries and data flow from real files before proposing changes; cite paths for each structural claim.",
           "intermediate", ["git"], ["read"]),
    _skill("Code Generation", "development",
           "Generate the smallest change that satisfies the request, matching existing style, and verify it compiles/runs before claiming success.",
           "intermediate", ["python", "node"], ["read", "terminal"]),
    _skill("Code Refactoring", "development",
           "Refactor in small behaviour-preserving steps, running the existing test suite after each step and stopping when tests regress.",
           "intermediate", ["pytest", "git"], ["read", "terminal"], "medium"),
    _skill("Bug Diagnosis", "development",
           "Reproduce with the smallest failing case, inspect logs/diffs, and fix the root cause rather than the symptom; add a regression test.",
           "intermediate", ["pytest"], ["read", "terminal"]),
    _skill("Automated Test Generation", "development",
           "Generate tests from the actual behaviour of the code under test (edge cases and error paths), then run them to prove they pass/fail as intended.",
           "intermediate", ["pytest", "playwright", "vitest", "jest"], ["read", "terminal"]),
    _skill("Test Execution", "development",
           "Run the project's real test command (pytest/npm test), report pass/fail counts verbatim, and never claim green without output.",
           "beginner", ["pytest", "npm", "node"], ["terminal"]),
    _skill("Code Review", "development",
           "Review for correctness first, then security, then readability; separate blocking defects from suggestions and cite lines.",
           "intermediate", ["git"], ["read"]),
    _skill("Database Optimization Review", "development",
           "Explain query plans and index usage from EXPLAIN output before suggesting schema changes; measure, do not guess.",
           "advanced", ["sqlite", "postgresql"], ["read"]),
    _skill("API Documentation Generation", "development",
           "Document endpoints from the real route definitions (paths, methods, request/response models), never from assumed behaviour.",
           "intermediate", [], ["read"]),
    _skill("Performance Profiling", "development",
           "Profile with a real profiler (py-spy/cProfile, browser timings) and report hotspots with numbers before optimising.",
           "advanced", ["python"], ["read", "terminal"]),
    _skill("Git Diff Review", "development",
           "Read the full diff (not just the summary), check for unrelated changes, debug leftovers and accidental secret exposure.",
           "beginner", ["git"], ["read"]),
    _skill("Architecture Analysis", "development",
           "Describe components, trust boundaries and data stores from the code and deployment files, labelling assumptions explicitly.",
           "advanced", [], ["read"]),
    _skill("Regression Testing", "development",
           "Re-run the tests that cover previously fixed bugs plus the broader suite, and diff the failure list against the pre-change baseline.",
           "intermediate", ["pytest"], ["terminal"]),
    _skill("Frontend Debugging", "development",
           "Reproduce in a browser/Playwright, inspect console/network errors and component state, and fix the smallest responsible component.",
           "intermediate", ["playwright", "node"], ["read", "terminal"]),
    _skill("Backend Debugging", "development",
           "Trace a backend failure from the HTTP error through logs to the exact handler, fixing and re-testing the original reproduction.",
           "intermediate", ["pytest", "curl"], ["read", "terminal"]),
    # ------------------------------------------------------- Threat / Forensics
    _skill("IOC Enrichment", "threat-forensics",
           "Enrich each IOC (hash, IP, domain, URL) through configured providers and record verdict, confidence and source per indicator.",
           "advanced", ["virustotal", "abuseipdb", "otx", "urlscan"], ["network"], "medium"),
    _skill("YARA Rule Analysis", "threat-forensics",
           "Read YARA rules for coverage and false-positive risks, then test them against known benign/malicious samples before trusting matches.",
           "advanced", ["yara"], ["read", "terminal"]),
    _skill("Sigma Rule Analysis", "threat-forensics",
           "Review Sigma rules for log-source match, field mapping and detection logic, noting which SIEM fields each rule depends on.",
           "advanced", ["sigma"], ["read"]),
    _skill("File Metadata Analysis", "threat-forensics",
           "Record size, hash, type and timestamps for evidence files (ExifTool/file where available) and preserve originals read-only.",
           "intermediate", ["exiftool", "file", "file-info"], ["read"], "medium"),
    _skill("Timeline Reconstruction", "threat-forensics",
           "Build a chronological timeline only from timestamped evidence (logs, metadata, filesystem times), flagging clock-skew uncertainty.",
           "advanced", [], ["read"], "medium"),
    _skill("Log Correlation", "threat-forensics",
           "Correlate the same event across logs by timestamp, host and identifiers, showing the matching fields for each link.",
           "advanced", [], ["read"], "medium"),
    _skill("Incident Report Generation", "threat-forensics",
           "Report scope, timeline, affected assets, evidence hashes and containment steps from collected artefacts only.",
           "advanced", [], ["read"]),
    _skill("Malware Static Triage", "threat-forensics",
           "Statically triage a sample (hash, strings, imports, capa/FLOSS where available) in isolation; never execute unknown samples on the host.",
           "expert", ["strings", "capa", "floss", "yara"], ["read", "terminal"], "critical"),
    _skill("Suspicious File Triage", "threat-forensics",
           "Hash and fingerprint the file, read metadata/strings safely, and classify confidence before recommending detonation in a sandbox.",
           "advanced", ["file-info", "exiftool", "strings"], ["read"], "high"),
    _skill("Digital Evidence Organization", "threat-forensics",
           "Catalogue evidence with hashes and chain-of-custody notes, working only on copies and never altering originals.",
           "intermediate", ["file-info"], ["read"], "medium"),
    # ------------------------------------------------------------ Advanced AI
    _skill("Root Cause Analysis", "advanced-ai",
           "Use a 5-whys/causal chain from verified evidence to the originating defect, and state what would falsify the conclusion.",
           "expert", [], ["read"]),
    _skill("Cross-Source Correlation", "advanced-ai",
           "Join evidence from at least two independent sources and report agreements and contradictions separately.",
           "expert", [], ["read", "network"]),
    _skill("False Positive Analysis", "advanced-ai",
           "Re-examine flagged findings against benign explanations and scanner limitations, downgrading with written reasons.",
           "advanced", [], ["read"]),
    _skill("Intelligence Gap Analysis", "advanced-ai",
           "List what was asked, what the evidence actually shows, and the specific missing sources needed to close each gap.",
           "advanced", [], ["read", "network"]),
    _skill("Vulnerability Triage", "advanced-ai",
           "Rank confirmed vulnerabilities by exploitability, exposure and asset value, separating scanner noise from verified issues.",
           "advanced", ["nuclei", "trivy"], ["read", "network"], "high"),
    _skill("Multi-Agent Task Planning", "advanced-ai",
           "Decompose a goal into independently verifiable subtasks with owners, inputs and approval points before any agent starts.",
           "expert", [], ["read"]),
    _skill("Workflow Generation", "advanced-ai",
           "Generate workflows only from catalogue skills/tools that exist, wiring each step to a real tool id and input name.",
           "expert", [], ["read"]),
    _skill("Autonomous Investigation Planning", "advanced-ai",
           "Plan an investigation as a decision tree (question -> lookup -> branch) with stop conditions and an evidence budget.",
           "expert", [], ["read", "network"]),
    _skill("Evidence-Based Reasoning", "advanced-ai",
           "Attach a source citation to every factual claim and label inference, assumption and unknown separately from observation.",
           "advanced", [], ["read"]),
    _skill("Technical Report Generation", "advanced-ai",
           "Write reports structured as summary, method, evidence, findings, remediation and limitations, generated from tool outputs verbatim.",
           "advanced", [], ["read"]),
    _skill("Controlled Code Improvement", "advanced-ai",
           "Propose one bounded code improvement at a time, gated by tests and human approval, with a rollback path.",
           "expert", ["git", "pytest"], ["read", "terminal"], "high"),
    _skill("Security Remediation Planning", "advanced-ai",
           "Sequence fixes by risk and dependency, with verification steps and owners, never auto-applying security changes.",
           "expert", [], ["read"], "high"),
    _skill("Result Verification", "advanced-ai",
           "Independently re-run the checks behind a claimed result and compare outputs before accepting it.",
           "advanced", [], ["read", "terminal"]),
    _skill("Model Selection", "advanced-ai",
           "Choose the smallest configured model that meets the task's quality/latency needs and state the trade-off made.",
           "advanced", ["ollama", "openai-compatible", "gemini", "openrouter"], ["read"]),
    _skill("Tool Selection", "advanced-ai",
           "Pick tools from the capability catalogue by verified health_status, preferring built-in api/internal tools over missing binaries.",
           "advanced", [], ["read"]),
    _skill("Task Decomposition", "advanced-ai",
           "Break work into small steps each with one verb, one artefact and a checkable completion condition.",
           "advanced", [], ["read"]),
    _skill("Multi-Step Workflow Execution", "advanced-ai",
           "Execute wired skill workflows step-by-step, stopping on the first failed step and reporting partial results honestly.",
           "expert", [], ["network", "read", "terminal"], "medium"),
]


# ---------------------------------------------------------------------------
# Metadata enrichment (schema v23)
#
# Every tool and skill carries permissions, input/output JSON Schemas, docs
# and an honest test_status. These are derived from the adapter/workflow
# definitions above so the catalogue stays a single source of truth.
# ---------------------------------------------------------------------------

def _empty_input_schema(description: str = "") -> dict:
    schema = {"type": "object", "properties": {}, "additionalProperties": False}
    if description:
        schema["description"] = description
    return schema


def _tool_schemas(tool: dict) -> tuple[dict, dict]:
    tool_id = tool["id"]
    adapter = tool["adapter_kind"]
    if adapter in ("binary", "docker_artex"):
        input_schema = {
            "type": "object",
            "properties": {
                "args": {
                    "type": "array",
                    "items": {"type": "string", "maxLength": 500},
                    "description": (
                        "Optional CLI arguments passed with shell=False. Shell "
                        "metacharacters are rejected. Defaults to the version probe."
                    ),
                }
            },
            "additionalProperties": False,
        }
        output_schema = {
            "type": "string",
            "description": "Combined stdout/stderr output (truncated to 200,000 chars).",
        }
        return input_schema, output_schema
    if tool_id == "dns-lookup":
        return (
            {
                "type": "object",
                "properties": {
                    "host": {
                        "type": "string",
                        "description": "Hostname or IP address to resolve via the OS resolver.",
                    }
                },
                "required": ["host"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "host": {"type": "string"},
                    "addresses": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "family": {"type": "string"},
                                "type": {"type": "string"},
                                "addr": {"type": "string"},
                            },
                        },
                    },
                },
                "required": ["host", "addresses"],
            },
        )
    if tool_id == "http-headers":
        return (
            {
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "Public http(s) URL; private/loopback targets are blocked.",
                    }
                },
                "required": ["url"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "url": {"type": "string"},
                    "status": {"type": "integer"},
                    "headers": {"type": "object"},
                    "final_url": {"type": "string"},
                    "set_cookie_names": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["url", "status", "headers", "final_url"],
            },
        )
    if tool_id in ("rdap-lookup", "whois-rdap"):
        return (
            {
                "type": "object",
                "properties": {
                    "domain": {
                        "type": "string",
                        "description": "Domain name or IP address to look up via RDAP.",
                    }
                },
                "required": ["domain"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "kind": {"type": "string", "enum": ["domain", "ip"]},
                    "handle": {"type": ["string", "null"]},
                    "objectClassName": {"type": ["string", "null"]},
                    "status": {"type": "array", "items": {"type": "string"}},
                    "events": {"type": "array", "items": {"type": "object"}},
                    "entities": {"type": "array", "items": {"type": "object"}},
                    "nameservers": {"type": "array", "items": {"type": "string"}},
                    "country": {"type": ["string", "null"]},
                    "name": {"type": ["string", "null"]},
                    "source_url": {"type": ["string", "null"]},
                },
                "required": ["query", "kind"],
            },
        )
    if tool_id in ("ct-lookup", "crtsh"):
        return (
            {
                "type": "object",
                "properties": {
                    "domain": {
                        "type": "string",
                        "description": "Domain name to search in Certificate Transparency logs.",
                    }
                },
                "required": ["domain"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "domain": {"type": "string"},
                    "certificate_count": {"type": "integer"},
                    "count": {"type": "integer"},
                    "names": {"type": "array", "items": {"type": "string"}},
                    "truncated": {"type": "boolean"},
                },
                "required": ["domain", "certificate_count", "count", "names"],
            },
        )
    if tool_id == "file-info":
        return (
            {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "File or folder path confined to configured workspace roots.",
                    }
                },
                "required": ["path"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "is_dir": {"type": "boolean"},
                    "size": {"type": "integer"},
                    "mime": {"type": "string"},
                    "sha256": {"type": "string"},
                    "line_count": {"type": "integer"},
                    "sample_lines": {"type": "array", "items": {"type": "string"}},
                    "entry_count": {"type": "integer"},
                    "entries": {"type": "array", "items": {"type": "object"}},
                    "truncated": {"type": "boolean"},
                },
                "required": ["path", "is_dir"],
            },
        )
    if tool_id == "vpn-status":
        return (
            _empty_input_schema(),
            {
                "type": "object",
                "description": "VPN control-plane status from the existing /api/vpn service.",
            },
        )
    if tool_id == "mcp-manager":
        return (
            _empty_input_schema(),
            {
                "type": "object",
                "properties": {
                    "total_servers": {"type": "integer"},
                    "enabled_servers": {"type": "integer"},
                    "endpoint": {"type": "string"},
                    "note": {"type": "string"},
                },
            },
        )
    if tool_id == "embedding":
        return (
            _empty_input_schema(),
            {
                "type": "object",
                "properties": {
                    "knowledge_chunks": {"type": "integer"},
                    "by_status": {"type": "object"},
                    "note": {"type": "string"},
                },
            },
        )
    return (
        _empty_input_schema(
            "No executable adapter is installed; this is a catalogue entry only."
        ),
        {
            "type": "object",
            "description": "Not executable until an adapter is implemented for this tool.",
        },
    )


def _tool_permissions(tool: dict) -> list[str]:
    adapter = tool["adapter_kind"]
    tool_id = tool["id"]
    if adapter == "binary":
        permissions = ["process:execute"]
        if tool["requires_network"]:
            permissions.append("network:outbound")
        if tool["requires_approval"]:
            permissions.append("approval:required")
        return permissions
    if adapter == "docker_artex":
        permissions = ["docker:run", "process:execute"]
        if tool["requires_network"]:
            permissions.append("network:outbound")
        if tool["requires_approval"]:
            permissions.append("approval:required")
        return permissions
    if adapter == "api":
        if tool_id == "dns-lookup":
            return ["network:dns"]
        return ["network:outbound"]
    if adapter == "internal":
        if tool_id == "file-info":
            return ["read:workspace"]
        if tool_id == "vpn-status":
            return ["read:vpn"]
        if tool_id == "mcp-manager":
            return ["read:mcp"]
        if tool_id == "embedding":
            return ["read:rag"]
        return ["internal:read"]
    return []


def _tool_test_status(tool: dict) -> str:
    adapter = tool["adapter_kind"]
    if adapter == "none":
        return "not_applicable"
    if tool["id"] in {
        "dns-lookup", "http-headers", "rdap-lookup", "ct-lookup", "file-info", "vpn-status",
    }:
        return "passed"
    # Binary/docker adapters share the generic approval-gated runner tested in
    # tests/test_capabilities.py; api/internal aliases have dedicated dispatch
    # but no per-tool automated test yet.
    return "partial"


def _enrich_catalogue() -> None:
    tool_timeouts = {tool["id"]: int(tool["timeout_seconds"]) for tool in TOOLS}
    for tool in TOOLS:
        input_schema, output_schema = _tool_schemas(tool)
        tool["permissions"] = _tool_permissions(tool)
        tool["input_schema"] = input_schema
        tool["output_schema"] = output_schema
        tool["test_status"] = _tool_test_status(tool)
        docs = [
            f"**{tool['name']}** — {tool['description']}",
            "",
            f"Adapter: `{tool['adapter_kind']}`"
            + (f" (binary `{tool['binary_name']}`)" if tool["binary_name"] else ""),
            f"Install: {tool['install_hint']}" if tool["install_hint"] else "",
            "Approval: human terminal approval required."
            if tool["requires_approval"]
            else "Approval: not required for this adapter.",
            f"Execute: `POST /api/capabilities/tools/{tool['id']}/execute`.",
            f"Test status: `{tool['test_status']}` (see docs/CAPABILITY_TEST_REPORT.md).",
        ]
        tool["docs"] = "\n".join(line for line in docs if line is not None).strip()

    skill_output = {
        "type": "object",
        "properties": {
            "steps": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "tool": {"type": "string"},
                        "input": {"type": "string"},
                        "status": {"type": "string"},
                        "output": {},
                        "error": {"type": "string"},
                    },
                },
            },
            "inputs": {"type": "object"},
            "result": {"type": "string", "enum": ["completed", "partial", "failed"]},
        },
        "required": ["steps", "inputs", "result"],
    }
    for skill in SKILLS:
        instructions = skill.get("instructions", "").strip()
        if skill.get("description", "").endswith("capability in elevyn.log."):
            first_sentence = instructions
            if ". " in first_sentence:
                first_sentence = first_sentence.split(". ", 1)[0].rstrip(".") + "."
            if len(first_sentence) > 180:
                first_sentence = first_sentence[:177].rstrip() + "..."
            skill["description"] = first_sentence or skill["name"]
        workflow = skill.get("workflow") or []
        if workflow:
            required_fields = []
            properties: dict = {}
            for step in workflow:
                field = step.get("input") or "target"
                if field not in properties:
                    required_fields.append(field)
                    properties[field] = {
                        "type": "string",
                        "description": (
                            "Path inside configured workspace roots."
                            if field == "path"
                            else "Target hostname, domain, IP or URL for the workflow step."
                        ),
                    }
            input_schema = {
                "type": "object",
                "properties": properties,
                "required": required_fields,
                "additionalProperties": False,
            }
            output_schema = skill_output
            step_timeouts = [
                tool_timeouts.get(step.get("tool"), 60) for step in workflow
            ]
            timeout_seconds = max(10, min(300, sum(step_timeouts) or 60))
            test_status = "passed" if skill["id"] == "dns-intelligence" else "partial"
            docs = (
                f"**{skill['name']}** — {instructions}\n\n"
                f"Required tools: {', '.join(skill.get('required_tools') or []) or 'none'}.\n"
                f"Execute: `POST /api/capabilities/skills/{skill['id']}/execute` with "
                f"`{{\"inputs\": {{{', '.join(repr(f) + ': \"...\"' for f in required_fields)}}}}}`.\n"
                f"Test status: `{test_status}` (see docs/CAPABILITY_TEST_REPORT.md)."
            )
        else:
            input_schema = _empty_input_schema(
                "Not executable yet: no workflow is wired to this skill. Execution "
                "returns HTTP 409 skill_not_wired."
            )
            output_schema = {
                "type": "object",
                "description": (
                    "No workflow output: this skill stays pending until tools are "
                    "wired in backend/app/services/capability_catalog.py."
                ),
            }
            timeout_seconds = 60
            test_status = "not_tested"
            docs = (
                f"**{skill['name']}** — {instructions}\n\n"
                f"Required tools: {', '.join(skill.get('required_tools') or []) or 'none'}.\n"
                "Status: registered but not wired (empty workflow). Manual agent-guided "
                "use of these instructions is not registry execution.\n"
                f"Test status: `{test_status}` (see docs/CAPABILITY_TEST_REPORT.md)."
            )
        skill["input_schema"] = input_schema
        skill["output_schema"] = output_schema
        skill["timeout_seconds"] = timeout_seconds
        skill["docs"] = docs
        skill["test_status"] = test_status


_enrich_catalogue()
