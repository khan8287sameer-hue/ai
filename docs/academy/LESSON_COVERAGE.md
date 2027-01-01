# ELEVYN ACADEMY Lesson Coverage

**Verified:** 2026-12-31
**Coverage:** 15 modules × 3 lessons = **45 lessons**. Every lesson has learning objectives, structured block content, at least one knowledge check, and a practical exercise.

## Block and interaction coverage

| Element | Implementation | Verified in browser |
|---|---|---|
| Typography and structured explanations | `lesson-blocks.tsx` heading/paragraph/list blocks with responsive prose | Yes |
| Code blocks and copy buttons | `code` blocks render language/label and `copy-command-*` button with clipboard + fallback and `Copied` feedback | Yes — clipboard matched command text |
| Warning/information sections | `callout` blocks with tone/title/text | Yes (`Observations are not conclusions`) |
| Steps, tables, examples, facts, diagrams | `steps`, `table`, `example`, `facts`, `diagram` blocks | Yes — diagram and callout verified on OSINT lesson |
| Live registry widgets | `live` blocks (`tools`, `skills`, `agents`, `artex`) call real APIs and render loading/error/retry | Yes — 90 tools, 100 skills, 12 roles, 30 ARTEX capabilities |
| Knowledge checks | Accessible radio options, submit/retry, truthful wrong/correct feedback and explanation | Yes — wrong → retry → correct |
| Practical exercises | Checklist items persisted in lesson state while on page | Yes — checklist toggle verified |
| Completion and bookmarks | `lesson-complete-button` / `lesson-completed-badge`, bookmark toggle, persisted via `/api/academy/*` | Yes — reload and backend restart |
| Navigation | Lesson sidebar, Previous/Next, related lessons, breadcrumb, module back link | Yes |
| Not-found handling | Invalid module/lesson IDs render recovery links instead of crashing | Yes |

## Module-by-module coverage

### 1. Getting Started (`getting-started`, beginner, 18 min)
| Lesson | Coverage |
|---|---|
| `welcome-to-elevyn` — Welcome to elevyn.log (6 min) | What elevyn.log is, local-first data location, truthfulness principles, verification mindset |
| `workspace-navigation` — Navigating the Workspace (6 min) | Shared sidebar/header, grouped navigation, Academy routes within the shell |
| `first-safe-workflow` — Your First Safe Workflow (6 min) | Verify services, open chat, inspect capability registry, approval-aware actions without side effects |

### 2. Dashboard Guide (`dashboard-guide`, beginner, 18 min)
| Lesson | Coverage |
|---|---|
| `dashboard-overview` — Dashboard Overview (6 min) | Map Dashboard regions to local endpoints/statuses |
| `telemetry-and-pulse` — Telemetry, Pulse, and Polling (6 min) | Windowed pulse history, refresh/pause semantics, truthful unavailable states |
| `command-controls-and-tours` — Command Controls, Onboarding, and Tours (6 min) | Command palette, approval queue, welcome popup, real-element guided tours |

### 3. Intelligence Centre (`intelligence-centre`, intermediate, 18 min)
| Lesson | Coverage |
|---|---|
| `intelligence-overview` — Intelligence Overview (6 min) | Layout and live/preview/unavailable contract |
| `topology-and-neural-matrix` — Topology and Neural Matrix (6 min) | Workspace/agent topology and why preview never mutates the neural matrix |
| `threats-analytics-and-posture` — Threats, Analytics, and Security Posture (6 min) | Threat feeds, analytics windows, and honest posture limits |

### 4. Chat and AI Workspace (`chat-ai-workspace`, beginner, 18 min)
| Lesson | Coverage |
|---|---|
| `chat-basics` — Chat Basics and Streaming (6 min) | Conversations, installed model selection, streaming, stop generation |
| `grounded-context` — Projects, Memory, and RAG Context (6 min) | Project context, memory retrieval, locally ingested knowledge |
| `safe-ai-troubleshooting` — Safe AI Troubleshooting (6 min) | Model/provider/timeout diagnosis from real status endpoints |

### 5. Projects and Git (`projects-git`, intermediate, 20 min)
| Lesson | Coverage |
|---|---|
| `local-projects` — Registering Local Projects (7 min) | Folder picker, path validation, duplicate 409 handling, moved folders |
| `editor-and-project-files` — Code Editor and Project Files (6 min) | Workspace trees, safe reads/edits, revisions |
| `git-workflows` — Git Workflows and Safety (7 min) | Status, stage/commit, branches, diffs, avoiding accidental pushes |

### 6. Tools Academy (`tools-academy`, intermediate, 22 min)
| Lesson | Coverage |
|---|---|
| `tools-overview` — Tools Registry Overview (7 min) | 90 tools; operational/not_installed/unsupported/missing_dependency; no auto-install; live panel |
| `tool-execution-and-approvals` — Tool Execution, Schemas, and Approvals (8 min) | Input schema validation, SSRF guard, human approval gateway, truthful error responses |
| `tool-health-and-troubleshooting` — Tool Health and Troubleshooting (7 min) | Refresh/health endpoints, `dnsx` missing-dependency case study, operational fallbacks |

### 7. Skills Academy (`skills-academy`, intermediate, 22 min)
| Lesson | Coverage |
|---|---|
| `skills-overview` — Skills Catalogue and Operational States (7 min) | 100 skills: 9 operational, 1 wired-but-blocked (`document-metadata-analysis`), 90 pending; live panel |
| `workflow-skills` — Running Wired Skill Workflows (8 min) | Calling operational skills with valid inputs and reading structured output/execution records |
| `pending-skills-and-blockers` — Pending Skills, Blockers, and 409 Handling (7 min) | `409 skill_not_wired`, missing tools, truthful reporting of blockers |

### 8. Agents Academy (`agents-academy`, intermediate, 24 min)
| Lesson | Coverage |
|---|---|
| `agent-roles` — The 12 Agent Roles (8 min) | All built-in roles, responsibilities, focus, exact grant counts; live panel |
| `permissions-and-capability-grants` — Permissions, Instructions, and Capability Grants (8 min) | Restricted profile, instructions, tool/skill grants, approval boundaries, safe edits |
| `orchestration-workflows` — Orchestration and Multi-Agent Workflows (8 min) | Task decomposition, verifiable subtasks, approval points, partial-result reporting |

### 9. OSINT Academy (`osint-academy`, advanced, 26 min)
| Lesson | Coverage |
|---|---|
| `osint-foundations` — OSINT Foundations and Investigations (8 min) | Investigation scope, entities, relationships, observations, evidence provenance, inference vs unknown |
| `passive-active-and-authorization` — Workflows: Domains, DNS, IPs, Subdomains, Certificates, and Metadata (9 min) | Domain/DNS/IP/subdomain/certificate/repository/metadata/threat-intel workflows; passive vs authorised active collection |
| `investigation-evidence-and-reporting` — Evidence Handling, Attack Surface, and Reporting (9 min) | Evidence integrity, attack-surface mapping, cross-source correlation, reports separating facts from gaps |

### 10. ARTEX Academy (`artex-academy`, advanced, 26 min)
| Lesson | Coverage |
|---|---|
| `artex-architecture` — ARTEX Architecture and Licensing (8 min) | Vendored stack, components, AGPL-3.0 obligations, verified vs unverified integration |
| `artex-integration-and-proxy` — Integration, Proxy, and Embedded UI (9 min) | Same-origin proxy, header stripping, `/artex-app` / `/artex-api`, redirect and iframe behavior |
| `artex-capabilities-and-troubleshooting` — ARTEX Capabilities, Setup, and Troubleshooting (9 min) | 30 capability classifications B–G, setup modes, failure handling, live status panel |

### 11. Terminal Academy (`terminal-academy`, intermediate, 24 min)
| Lesson | Coverage |
|---|---|
| `terminal-sessions-and-shells` — Sessions, Shells, and Working Directories (8 min) | PowerShell/CMD PTY sessions, WebSocket streaming, approved workspace root |
| `approvals-execution-cancellation` — AI Proposals, Approvals, Cancellation, and Logs (8 min) | `/api/terminal/assist`, approve/reject, cancel, redacted audit logs |
| `sandboxing-limits-and-audit` — Sandboxing Limits and Safe Terminal Practice (8 min) | Explicit **not OS-level sandboxed** warning, workspace bounds vs host risk, safe practice |

### 12. Security and Integrations (`security-integrations`, intermediate, 24 min)
| Lesson | Coverage |
|---|---|
| `security-centre` — Security Center, Evidence, and Guard Policies (8 min) | Assets, evidence-backed findings, verification decisions, reports, guard policy evaluation |
| `cybersecurity-and-code-audit` — Cybersecurity Workspace and Code Audit (8 min) | Assessments, scopes, assets, scans, tool executions, static audit scans |
| `integrations-mcp-vpn` — Integrations, MCP, Playbooks, and VPN (8 min) | MCP servers/tool calls, playbook rendering, truthful VPN availability status |

### 13. Settings Academy (`settings-academy`, beginner, 20 min)
| Lesson | Coverage |
|---|---|
| `settings-and-validation` — Application Settings and Validation (7 min) | Known keys, atomic validation, `422` errors, deliberate reset |
| `providers-and-vault` — AI Providers and Secret Hygiene (7 min) | Provider config/testing, vault-backed secrets, avoiding key leakage |
| `backup-and-restore` — Backup, Restore, and Data Safety (6 min) | Backup contents, restore planning, verification |

### 14. Troubleshooting Centre (`troubleshooting`, beginner, 22 min)
| Lesson | Coverage |
|---|---|
| `first-response-checklist` — First-Response Checklist (7 min) | Deterministic triage: shell → backend health → DB → runtime → feature |
| `runtime-and-ai-issues` — Runtime, Ollama, and AI Failures (8 min) | Disconnected badges, missing models, slow inference/503, provider failures |
| `services-and-ui-issues` — Services, Integrations, and UI Issues (7 min) | ARTEX, VPN, missing tools, proxy/iframe, frontend regressions |

### 15. Command Reference (`command-reference`, beginner, 18 min)
| Lesson | Coverage |
|---|---|
| `platform-api-commands` — Platform Health, Settings, and Backup Commands (6 min) | PowerShell read-only checks, settings, backups |
| `capability-academy-commands` — Capability and Academy Commands (6 min) | Tools/skills/agents/ARTEX/Academy state, progress, bookmarks, tours |
| `workflow-diagnostics-commands` — Terminal, OSINT, and Diagnostic Commands (6 min) | Terminal info/audit, OSINT list endpoints, proxy checks |

## Navigation and route verification

All 15 module routes (`/academy/<moduleId>`) and the sampled lesson routes (including all OSINT lessons, Tools overview, Skills overview, Agents roles, ARTEX lessons) rendered with the expected sections in Playwright. Invalid IDs rendered safe not-found views. Prev/Next, sidebar lesson navigation, related lesson links, and module lesson links were verified in the browser suite. See `TEST_REPORT.md` for exact results.
