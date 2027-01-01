# ELEVYN ACADEMY Module Catalog

**Verified:** 2026-12-31
**Total:** 15 modules, 45 lessons (3 lessons per module), 4 learning paths.
**Source of truth:** `frontend/src/lib/academy/modules-core.ts`, `modules-platform.ts`, `modules-ops.ts`, `modules.ts`.

## Modules (exact order)

| # | Module ID | Title | Difficulty | Category | Minutes | Lessons | Key theme / APIs |
|---|---|---|---|---|---|---|---|
| 1 | `getting-started` | Getting Started | beginner | Foundations | 18 | 3 | Orientation, runtime verification, workspace shell, first safe workflow |
| 2 | `dashboard-guide` | Dashboard Guide | beginner | Foundations | 18 | 3 | Command Centre panels, telemetry/pulse polling, command controls, onboarding/tours |
| 3 | `intelligence-centre` | Intelligence Centre | intermediate | Foundations | 18 | 3 | Live vs preview contract, topology/neural matrix, threats/analytics/posture; `/api/visualizations/*` |
| 4 | `chat-ai-workspace` | Chat and AI Workspace | beginner | Foundations | 18 | 3 | Conversations/streaming, project/memory/RAG context, safe AI troubleshooting |
| 5 | `projects-git` | Projects and Git | intermediate | Foundations | 20 | 3 | Folder picker/local projects, editor/revisions, Git workflows and safety |
| 6 | `tools-academy` | Tools Academy | intermediate | Build & Automate | 22 | 3 | 90-tool registry, health states, schemas/approvals/SSRF guard, live Tools panel; `/api/capabilities/tools/*` |
| 7 | `skills-academy` | Skills Academy | intermediate | Build & Automate | 22 | 3 | 100-skill catalogue, 9 operational / 1 blocked / 90 pending, 409 `skill_not_wired`; `/api/capabilities/skills/*` |
| 8 | `agents-academy` | Agents Academy | intermediate | Build & Automate | 24 | 3 | 12 roles, tool/skill grants, permissions, orchestration workflows; `/api/capabilities/agents`, `/api/agents/*` |
| 9 | `osint-academy` | OSINT Academy | advanced | Security | 26 | 3 | Investigations/entities/evidence, passive vs authorized active collection, reporting; `/api/osint/*` |
| 10 | `artex-academy` | ARTEX Academy | advanced | Security | 26 | 3 | Architecture/AGPL-3.0, proxy/embed, 30 classified capabilities, setup/troubleshooting; `/api/artex/*`, `/artex-app/*` |
| 11 | `terminal-academy` | Terminal Academy | intermediate | Security | 24 | 3 | PowerShell/CMD PTY sessions, WebSocket, AI proposals, approvals, cancellation, logs, **not OS-level sandboxed** |
| 12 | `security-integrations` | Security and Integrations | intermediate | Security | 24 | 3 | Security Center/evidence/guard, Cybersecurity/Code Audit, MCP/playbooks/VPN |
| 13 | `settings-academy` | Settings Academy | beginner | Operations | 20 | 3 | Validated settings (422 on bad keys/values), providers/vault, backup/restore |
| 14 | `troubleshooting` | Troubleshooting Centre | beginner | Operations | 22 | 3 | First-response checklist, runtime/Ollama/AI failures, services/integrations/UI issues |
| 15 | `command-reference` | Command Reference | beginner | Operations | 18 | 3 | Copy-ready PowerShell commands for platform, capabilities/Academy, terminal/OSINT/diagnostics |

## Lessons per module

### 1. Getting Started (`getting-started`)
- `welcome-to-elevyn` — Welcome to elevyn.log
- `workspace-navigation` — Navigating the Workspace
- `first-safe-workflow` — Your First Safe Workflow

### 2. Dashboard Guide (`dashboard-guide`)
- `dashboard-overview` — Dashboard Overview
- `telemetry-and-pulse` — Telemetry, Pulse, and Polling
- `command-controls-and-tours` — Command Controls, Onboarding, and Tours

### 3. Intelligence Centre (`intelligence-centre`)
- `intelligence-overview` — Intelligence Overview
- `topology-and-neural-matrix` — Topology and Neural Matrix
- `threats-analytics-and-posture` — Threats, Analytics, and Security Posture

### 4. Chat and AI Workspace (`chat-ai-workspace`)
- `chat-basics` — Chat Basics and Streaming
- `grounded-context` — Projects, Memory, and RAG Context
- `safe-ai-troubleshooting` — Safe AI Troubleshooting

### 5. Projects and Git (`projects-git`)
- `local-projects` — Registering Local Projects
- `editor-and-project-files` — Code Editor and Project Files
- `git-workflows` — Git Workflows and Safety

### 6. Tools Academy (`tools-academy`)
- `tools-overview` — Tools Registry Overview
- `tool-execution-and-approvals` — Tool Execution, Schemas, and Approvals
- `tool-health-and-troubleshooting` — Tool Health and Troubleshooting

### 7. Skills Academy (`skills-academy`)
- `skills-overview` — Skills Catalogue and Operational States
- `workflow-skills` — Running Wired Skill Workflows
- `pending-skills-and-blockers` — Pending Skills, Blockers, and 409 Handling

### 8. Agents Academy (`agents-academy`)
- `agent-roles` — The 12 Agent Roles
- `permissions-and-capability-grants` — Permissions, Instructions, and Capability Grants
- `orchestration-workflows` — Orchestration and Multi-Agent Workflows

### 9. OSINT Academy (`osint-academy`)
- `osint-foundations` — OSINT Foundations and Investigations
- `passive-active-and-authorization` — Workflows: Domains, DNS, IPs, Subdomains, Certificates, and Metadata
- `investigation-evidence-and-reporting` — Evidence Handling, Attack Surface, and Reporting

### 10. ARTEX Academy (`artex-academy`)
- `artex-architecture` — ARTEX Architecture and Licensing
- `artex-integration-and-proxy` — Integration, Proxy, and Embedded UI
- `artex-capabilities-and-troubleshooting` — ARTEX Capabilities, Setup, and Troubleshooting

### 11. Terminal Academy (`terminal-academy`)
- `terminal-sessions-and-shells` — Sessions, Shells, and Working Directories
- `approvals-execution-cancellation` — AI Proposals, Approvals, Cancellation, and Logs
- `sandboxing-limits-and-audit` — Sandboxing Limits and Safe Terminal Practice

### 12. Security and Integrations (`security-integrations`)
- `security-centre` — Security Center, Evidence, and Guard Policies
- `cybersecurity-and-code-audit` — Cybersecurity Workspace and Code Audit
- `integrations-mcp-vpn` — Integrations, MCP, Playbooks, and VPN

### 13. Settings Academy (`settings-academy`)
- `settings-and-validation` — Application Settings and Validation
- `providers-and-vault` — AI Providers and Secret Hygiene
- `backup-and-restore` — Backup, Restore, and Data Safety

### 14. Troubleshooting Centre (`troubleshooting`)
- `first-response-checklist` — First-Response Checklist
- `runtime-and-ai-issues` — Runtime, Ollama, and AI Failures
- `services-and-ui-issues` — Services, Integrations, and UI Issues

### 15. Command Reference (`command-reference`)
- `platform-api-commands` — Platform Health, Settings, and Backup Commands
- `capability-academy-commands` — Capability and Academy Commands
- `workflow-diagnostics-commands` — Terminal, OSINT, and Diagnostic Commands

## Learning paths

| Path ID | Title | Focus |
|---|---|---|
| `new-to-elevyn` | New to elevyn.log | Foundations and safe first workflows |
| `ai-automation-builder` | AI & Automation Builder | Chat, projects, tools, skills, agents, terminal |
| `security-investigator` | Security Investigator | OSINT, ARTEX, security, terminal safety, troubleshooting |
| `operations-troubleshooter` | Operations & Troubleshooter | Dashboard, Intelligence, Settings, Troubleshooting, Command Reference |

Each module page exposes its lesson list, progress, APIs, related modules, bookmark action, and tour. Each lesson page renders all blocks (paragraphs, headings, lists, code with copy, callouts, steps, tables, examples, facts, diagrams, and live registry panels where applicable), a knowledge check, practical exercise, completion toggle, prev/next links, and related lessons.
