# Skill Execution Matrix — Operational vs Blocked vs Pending

**Date:** 2026-12-30 · **Schema:** v23 `capability_skills` / `capability_executions` (`backend/app/db/schema.py`); seed data `SKILLS` in `backend/app/services/capability_catalog.py`.

**Current totals:** 100 skills — **10 workflow-wired**, of which **9 are executable now** and **1 is wired but blocked** (`document-metadata-analysis`, missing `exiftool`); **90 pending** with an empty workflow.

A skill is executable only when it has a non-empty workflow **and** every declared `required_tools` entry plus every workflow step tool is `operational`. Wired skills with a missing required dependency fail closed with HTTP 409 `missing_tools` and record the failed attempt in `capability_executions`. Pending skills fail closed with HTTP 409 `skill_not_wired` and also record the failed attempt. Manual agent use of a pending skill's instructions is guidance, not registry execution, and must not be recorded as `completed`.

## By category

| Category | Total | Workflow-wired | Executable | Wired-blocked | Pending |
|---|---:|---:|---:|---:|---:|
| Foundation | 16 | 2 | 2 | 0 | 14 |
| OSINT | 16 | 7 | 6 | 1 | 9 |
| Network | 7 | 0 | 0 | 0 | 7 |
| Web security | 9 | 1 | 1 | 0 | 8 |
| Code security | 10 | 0 | 0 | 0 | 10 |
| Development | 15 | 0 | 0 | 0 | 15 |
| Threat & forensics | 10 | 0 | 0 | 0 | 10 |
| Advanced AI | 17 | 0 | 0 | 0 | 17 |
| **Total** | **100** | **10** | **9** | **1** | **90** |

## Wired skills and their execution paths

| Skill | Wired step | Step adapter | Approval | Required tools | Status | Missing | Input schema | Timeout | Test |
|---|---|---|---|---|---|---|---|---|---|
| `file-analysis` | `file-info(path)` | internal | none | file-info | **executable** | — | path*: string | 30s | partial |
| `log-analysis` | `file-info(path)` | internal | none | file-info | **executable** | — | path*: string | 30s | partial |
| `certificate-intelligence` | `ct-lookup(target)` | api | none | ct-lookup | **executable** | — | target*: string | 30s | partial |
| `dns-intelligence` | `dns-lookup(target)` | api | none | dns-lookup | **executable** | — | target*: string | 30s | passed |
| `document-metadata-analysis` | `file-info(path)` | internal | none | file-info, exiftool | **blocked** | exiftool | path*: string | 30s | partial |
| `domain-intelligence` | `rdap-lookup(target)` | api | none | rdap-lookup | **executable** | — | target*: string | 30s | partial |
| `ip-intelligence` | `rdap-lookup(target)` | api | none | rdap-lookup, dns-lookup | **executable** | — | target*: string | 30s | partial |
| `subdomain-discovery` | `ct-lookup(target)` | api | none | ct-lookup, subfinder | **executable** | — | target*: string | 30s | partial |
| `technology-fingerprinting` | `http-headers(target)` | api | none | http-headers | **executable** | — | target*: string | 30s | partial |
| `security-header-analysis` | `http-headers(target)` | api | none | http-headers | **executable** | — | target*: string | 30s | partial |

### Notes on the wired set

- All 10 wired skills are single-step workflows over `api` or `internal` adapters, so no skill execution currently requires a terminal approval. The skill service still refuses any workflow step whose tool requires human approval with 409 `approval_required` instead of bypassing the approval gate.
- `file-analysis`, `log-analysis`, `document-metadata-analysis` call `file-info(path)` confined to approved workspace roots. `document-metadata-analysis` additionally declares `exiftool` in `required_tools`; because `exiftool` is not installed it is shown as **Needs setup / blocked** and refuses execution with `missing_tools: ["exiftool"]`. The ExifTool portion is not executed or simulated.
- `dns-intelligence` is the only skill with an end-to-end automated test (`test_status = passed`). The other wired skills are marked `partial`: their generic execution path is tested, but no dedicated success test exists per skill.
- `timeout_seconds` on a skill is derived from its step tools' timeouts (sum, minimum 10s, maximum 300s); each step's tool call enforces its own tool timeout. There is no separate wall-clock cancellation of a multi-step skill run.
- Output schema for wired skills: `{steps: [{tool, input, status, output, error}], inputs: {...}, result: "completed" | "partial" | "failed"}`; the returned execution record also carries `status` (`completed`/`failed`) and `result`.

## Execution path (registry execution)

1. Caller submits `POST /api/capabilities/skills/{skill_id}/execute` with `{"inputs": {...}}`.
2. Service loads the skill, checks for a non-empty workflow (else 409 `skill_not_wired`), then checks every declared required tool and every workflow step tool. Tools with `health_status = unknown` are detected first; any tool not `operational` yields 409 `missing_tools` listing the missing ids.
3. If any workflow step tool has `requires_approval = 1` with a binary/`docker_artex` adapter, the skill refuses with 409 `approval_required`; skills do not create terminal approvals implicitly.
4. For an executable skill, steps run sequentially through `execute_tool` (API/internal adapters validate inputs; network errors become step errors). Partial step failures are stored with per-step outputs and `result = "partial"`; the stored capability execution status is `completed` only when all steps complete, otherwise `failed` with `output.result` preserving partial/failed detail.
5. Every attempt is written to `capability_executions` (kind `skill`, inputs, status, output, error, approval_id, duration_ms, timestamps); skills themselves do not create child tool execution rows in the current single-step implementation (the step output is embedded in the skill execution record).

## Blocked / pending examples (with real reasons)

- `document-metadata-analysis` — wired to `file-info(path)` but declares `exiftool` in `required_tools`; `exiftool` is `not_installed` on this host -> blocked (409 `missing_tools`).
- `passive-reconnaissance` — pending (empty workflow); requires `dnsx`/`subfinder`; `dnsx` is `missing_dependency`, `subfinder` is operational only via `docker_artex` and is approval-gated for direct execution.
- `packet-analysis` / `network-traffic-analysis` — pending; wireshark/tcpdump/zeek/suricata have adapter `none` and are `not_installed` on this host (no runner wired).
- `static-code-analysis`, `python-security-audit`, `secret-exposure-detection` — pending; semgrep/bandit/ruff/eslint/gitleaks are `not_installed` on this host.
- `threat-intelligence-enrichment` / `ioc-enrichment` — pending; virustotal/abuseipdb/otx/urlscan are adapter `none` (`unsupported`), no provider integration is wired here.
- `malware-static-triage` — pending; strings/yara are `not_installed`; capa/floss have adapter `none`.
- `authorized-web-assessment` — pending; zap/nikto have adapter `none`; nuclei is operational via `docker_artex` but the skill has no workflow, and any active testing still needs explicit authorization plus per-run approval.
- All 23 vendored ARTEX skills (`third_party/artex/skills/`) — not seeded in `capability_skills`; vendoring is not import or operational status.

## Honest-status rules

- Tool presence does not make a skill executable: `curl`, `git`, `pytest` are operational, but skills that depend on them (for example `git-operations`, `http-requests`, `test-execution`) remain pending until a workflow is wired and are not recorded as registry execution.
- `executable` means the wired step can be attempted and its dependencies are operational; target reachability, network egress, workspace path validation, and upstream failures can still fail that run (recorded as failed).
- No skill may invent observations: a pending or blocked skill surfaces its blocker; no fabricated output is stored.

## Related documents

`SKILL_ECOSYSTEM_CATALOG.md` · `TOOL_EXECUTION_MATRIX.md` · `AGENT_CAPABILITY_MATRIX.md` · `CAPABILITY_SECURITY_REPORT.md` · `CAPABILITY_TEST_REPORT.md`
