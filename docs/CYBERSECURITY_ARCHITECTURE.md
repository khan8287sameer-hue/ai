# Elevyn.Log Cybersecurity Ecosystem — Architecture

**Date:** 2026-12-28  
**Status:** Phase 1 — Foundation  
**Scope:** Local-first AI + Cybersecurity OS; backend on `127.0.0.1:8000`; no push/deploy.

---

## 1. Design Principles

- **Real data only:** No fabricated findings, scans, vulnerabilities, or threat maps. Every result must come from a real tool execution or persisted record.
- **Permission-controlled:** Every assessment requires an authorized scope, target definition, and explicit approval for destructive or network operations.
- **Auditable:** All tool executions, skill runs, and AI decisions are logged with full context.
- **Extensible:** New tools and skills can be added via plugin-style adapters without rewriting core code.
- **Isolated:** Tool execution is sandboxed where technically verified; application-level approval is distinct from OS-level isolation.
- **No automatic installation:** Tools are never installed without explicit user approval.

---

## 2. Module Architecture

### 2.1 Ten Cybersecurity Domains

| # | Domain | Purpose |
|---|--------|---------|
| A | Reconnaissance & Asset Discovery | Domain/subdomain, DNS, WHOIS/RDAP, IP intelligence, port/service discovery, tech fingerprinting, certificate analysis, attack surface inventory |
| B | Web Application Security | HTTP analysis, crawling, security headers, SSL/TLS, cookie/session/auth/access control, API testing, OWASP Top 10 |
| C | Vulnerability Assessment | CVE lookup, vulnerability scanning, dependency analysis, config audits, risk scoring, CVSS, verification, remediation, reporting |
| D | Network Security | Packet capture, protocol analysis, traffic inspection, firewall review, DNS security, topology visualization, service exposure, anomaly detection |
| E | Source Code Security | SAST, SCA, secret detection, dependency analysis, insecure pattern detection, SQLi/XSS risk, auth review, IaC scanning |
| F | Cloud & Infrastructure Security | Cloud config assessment, storage exposure, IAM analysis, container security, Docker image scanning, K8s assessment, IaC security, server hardening |
| G | OSINT & Threat Intelligence | Public domain intelligence, IP reputation, certificate transparency, breach intel, threat feeds, IOC enrichment, malware hash reputation, threat actor intel |
| H | Digital Forensics & IR | File metadata, hash calculation, log analysis, timeline reconstruction, Windows event logs, network evidence, IOC matching, incident workspace, evidence preservation |
| I | Malware Analysis | Static file analysis, format inspection, hash/signature analysis, strings extraction, PE metadata, suspicious imports, YARA scanning, sandbox architecture |
| J | Security Automation | Scheduled assessments, scan orchestration, automated reporting, finding deduplication, asset monitoring, vulnerability/remediation tracking |

### 2.2 Component Layers

```
┌─────────────────────────────────────────────────────────────┐
│  Frontend (Next.js 16) — Cybersecurity workspace           │
│  • Dashboard, Tool Registry, Skills Library, Assessments   │
│  • Findings, Threat Intel, Network Analysis, Reports       │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  AI Cybersecurity Orchestrator (local Ollama)              │
│  • Assessment planning, approval routing, finding analysis  │
│  • Deduplication, risk scoring, remediation, reporting     │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  Security Permission Model (backend)                        │
│  • Scope definitions, authorization records, rate limits   │
│  • Approval state, audit trail                              │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  Tool Registry & Execution Adapters (backend)               │
│  • Built-in, locally-installed, optional, custom tools     │
│  • PowerShell, Windows Sandbox, Docker, VM adapters        │
│  • Capability detection (real availability, not claimed)   │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  SQLite Schema v9 (cybersecurity tables)                    │
│  • Assessments, targets, scopes, findings, tools, skills   │
│  • Skill executions, tool executions, security scopes      │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Database Schema (v9)

### New tables:

| Table | Purpose |
|-------|---------|
| `cyber_assessments` | Authorized security assessments (scope, target, rate limits, approval state) |
| `cyber_assessment_scopes` | Individual scope rules within an assessment (target, excluded, permitted ops, network permission) |
| `cyber_findings` | Security findings from tool/skill execution (risk level, CVSS, remediation, deduplication key) |
| `cyber_tools` | Cybersecurity tool registry (category, version, installation status, OS compat, risk classification, network requirements) |
| `cyber_tool_executions` | Tool execution records (command, output, exit code, duration, tool adapter used) |
| `cyber_skills` | Cybersecurity skill library (objective, required tools, required permissions, input params, workflow, safety boundaries, validation criteria) |
| `cyber_skill_executions` | Skill execution records (assessment, status, outputs, findings generated) |
| `cyber_security_scopes` | Global security scope policies (default policy, lab authorization, external target rules) |
| `cyber_threat_intel` | Threat intelligence records (IOC, reputation, source, confidence, retrieval date) |
| `cyber_asset_inventory` | Discovered assets (domain, IP, service, technology, certificate, relationship) |

### Migration: `(9, "cybersecurity_ecosystem")`

---

## 4. Execution Model

```
User Request
    │
    ▼
AI Orchestrator (local Ollama)
    │  1. Parse intent + target + scope
    │  2. Select applicable skill
    │  3. Check tool availability
    │  4. Produce assessment plan
    ▼
Permission Check (Security Permission Model)
    │  5. Validate scope, rate limits, network permission
    │  6. Approval required? → Approval queue → Human decision
    ▼
Tool Execution Adapter (isolated where verified)
    │  7. Execute command in sandbox (PowerShell / Sandbox / Docker)
    │  8. Capture real output, exit code, duration
    ▼
Finding Analysis (deduplication, risk scoring, CVSS)
    │  9. Store findings, link to assessment
    ▼
Report Generation
```

---

## 5. Security Permission Model

### Default Policy (local-first, defensive only):

- **Local lab and user-owned assets only** — scanning external targets requires explicit authorization
- **Passive reconnaissance separated from active testing** — passive (WHOIS, DNS, certificate transparency) allowed by default; active (port scanning, vulnerability scanning) requires approval
- **Destructive testing disabled by default** — exploitation, credential theft, persistence, evasion, unauthorized access, data exfiltration are NEVER permitted
- **External targets require explicit authorization** — domain name entry is NOT proof of authorization
- **Rate limits and execution duration** enforced per assessment

### Approval states:
`pending` → `approved`/`rejected`/`expired`/`cancelled` → `executed`/`failed`

---

## 6. Execution Isolation (distinct from application approval)

| Level | Description | Verified? |
|-------|-------------|-----------|
| Application-level approval | Human approves command before execution | Yes (backend policy) |
| Windows Sandbox | Isolated desktop environment | Only if available on host |
| Docker containers | Containerized analysis tools | Only if Docker is installed |
| Linux VMs | Isolated VM analysis | Only if configured |
| Unrestricted PowerShell | Direct execution — NOT used for cyber tools | Never |

Application-level approval ≠ OS-level isolation. The frontend must never claim isolation that hasn't been technically verified.

---

## 7. Frontend Pages (`/cybersecurity`)

| Panel | Purpose | Real Data Source |
|-------|---------|------------------|
| Security Operations Overview | Assessment status, active findings, tool health | `/api/cybersecurity/*` |
| Asset Inventory | Discovered domains, IPs, services, technologies | `cyber_asset_inventory` |
| Assessment Sessions | Active/completed assessments with scopes | `cyber_assessments` |
| Tool Registry | Available cyber tools, installation status, categories | `cyber_tools` |
| Skills Library | Reusable security workflows | `cyber_skills` |
| Vulnerability Findings | Deduplicated findings with risk levels | `cyber_findings` |
| Threat Intelligence | IOCs, reputation, sources | `cyber_threat_intel` |
| Network Analysis | Topology, port/service exposure | Tool execution results |
| Security Reports | Generated assessment reports | Assessment + findings |
| Execution History | Tool/skill execution logs | `cyber_tool_executions`, `cyber_skill_executions` |
| Approval Queue | Pending authorization requests | `cyber_assessments` + approvals |
| Lab Configuration | Sandbox, Docker, VM availability | Capability detection |

---

## 8. Extensibility

- Plugin-style tool adapters (register new tool types without core changes)
- Custom skill definitions (user-created workflows)
- Version management for tools and skills
- Permission manifests (each tool declares required permissions)
- Input/output validation (JSON schemas per tool)
- Execution logs (every command, output, exit code)
- Integration tests (test each adapter independently)

---

## 9. Implementation Order

1. ✅ Schema v9 + Pydantic models + API routes (tool registry, permissions, assessments)
2. Tool capability detection service
3. Tool execution adapters (PowerShell, Sandbox, Docker)
4. Skill registry and workflow engine
5. AI cybersecurity orchestrator
6. Reconnaissance & asset inventory
7. Web & API security assessment
8. Vulnerability & source code security
9. Network & infrastructure analysis
10. OSINT & threat intelligence
11. Digital forensics & incident response
12. Malware static analysis
13. Security reporting & automation
14. Frontend cybersecurity workspace

---

## 10. Honest Limitations

- No tool is claimed as "installed" unless detected on the system
- No OS-level isolation is claimed unless technically verified (Windows Sandbox, Docker, VM)
- No exploitation, credential theft, persistence, evasion, or data exfiltration workflows
- No automatic scanning of arbitrary public targets
- No fabricated findings, threat maps, or security scores
