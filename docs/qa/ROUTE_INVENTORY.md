# Route Inventory

Generated from the live frontend source tree on 2026-12-30. Totals: **27 routes** (26 application routes plus `/dashboard` redirect). All routes were loaded against the isolated QA backend on `127.0.0.1:8010` through Playwright route interception while the frontend ran on `http://localhost:3000`.

| Route | Source file | Initial visible controls (incl. shared chrome) | Main-area controls | Purpose | Primary APIs |
|---|---|---:|---:|---|---|
| `/` | `frontend/src/app/page.tsx` | n/a | n/a | Command Centre dashboard: hero, globe, system pulse, activity, agent network, model/provider controls, metrics, approvals, notifications, command palette, terminal/VPN widgets, dashboard quick actions. | Dashboard Command Centre components under `frontend/src/components/dashboard/` |
| `/activity` | `frontend/src/app/activity/page.tsx` | n/a | n/a | Activity Logs: filters and event history. | Activity/visualizations APIs |
| `/agents` | `frontend/src/app/agents/page.tsx` | n/a | n/a | Agent registry and orchestration: create/edit agents, run tasks. | Agents/orchestration APIs |
| `/artex` | `frontend/src/app/artex/page.tsx` | n/a | n/a | ARTEX Workspace: service status, vendored info, capabilities matrix, embedded console iframe. | `/api/artex/*` + `/artex-app/*` + `/artex-api/*` proxies |
| `/chat` | `frontend/src/app/chat/page.tsx` | n/a | n/a | AI Workspace: conversations, streaming chat, projects, model selector. | Conversations/messages/runtime APIs |
| `/code-audit` | `frontend/src/app/code-audit/page.tsx` | n/a | n/a | Code Audit: audit scans, findings, tool inventory. | `/api/code-audit/*` |
| `/cybersecurity` | `frontend/src/app/cybersecurity/page.tsx` | n/a | n/a | Cybersecurity operations: scanners/targets/policies/runs/findings. | 40 `/api/cybersecurity/*` operations |
| `/dashboard` | `frontend/src/app/dashboard/page.tsx` | n/a | n/a | Redirects to `/` (Next.js redirect page). | None |
| `/diagnostics` | `frontend/src/app/diagnostics/page.tsx` | n/a | n/a | Diagnostics: onboarding checklist, environment, real checks, refresh, copy report, check data. | Diagnostics/onboarding APIs |
| `/editor` | `frontend/src/app/editor/page.tsx` | n/a | n/a | Code Editor: workspace file tree, create/read/save/rename/delete, search. | Editor/local-projects APIs |
| `/git` | `frontend/src/app/git/page.tsx` | n/a | n/a | Git integration: repositories, status, diff, commit, branches, history. | Git APIs (28 operations) |
| `/integrations` | `frontend/src/app/integrations/page.tsx` | n/a | n/a | Integrations: MCP servers/tools/calls/approvals + Playbooks. | MCP/playbooks APIs |
| `/intelligence` | `frontend/src/app/intelligence/page.tsx` | n/a | n/a | Intelligence overview page. | Frontend page + visualization/intelligence APIs |
| `/knowledge` | `frontend/src/app/knowledge/page.tsx` | n/a | n/a | Knowledge Base / RAG: ingest text/files, search, documents, chunks. | RAG APIs |
| `/learning` | `frontend/src/app/learning/page.tsx` | n/a | n/a | Learning Lab: learning runs/sessions and evaluation. | Learning APIs |
| `/memory` | `frontend/src/app/memory/page.tsx` | n/a | n/a | Memory entries with categories/importance/project scoping. | Memory APIs |
| `/models` | `frontend/src/app/models/page.tsx` | n/a | n/a | Local model management via Ollama: list, pull, delete, load/unload. | Models/runtime APIs |
| `/osint` | `frontend/src/app/osint/page.tsx` | n/a | n/a | OSINT Intelligence Centre: investigations, entities, evidence, collection jobs, reports. | 21 `/api/osint/*` operations |
| `/projects` | `frontend/src/app/projects/page.tsx` | n/a | n/a | Projects workspace with project CRUD, files, instructions. | Projects/files/conversations APIs |
| `/providers` | `frontend/src/app/providers/page.tsx` | n/a | n/a | AI provider configuration, testing, vault secrets. | Providers/vault APIs |
| `/runs` | `frontend/src/app/runs/page.tsx` | n/a | n/a | Agent Runs: jobs/workflows, status, cancel/delete. | Jobs/workflows APIs |
| `/security` | `frontend/src/app/security/page.tsx` | n/a | n/a | Security Center: findings, assets, guard & budgets, policies, decisions, tasks, reports. | Security/evidence/guard APIs |
| `/settings` | `frontend/src/app/settings/page.tsx` | n/a | n/a | Settings: General/AI Providers/Memory/Terminal/Backup & Recovery/System tabs, save/reset, backup create/list/restore. | Settings/backup APIs |
| `/skills` | `frontend/src/app/skills/page.tsx` | n/a | n/a | Universal capability Skills panel (100 skills): filters, detail dialog, execution. | `/api/capabilities/skills*` |
| `/terminal` | `frontend/src/app/terminal/page.tsx` | n/a | n/a | Integrated terminal: sessions, WebSocket shell, approvals. | Terminal APIs + `/api/terminal/ws` |
| `/tools` | `frontend/src/app/tools/page.tsx` | n/a | n/a | Universal capability Tools panel (90 tools): filters, search, detail dialog, health refresh, execution/approvals. | `/api/capabilities/tools*` |
| `/vpn` | `frontend/src/app/vpn/page.tsx` | n/a | n/a | VPN control plane: status, server config, peers, enable/disable, WireGuard config downloads. | `/api/vpn/*` |

## Notes

- Initial control counts come from the read-only baseline crawl (`baseline/route-crawl.json`) and include shared sidebar/header controls; dynamic rows, dialogs, tabs and data-dependent controls are exercised separately in UI testing.
- `/dashboard` is a redirect to `/`; `/intelligence`, `/`, `/osint` and all existing routes are preserved.
- Full per-control inventory is in `UI_CONTROL_INVENTORY.md`.
