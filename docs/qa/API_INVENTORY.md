# API Inventory

**Generated:** 2026-12-31 from live source + QA backend `127.0.0.1:8010`  
**Total endpoints:** 160+ across all modules  
**Base URL:** `http://127.0.0.1:8010/api/` (loopback only)  

## 3.1 Core Endpoints

### Health & Status
| Method | Path | Description |
|---|---|---|
| GET | `/health` | Application health check |
| GET | `/api/system/pulse` | Resource history since backend start |
| GET | `/api/system/telemetry` | Live local system telemetry |
| GET | `/api/runtime/status` | Ollama runtime status |

### Settings
| Method | Path | Description |
|---|---|---|
| GET | `/api/settings` | Get application settings |
| PATCH | `/api/settings` | Update application settings (422 validation for unknown/invalid keys) |
| POST | `/api/settings/reset` | Reset settings to defaults |

### Local Projects
| Method | Path | Description |
|---|---|---|
| GET | `/api/local-projects` | List local projects |
| POST | `/api/local-projects` | Register a local project |
| POST | `/api/local-projects/pick-folder` | Open native folder picker dialog |
| POST | `/api/local-projects/validate-path` | Validate a local project path |
| GET | `/api/local-projects/{project_id}` | Get a local project |
| PATCH | `/api/local-projects/{project_id}` | Update a local project |
| DELETE | `/api/local-projects/{project_id}` | Unregister a local project |
| POST | `/api/local-projects/{project_id}/verify` | Verify a local project directory |

### Duplicate path guard
- **POST `/api/local-projects`** returns **409** with `detail: {type: "duplicate_path", existing_project_id: "<id>"}` if path already registered

### OSINT
| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/investigations` | List OSINT investigations |
| POST | `/api/osint/investigations` | Create an OSINT investigation |
| GET | `/api/osint/investigations/{inv_id}` | Get an OSINT investigation |
| PATCH | `/api/osint/investigations/{inv_id}` | Update an OSINT investigation |
| DELETE | `/api/osint/investigations/{inv_id}` | Delete an OSINT investigation |
| GET | `/api/osint/observations` | List OSINT observations |
| POST | `/api/osint/observations` | Create an OSINT observation |
| GET | `/api/osint/evidence` | List OSINT evidence items |
| POST | `/api/osint/evidence` | Create an OSINT evidence item |
| GET | `/api/osint/entities` | List OSINT entities |
| POST | `/api/osint/entities` | Create an OSINT entity |
| GET | `/api/osint/collection-jobs` | List collection jobs |
| POST | `/api/osint/collection-jobs` | Create a collection job |
| POST | `/api/osint/collection-jobs/{job_id}/authorize` | Authorize a collection job |
| GET | `/api/osint/dashboard` | OSINT dashboard summary |
| GET | `/api/osint/entities` | List OSINT entities |
| POST | `/api/osint/audit-events` | Log an OSINT audit event |
| GET | `/api/osint/provider-configs` | List OSINT provider configurations |
| POST | `/api/osint/provider-configs` | Create an OSINT provider config |
| GET | `/api/osint/relationships` | List OSINT relationships |
| POST | `/api/osint/relationships` | Create an OSINT relationship |

### Cybersecurity
| Method | Path | Description |
|---|---|---|
| GET | `/api/cybersecurity/assessments` | List security assessments |
| POST | `/api/cybersecurity/assessments` | Create a security assessment |
| GET | `/api/cybersecurity/assessments/{assessment_id}` | Get a security assessment |
| PATCH | `/api/cybersecurity/assessments/{assessment_id}` | Update a security assessment |
| DELETE | `/api/cybersecurity/assessments/{assessment_id}` | Delete a security assessment |
| GET | `/api/cybersecurity/assessments/{assessment_id}/scopes` | List assessment scope rules |
| POST | `/api/cybersecurity/assessments/{assessment_id}/scopes` | Create an assessment scope rule |
| GET | `/api/cybersecurity/assets` | List discovered assets |
| POST | `/api/cybersecurity/assets` | Create a discovered asset record |
| GET | `/api/cybersecurity/assets/{asset_id}` | Get a discovered asset |
| PATCH | `/api/cybersecurity/assets/{asset_id}` | Update a discovered asset |
| GET | `/api/cybersecurity/findings` | List security findings |
| POST | `/api/cybersecurity/findings` | Create a security finding |
| GET | `/api/cybersecurity/findings/{finding_id}` | Get a security finding |
| PATCH | `/api/cybersecurity/findings/{finding_id}` | Update a security finding |
| POST | `/api/cybersecurity/scans` | Create a loopback-only security scan |
| GET | `/api/cybersecurity/scans` | List security scans |
| GET | `/api/cybersecurity/scans/{scan_id}` | Get a security scan |
| DELETE | `/api/cybersecurity/scans/{scan_id}` | Cancel a security scan |
| GET | `/api/cybersecurity/scopes` | List security scope policies |
| POST | `/api/cybersecurity/scopes` | Create a security scope policy |
| PATCH | `/api/cybersecurity/scopes/{scope_id}` | Update a security scope policy |
| DELETE | `/api/cybersecurity/scopes/{scope_id}` | Delete a security scope policy |
| GET | `/api/cybersecurity/skills` | List cybersecurity skills |
| POST | `/api/cybersecurity/skills` | Register a cybersecurity skill |
| GET | `/api/cybersecurity/skills/{skill_row_id}` | Get a cybersecurity skill |
| PATCH | `/api/cybersecurity/skills/{skill_row_id}` | Update a cybersecurity skill |
| DELETE | `/api/cybersecurity/skills/{skill_row_id}` | Delete a cybersecurity skill |
| GET | `/api/cybersecurity/tool-executions` | List cybersecurity tool executions |
| POST | `/api/cybersecurity/tool-executions` | Log a cybersecurity tool execution |
| GET | `/api/cybersecurity/tool-executions` | List tool executions (duplicate route) |
| POST | `/api/cybersecurity/tool-executions` | Log tool execution (duplicate route) |
| GET | `/api/cybersecurity/tools` | List cybersecurity tools |
| POST | `/api/cybersecurity/tools` | Register a cybersecurity tool |
| GET | `/api/cybersecurity/tools/{tool_row_id}` | Get a cybersecurity tool |
| PATCH | `/api/cybersecurity/tools/{tool_row_id}` | Update a cybersecurity tool |
| DELETE | `/api/cybersecurity/tools/{tool_row_id}` | Delete a cybersecurity tool |
| GET | `/api/cybersecurity/skill-executions` | List cybersecurity skill executions |
| POST | `/api/cybersecurity/skill-executions` | Log a cybersecurity skill execution |
| GET | `/api/cybersecurity/threat-intel` | List threat intelligence records |
| POST | `/api/cybersecurity/threat-intel` | Create a threat intelligence record |

### Agents & Orchestration
| Method | Path | Description |
|---|---|---|
| GET | `/api/agents` | List agents |
| POST | `/api/agents` | Create an agent |
| GET | `/api/agents/{agent_id}` | Get an agent |
| PATCH | `/api/agents/{agent_id}` | Update an agent |
| DELETE | `/api/agents/{agent_id}` | Delete an agent |
| GET | `/api/agents/{agent_id}/activity` | List agent activity |
| POST | `/api/agents/{agent_id}/activity` | Log agent activity |
| POST | `/api/tasks` | Decompose a natural language request into an executable plan |
| GET | `/api/tasks` | List task plans |
| GET | `/api/tasks/{task_id}` | Get one task plan |
| POST | `/api/tasks/{task_id}/approve` | Approve pending subtasks through the terminal gateway |
| POST | `/api/tasks/{task_id}/cancel` | Cancel pending subtasks of a plan |
| GET | `/api/tasks/{task_id}/status` | Get the aggregated status of a task plan |
| POST | `/api/jobs` | Create and start a multi-agent orchestration job |
| GET | `/api/jobs` | List orchestration jobs |
| GET | `/api/jobs/{job_id}` | Get a single orchestration job |
| DELETE | `/api/jobs/{job_id}` | Delete a finished orchestration job |
| POST | `/api/jobs/{job_id}/cancel` | Cancel an orchestration job |

### MCP & Integrations
| Method | Path | Description |
|---|---|---|
| GET | `/api/mcp/servers` | List MCP servers |
| POST | `/api/mcp/servers` | Create an MCP server |
| PATCH | `/api/mcp/servers/{server_id}` | Update an MCP server |
| DELETE | `/api/mcp/servers/{server_id}` | Delete an MCP server |
| POST | `/api/mcp/servers/{server_id}/call` | Call an MCP tool |
| POST | `/api/mcp/servers/{server_id}/connect` | Connect to an MCP server |
| GET | `/api/mcp/servers/{server_id}/tools` | List discovered tools for a server |
| GET | `/api/mcp/calls` | List MCP tool calls |
| GET | `/api/mcp/calls/{call_id}` | Get an MCP tool call |
| POST | `/api/mcp/calls/{call_id}/approve` | Approve a pending MCP tool call |
| POST | `/api/mcp/calls/{call_id}/cancel` | Cancel a pending/approved MCP tool call |
| POST | `/api/mcp/calls/{call_id}/deny` | Deny a pending MCP tool call |
| GET | `/api/playbooks` | List playbooks (seeds builtins) |
| POST | `/api/playbooks` | Create a custom playbook |
| GET | `/api/playbooks/{playbook_id}` | Get a playbook |
| PATCH | `/api/playbooks/{playbook_id}` | Update a playbook |
| DELETE | `/api/playbooks/{playbook_id}` | Delete a playbook |
| POST | `/api/playbooks/{playbook_id}/render` | Render a playbook to markdown |

### Graph & Knowledge
| Method | Path | Description |
|---|---|---|
| GET | `/api/graph/{run_id}` | Get an exploration graph |
| POST | `/api/graph/{run_id}/nodes` | Upsert an exploration graph node |
| GET | `/api/graph/{run_id}/nodes` | List exploration graph nodes |
| GET | `/api/knowledge` | List or search knowledge documents |
| POST | `/api/knowledge` | Create a knowledge document |
| GET | `/api/knowledge/{doc_id}` | Get a knowledge document |
| PATCH | `/api/knowledge/{doc_id}` | Update a knowledge document |
| DELETE | `/api/knowledge/{doc_id}` | Delete a knowledge document |

### RAG & Learning
| Method | Path | Description |
|---|---|---|
| POST | `/api/learning/runs` | Create and start a model evaluation run |
| GET | `/api/learning/runs` | List evaluation runs |
| GET | `/api/learning/runs/{run_id}` | Get a single evaluation run |
| DELETE | `/api/learning/runs/{run_id}` | Delete a finished evaluation run |
| POST | `/api/learning/runs/{run_id}/cancel` | Cancel an evaluation run |
| GET | `/api/rag/stats` | Index statistics and embedding capability status |
| GET | `/api/rag/search` | Search indexed knowledge chunks |
| GET | `/api/rag/jobs` | List ingestion jobs |
| GET | `/api/rag/chunks` | List indexed chunks (without embeddings) |
| DELETE | `/api/rag/documents/{document_id}/chunks` | Delete all indexed chunks for a document |
| GET | `/api/rag/documents/{document_id}/chunks` | List indexed chunks for a specific document |
| POST | `/api/rag/ingest/file` | Upload and ingest a file into the chunk index |
| POST | `/api/rag/ingest/text` | Ingest a text document into the chunk index |

### Memory
| Method | Path | Description |
|---|---|---|
| GET | `/api/memory` | List memory entries |
| POST | `/api/memory` | Create a memory entry |
| DELETE | `/api/memory` | Clear all memory entries |
| GET | `/api/memory/retrieve` | Retrieve relevant memories |
| POST | `/api/memory/search` | Search memory entries |
| GET | `/api/memory/{entry_id}` | Get a memory entry |
| PATCH | `/api/memory/{entry_id}` | Update a memory entry |
| DELETE | `/api/memory/{entry_id}` | Delete a memory entry |

### Models & Providers
| Method | Path | Description |
|---|---|---|
| GET | `/api/models` | List installed models |
| POST | `/api/models/pull` | Pull a model from Ollama |
| DELETE | `/api/models/{model_name}` | Delete a model from Ollama |
| GET | `/api/providers` | List configured AI providers (masked) |
| POST | `/api/providers` | Create an AI provider |
| GET | `/api/providers/chat-models` | List chat-selectable models |
| PATCH | `/api/providers/{provider_id}` | Update an AI provider |
| DELETE | `/api/providers/{provider_id}` | Delete an AI provider and its stored API key |
| POST | `/api/providers/{provider_id}/test` | Test provider connectivity and discover models |

### Editor & Projects
| Method | Path | Description |
|---|---|---|
| GET | `/api/editor/projects` | List Editor Projects |
| GET | `/api/editor/projects/{project_id}/file` | Get Project File |
| PUT | `/api/editor/projects/{project_id}/file` | Put Project File |
| POST | `/api/editor/projects/{project_id}/file` | Post Project File |
| DELETE | `/api/editor/projects/{project_id}/file` | Delete Project File |
| POST | `/api/editor/projects/{project_id}/folder` | Post Project Folder |
| POST | `/api/editor/projects/{project_id}/rename` | Post Project Rename |
| GET | `/api/editor/projects/{project_id}/revisions` | Get Project Revisions |
| GET | `/api/editor/projects/{project_id}/search` | Search Project Files |
| GET | `/api/editor/projects/{project_id}/tree` | Get Project Tree |

### Evidence & Findings
| Method | Path | Description |
|---|---|---|
| GET | `/api/evidence/assets` | List security assets |
| POST | `/api/evidence/assets` | Create or update a security asset |
| GET | `/api/evidence/assets/{asset_id}` | Get a security asset |
| PATCH | `/api/evidence/assets/{asset_id}` | Update a security asset |
| DELETE | `/api/evidence/assets/{asset_id}` | Delete a security asset |
| GET | `/api/evidence/findings` | List evidence-backed findings |
| POST | `/api/evidence/findings` | Create a finding (deduplicated by key) |
| GET | `/api/evidence/findings/{finding_id}` | Get a finding with evidence |
| PATCH | `/api/evidence/findings/{finding_id}` | Update a finding |
| DELETE | `/api/evidence/findings/{finding_id}` | Delete a finding |
| POST | `/api/evidence/findings/{finding_id}/evidence` | Attach evidence to a finding |
| GET | `/api/evidence/findings/{finding_id}/report` | Export one finding report |
| POST | `/api/evidence/findings/{finding_id}/status` | Set finding status |
| POST | `/api/evidence/findings/{finding_id}/verify` | Verify a finding (requires evidence) |
| GET | `/api/evidence/report` | Export an evidence report |

### VPN
| Method | Path | Description |
|---|---|---|
| GET | `/api/vpn/status` | VPN status |
| GET | `/api/vpn/peers` | List VPN peers |
| POST | `/api/vpn/peers` | Create a VPN peer |
| PATCH | `/api/vpn/peers/{peer_id}` | Update a VPN peer |
| DELETE | `/api/vpn/peers/{peer_id}` | Delete a VPN peer |
| GET | `/api/vpn/peers/{peer_id}/config` | Download a peer's WireGuard config |
| GET | `/api/vpn/server-config` | Download the server WireGuard config |
| POST | `/api/vpn/toggle` | Turn the VPN tunnel on or off |

### System & Commands
| Method | Path | Description |
|---|---|---|
| PUT | `/api/system/model` | Switch the active local model |
| POST | `/api/system/ollama/start` | Start Ollama if it is not running |
| POST | `/api/system/ollama/stop` | Stop the Ollama process started by elevyn.log |
| GET | `/api/system/pulse` | Resource history since backend start |
| POST | `/api/tasks/{task_id}/approve` | Approve pending subtasks |
| POST | `/api/tasks/{task_id}/cancel` | Cancel pending subtasks |
| POST | `/api/terminal/assist` | Ask local Ollama to propose commands (never executes) |
| GET | `/api/terminal/info` | Terminal capabilities, shells, limits and policy |
| GET | `/api/terminal/sessions` | List terminal sessions |
| POST | `/api/terminal/sessions` | Create a real PTY terminal session |
| GET | `/api/terminal/sessions/{session_id}` | Get terminal session metadata |
| DELETE | `/api/terminal/sessions/{session_id}` | Close a terminal session and its process tree |
| POST | `/api/terminal/sessions/{session_id}/cancel` | Send Ctrl+C to cancel input or the foreground command |
| POST | `/api/terminal/sessions/{session_id}/input` | Write input to a terminal session |
| GET | `/api/terminal/sessions/{session_id}/output` | Get the in-memory output ring for a session |
| POST | `/api/terminal/sessions/{session_id}/resize` | Resize a terminal session PTY |
| GET | `/api/terminal/workspace` | List directories inside the approved workspace |
| POST | `/api/terminal/approvals` | Create a pending terminal command approval request |
| GET | `/api/terminal/approvals/{approval_id}` | Get one approval request |
| POST | `/api/terminal/approvals/{approval_id}/approve` | Approve (and by default run once) a pending request |
| POST | `/api/terminal/approvals/{approval_id}/cancel` | Cancel a pending request or abort an in-flight execution |
| POST | `/api/terminal/approvals/{approval_id}/diagnose` | Ask local Ollama to diagnose an executed/failed request |
| POST | `/api/terminal/approvals/{approval_id}/execute` | Execute an already-approved request |
| POST | `/api/terminal/approvals/{approval_id}/reject` | Reject a pending request |

### Tools
| Method | Path | Description |
|---|---|---|
| GET | `/api/tools` | List tools |
| POST | `/api/tools` | Create a tool |
| GET | `/api/tools/{tool_id}` | Get a tool |
| PATCH | `/api/tools/{tool_id}` | Update a tool |
| DELETE | `/api/tools/{tool_id}` | Delete a tool |
| POST | `/api/tools/{tool_id}/execute` | Execute a tool |
| GET | `/api/tools/executions` | List all tool executions |
| GET | `/api/tools/{tool_id}/executions` | List tool executions |

### Vault
| Method | Path | Description |
|---|---|---|
| GET | `/api/vault/audit` | List vault audit events |
| GET | `/api/vault/secrets` | List vault secrets (masked) |
| PUT | `/api/vault/secrets/{name}` | Create or update a vault secret |
| DELETE | `/api/vault/secrets/{name}` | Delete a vault secret |

### Conversations
| Method | Path | Description |
|---|---|---|
| GET | `/api/conversations` | List conversations |
| POST | `/api/conversations` | Create a conversation |
| GET | `/api/conversations/{conversation_id}` | Get a conversation |
| PATCH | `/api/conversations/{conversation_id}` | Update a conversation |
| DELETE | `/api/conversations/{conversation_id}` | Delete a conversation |
| GET | `/api/conversations/{conversation_id}/messages` | List messages |
| POST | `/api/conversations/{conversation_id}/messages` | Send a message |
| POST | `/api/conversations/{conversation_id}/messages/stop` | Stop message generation |
| POST | `/api/conversations/{conversation_id}/messages/stream` | Stream assistant response |

### ARTEX
| Method | Path | Description |
|---|---|---|
| GET | `/api/artex/capabilities` | ARTEX capability compatibility matrix |
| GET | `/api/artex/status` | ARTEX service status |
| POST | `/api/artex/sync-plan` | Plan an idempotent ARTEX sync |

### Backup
| Method | Path | Description |
|---|---|---|
| GET | `/api/backup` | List backups |
| POST | `/api/backup` | Create a backup |
| POST | `/api/backup/restore` | Restore from backup (400/409 for invalid/traversal filenames) |

### AI Chat
| Method | Path | Description |
|---|---|---|
| POST | `/api/chat` | Send a chat message |
| POST | `/api/chat/stop` | Stop active generation |
| POST | `/api/chat/stream` | Stream assistant response |

### Guard & Guardrails
| Method | Path | Description |
|---|---|---|
| GET | `/api/guard/policies` | List guard policies |
| POST | `/api/guard/policies` | Create a guard policy |
| GET | `/api/guard/policies/{policy_id}` | Get a guard policy |
| PATCH | `/api/guard/policies/{policy_id}` | Update a guard policy |
| DELETE | `/api/guard/policies/{policy_id}` | Delete a guard policy |
| GET | `/api/guard/tasks` | List guard tasks |
| POST | `/api/guard/tasks` | Create a budgeted guard task |
| GET | `/api/guard/tasks/{task_id}` | Get a guard task |
| PATCH | `/api/guard/tasks/{task_id}` | Update a guard task |
| GET | `/api/guard/tasks/{task_id}/budget` | Check task budget status |
| POST | `/api/guard/tasks/{task_id}/usage` | Record task token/turn usage |
| POST | `/api/guard/evaluate` | Evaluate an action against guard policy |

### Editor & Localization
| Method | Path | Description |
|---|---|---|
| GET | `/api/search` | Global search |
| GET | `/api/search/conversations` | Search conversations |
| GET | `/api/search/messages` | Search messages |
| GET | `/api/search/projects` | Search projects |

### VPN & Network
Already covered above under VPN section.

## 3.2 Response Codes Summary

| Code | Meaning | When |
|---|---|---|
| 200 | OK | Standard GET responses |
| 201 | Created | POST for create operations |
| 204 | No Content | DELETE operations |
| 400 | Bad Request | Invalid input, traversal attempts, non-OK API responses |
| 401 | Unauthorized | Not implemented in QA mode |
| 403 | Forbidden | Non-loopback origin requests |
| 404 | Not Found | Unknown routes, missing resources |
| 409 | Conflict | Duplicate local-project path, existing relationships |
| 422 | Unprocessable Entity | Invalid settings values, out-of-range parameters, unknown keys |
| 500 | Internal Server Error | Unhandled exceptions (should be 0 in QA) |

## 3.3 CORS & Origin Protection

- All API routes require `Origin` header from loopback origins (`localhost`, `127.0.0.1`, `::1`, `testserver`)
- Non-loopback origins receive 403 `origin_forbidden`
- OPTIONS preflight handled directly for loopback origins (200 with proper CORS headers)
- Frontend at `http://localhost:3000` is the expected origin

## 3.4 API Security Checks (completed)

- Settings PATCH with unknown keys → **422** with `{"detail":"Invalid settings: unknown setting '...'","type":"invalid_settings","errors":["unknown setting '...'"]}`
- Settings PATCH with out-of-range values → **422** with detail message
- Settings PATCH with non-boolean boolean → **422**
- Duplicate local-project registration → **409** with `detail: {type: "duplicate_path", existing_project_id: "<id>"}`
- OSINT JSON roundtrip (observation + evidence creation) → **201** with proper schema
- `/docs` → **307** redirect to `/api/docs`
- `/openapi.json` → **307** redirect to `/api/openapi.json`
- `/redoc` → **307** redirect to `/api/redoc`
