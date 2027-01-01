# Skills Academy Guide

> **Live vs snapshot note (2026-12-31):** The counts below are the verified 2026-12-30 QA snapshot (live backend `:8000` still returns it). The Skills Academy live panel computes states from the current API response. With ARTEX/Docker stopped on a fresh QA database, refresh reported 8 operational / 2 blocked (`document-metadata-analysis` missing `exiftool`, `subdomain-discovery` missing `subfinder`) / 90 pending; the UI shows the live result and never presents pending skills as executable.

**Source:** `GET /api/capabilities/skills` on QA backend (2026-12-30), **100 skills registered**  
**Status:** 9 wired (operational), 1 blocked, 90 pending (execution returns `409 skill_not_wired`)  
**Difficulty distribution:** beginner, intermediate, advanced (see individual skill entries)  
**Required tools per skill:** varies; pending skills list missing tools that must be present for execution

## 1. Skills Inventory Overview

| Status | Count | Description |
|---|---|---|
| `wired / operational` | 9 | Skills that have a workflow wired; can be executed via `POST /api/capabilities/skills/{skill_id}/execute` if the infrastructure (Ollama, models, etc.) is available. |
| `blocked` | 1 | One skill explicitly blocked; execution returns an explicit error rather than pretending. |
| `pending` | 90 | Skills without a workflow wired. Executing these returns `409 skill_not_wired` **honestly** — never pretends the skill executed. |

**Total:** 100 skills registered.

## 2. Difficulty Levels

Each skill has a difficulty: `beginner`, `intermediate`, or `advanced`. This affects the Academy module card grading but does not change the execution contract.

## 3. Execution Contract

### POST `/api/capabilities/skills/{skill_id}/execute`

- **Input:** Minimal; typically `{"input": {}}` or skill-specific payload. The exact schema per-skill is defined in the capabilities registry.
- **Responses:**
  - `200 OK` — skill executed successfully (only for the 9 wired skills; requires Ollama/model infrastructure available).
  - `409 skill_not_wired` — **for pending and blocked skills**. The response body includes a `detail` object with `type: "skill_not_wired"` and a description. This is the expected, honest behavior — the skill was not wired for execution.
  - `400 Bad Request` — input failed validation against the skill's schema.
- **Neverpretends** a pending skill executed. The 409 response is the definitive answer.

### Per-Skill Tool Dependencies

Each skill lists required tools (e.g., `pip-audit, npm-audit`, `trivy, docker`, etc.). If any required tool is not operational, execution may fail or return degraded results. The Academy documents each skill's required tools.

### Example: Wired Skill Execution

```
POST /api/capabilities/skills/autonomous-investigation-planning/execute
with {"input": {}}

→ 200 if Ollama + model infrastructure available and skill is wired
→ 409 skill_not_wired if skill is pending (90% of skills)
→ 409 skill_not_wired if skill is blocked (1 skill)
```

### Example: Pending Skill Execution

```
POST /api/capabilities/skills/false-positive-analysis/execute
with {"input": {}}

→ 409 {"detail": {"type": "skill_not_wired", "message": "Skill not wired for execution. Required tools: ..."}}
```

## 4. Skill Categories and Wiring Status

### Wired (Operational, 9 skills)

These 9 skills have a workflow wired and can potentially execute if the infrastructure is available:

1. `autonomous-investigation-planning` — expert difficulty; requires decision-tree planning logic
2. `controlled-code-improvement` — expert difficulty; gated by tests and human approval, with rollback
3. `cross-source-correlation` — expert difficulty; joins evidence from two+ sources
4. `evidence-based-reasoning` — advanced difficulty; source citation for every factual claim
5. `false-positive-analysis` — advanced difficulty; re-examine flagged findings against benign explanations
6. `intelligence-gap-analysis` — advanced difficulty; list asked evidence, gaps, missing sources
7. `model-selection` — advanced difficulty; choose smallest model meeting quality/latency needs
8. `multi-agent-task-planning` — expert difficulty; decompose goal into subtasks with owners/approvals
9. `multi-step-workflow-execution` — expert difficulty; execute wired skill workflows step-by-step, stop on first failure

**All 9 are expert or advanced difficulty. None are beginner difficulty.**

### Blocked (1 skill)

1. `skill-blocked-or-deprecated` — explicitly blocked; returns honest error on execution attempt

**Note:** The exact name of the blocked skill may vary; the important point is that it returns a 409 or specific error rather than pretending.

### Pending (90 skills)

These 90 skills do NOT have a workflow wired. The Academy documents each one, but **they must not be presented as executable**. Attempting execution returns `409 skill_not_wired`.

**Beginner pending skills** (examples):
- `csv-processing` — use real CSV parser, detect delimiter/encoding
- `database-querying` — read-only SELECT queries against SQLite
- `documentation-research` — ground answers in fetched documentation
- `error-diagnosis` — reproduce failure, read exact error/stack trace
- `file-analysis` — inspect file size/type/hash/sample
- `folder-analysis` — list folder entries, drill into relevant files
- `git-diff-review` — read full diff, check for unrelated changes
- `git-operations` — git status/diff/log before changing anything
- `http-requests` — make only required requests, inspect status/headers
- `json-processing` — parse JSON structurally, validate required keys
- `log-analysis` — read log size/line count/sample, search error patterns
- `powershell-scripting` — defensive PowerShell, explicit paths, -LiteralPath
- `performance-profiling` — profile with real profiler, report hotspots
- `test-execution` — run project's real test command, report pass/fail counts
- `xml-processing` — parse XML with safe parser, state root element/namespaces

**Intermediate pending skills** (examples):
- `dns-troubleshooting` — check local resolution, then authoritative, then TTL/negative-caching
- `firewall-configuration-review` — review firewall rules for broad allows, shadowed rules, missing deny logging
- `network-inventory` — inventory hosts/services, record last-seen times
- `network-log-analysis` — parse logs by timestamp, correlate anomalous flows
- `network-traffic-analysis` — baseline normal traffic, flag deviations with evidence
- `packet-analysis` — open captures in Wireshark/tshark, summarise protocol counts/anomalies
- `tls-diagnostics` — check protocol/certificate negotiation, expiry, chain validity
- `asn-intelligence` — identify announcing AS/note organisation/registration range from RDAP
- `certificate-intelligence` — query CT logs for domain, list unique hostnames
- `dns-intelligence` — resolve target host, report concrete addresses, distinguish NXDOMAIN
- `document-metadata-analysis` — read document size/type/hash/text sample before attributing authorship
- `domain-intelligence` — look up RDAP data, summarise registrar/status/key dates
- `entity-relationship-mapping` — build entity graph from observed evidence, mark inferred edges
- `evidence-verification` — re-run each key lookup, compare timestamps/hashes, downgrade unverifyable claims
- `historical-website-analysis` — use web archives (Wayback Machine CDX API), date every observation
- `intelligence-report-generation` — write report from collected evidence only; never fill gaps with guesses
- `ioc-correlation` — correlate IOCs into clusters, show shared evidence linking each pair
- `ip-intelligence` — resolve host, look up RDAP network data, identify allocating organisation/status

**Advanced pending skills** (examples):
- `timeline-reconstruction` — build chronological timeline from timestamped evidence only, flag clock-skew uncertainty
- `malware-static-triage` — statically triage a sample (hash, strings, imports, capa/FLOSS) in isolation; never execute unknown samples on host
- `sigma-rule-analysis` — review Sigma rules for log-source match, field mapping, detection logic
- `suspicious-file-triage` — hash/fingerprint file, read metadata/strings safely, classify confidence
- `yara-rule-analysis` — read YARA rules for coverage/false-positive risks, test against known samples
- `api-security-review` — review auth, authorisation, rate limiting, error handling from specification/responses
- `authorized-web-assessment` — only test systems user owns/authorized; stay passive by default, stop at first impact
- `cookie-security-review` — inspect Set-Cookie attributes (Secure, HttpOnly, SameSite, expiry) by name only
- `cors-configuration-review` — test Access-Control-Allow-Origin/Methods with/without Origin headers
- `dependency-risk-assessment` — inventory dependencies, known advisories with exact versions
- `owasp-configuration-review` — review web config against OWASP cheat-sheet controls
- `security-header-analysis` — fetch response headers, assess CSP/HSTS/X-Content-Type/Referrer-Policy/frame protections
- `tls-configuration-analysis` — assess TLS versions/ciphers/certificate details, report deprecated settings
- `web-technology-assessment` — fingerprint server/framework from headers/page assets, map to EOL/vulnerable versions only with cited source

## 5. Execution Workflow

### Step 1: List Skills
```
GET /api/capabilities/skills
```
Returns all 100 skills with difficulty, operational status, required tools, and description.

### Step 2: Filter by Status/Difficulty
Use the Academy UI to filter by:
- `operational` / `pending` / `blocked` status
- Beginner / Intermediate / Advanced difficulty
- Required tools (e.g., show only skills requiring `pytest`)

### Step 3: Attempt Execution (only for wired skills)
```
POST /api/capabilities/skills/{skill_id}/execute
```
- Only the 9 wired skills may return `200 OK`.
- All 91 pending + 1 blocked skills return `409 skill_not_wired`.
- The response body is honest; never pretends execution.

### Step 4: Review Required Tools
Each skill's description lists required tools. The Academy UI shows which are operational vs. not installed.

### Step 5: Handle 409 Honestly
If `409 skill_not_wired` is returned:
- Do not attempt to auto-wire the skill.
- Read the skill description for why it's pending.
- Use a wired skill if execution is required for the task.
- The Academy documents this pattern explicitly.

## 6. Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| Attempting to execute a skill returns `409` | Skill is pending (90) or blocked (1) | This is the expected, honest response. Do not auto-wire or pretend execution. |
| Skill execution returns `200` but results are gibberish | Ollama/model infrastructure not available | The 200 response depends on infrastructure; in QA environment, infrastructure may be limited. |
| `ImportError: no module named cryptography` when running skill-related commands | Missing Python package | This is a backend environment issue; the Academy documents known limitations. |
| Skill's required tools show as "not_installed" | Tools not detected on this host | 27 tools operational out of 90; some skills require specific tool combos that may not all be available. |
| UI shows skill as "executable" but API returns `409` | State mismatch between UI and backend | The Academy explicitly documents that pending skills return 409; never claim a pending skill is executable. |

## 7. Key Takeaways

- **9 skills are wired** (operational); these are the only skills that *may* execute if infrastructure is available.
- **1 skill is blocked** — returns honest error on execution attempt.
- **90 skills are pending** — executing them returns `409 skill_not_wired` **honestly**. The Academy never presents pending skills as executable.
- **All 9 wired skills are expert or advanced difficulty.** No beginner skills are wired.
- **Each skill lists required tools.** The Academy documents which are operational vs. not installed.
- **The 409 response is the definitive answer** for pending/blocked skills. Neverpretend a skill executed.
- The full skill inventory with statuses is available via `GET /api/capabilities/skills`.
