# Security and Integrations Academy Guide

**Source:** elevyn.log backend APIs at `127.0.0.1:8010`; frontend at `http://localhost:3000`  
**Key APIs:** `/api/cybersecurity/*`, `/api/guard/*`, `/api/mcp/*`, `/api/playbooks`, `/api/evidence/*`, `/api/guard/policies`, `/api/guard/tasks`

## 1. Security Center (Cybersecurity)

### 1.1 Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/cybersecurity/assessments` | List security assessments |
| `POST /api/cybersecurity/assessments` | Create a security assessment |
| `GET /api/cybersecurity/assessments/{assessment_id}` | Get a security assessment |
| `PATCH /api/cybersecurity/assessments/{assessment_id}` | Update a security assessment |
| `DELETE /api/cybersecurity/assessments/{assessment_id}` | Delete a security assessment |
| `GET /api/cybersecurity/assessments/{assessment_id}/scopes` | List assessment scope rules |
| `POST /api/cybersecurity/assessments/{assessment_id}/scopes` | Create an assessment scope rule |
| `GET /api/cybersecurity/assets` | List discovered assets |
| `POST /api/cybersecurity/assets` | Create a discovered asset record |
| `GET /api/cybersecurity/assets/{asset_id}` | Get a discovered asset |
| `PATCH /api/cybersecurity/assets/{asset_id}` | Update a discovered asset |
| `GET /api/cybersecurity/findings` | List security findings |
| `POST /api/cybersecurity/findings` | Create a security finding |
| `GET /api/cybersecurity/findings/{finding_id}` | Get a security finding |
| `PATCH /api/cybersecurity/findings/{finding_id}` | Update a security finding |
| `POST /api/cybersecurity/scans` | Create a loopback-only security scan |
| `GET /api/cybersecurity/scans` | List security scans |
| `GET /api/cybersecurity/scans/{scan_id}` | Get a security scan |
| `DELETE /api/cybersecurity/scans/{scan_id}` | Cancel a security scan |
| `GET /api/cybersecurity/scopes` | List security scope policies |
| `POST /api/cybersecurity/scopes` | Create a security scope policy |
| `PATCH /api/cybersecurity/scopes/{scope_id}` | Update a security scope policy |
| `DELETE /api/cybersecurity/scopes/{scope_id}` | Delete a security scope policy |
| `GET /api/cybersecurity/skills` | List cybersecurity skills |
| `POST /api/cybersecurity/skills` | Register a cybersecurity skill |
| `GET /api/cybersecurity/skills/{skill_row_id}` | Get a cybersecurity skill |
| `PATCH /api/cybersecurity/skills/{skill_row_id}` | Update a cybersecurity skill |
| `DELETE /api/cybersecurity/skills/{skill_row_id}` | Delete a cybersecurity skill |
| `GET /api/cybersecurity/tool-executions` | List cybersecurity tool executions |
| `POST /api/cybersecurity/tool-executions` | Log a cybersecurity tool execution |
| `GET /api/cybersecurity/tools` | List cybersecurity tools |
| `POST /api/cybersecurity/tools` | Register a cybersecurity tool |
| `GET /api/cybersecurity/tools/{tool_row_id}` | Get a cybersecurity tool |
| `PATCH /api/cybersecurity/tools/{tool_row_id}` | Update a cybersecurity tool |
| `DELETE /api/cybersecurity/tools/{tool_row_id}` | Delete a cybersecurity tool |
| `GET /api/cybersecurity/threat-intel` | List threat intelligence records |
| `POST /api/cybersecurity/threat-intel` | Create a threat intelligence record |

### 1.2 Execution Workflow

#### Creating an Assessment

```
POST /api/cybersecurity/assessments
{
  "name": "QA Cyber Assessment",
  "description": "QA fixture",
  "domain": "reconnaissance",
  "target": "example.com",
  "authorized_scope": "local_lab",
  "excluded_targets": [],
  "permitted_operations": ["passive_recon"],
  "rate_limit_per_minute": 10,
  "max_duration_seconds": 300
}
→ 201 with assessment ID
```

#### Creating a Finding

```
POST /api/cybersecurity/findings
{
  "description": "Potential vulnerability found",
  "severity": "high",
  "key": "vuln-xss-reflected",
  "remediation": "Input validation and output encoding"
}
→ 201 with finding ID
```

#### Scope Rules

Scope rules delimit what a given assessment or operation may touch. Each scope rule has:
- `rule_name`: human-readable name
- `target_type`: domain, ip, asn, organization, etc.
- `target_value`: the specific target
- `allowed_operations`: e.g., `["passive_recon", "active_scan"]`
- `rate_limit_per_minute`: optional throttling

### 1.3 Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| `403 origin_forbidden` | Non-loopback Origin header | Use `http://localhost:3000`; all cyber APIs at `127.0.0.1:8010` require loopback Origin |
| `422 invalid_settings` | Unknown or out-of-range settings keys | Use only known keys: model, temperature, context_length, max_tokens, top_p, top_k, repeat_penalty, booleans |
| Assessment creation fails | Duplicate name or invalid scope | Check existing assessments; ensure scope rules are valid |
| Tool execution returns `409` | Tool not installed/unsupported/missing dependency | Do not auto-install; document as known limitation |
| Threat intel provider returns error | No API key configured in elevyn | Some threat intel providers (virustotal, otx, abuseipdb) have no wired API key; use elevyn OSINT providers instead |

## 2. Guard Policies and Tasks

### 2.1 Guard Policies

| Endpoint | Description |
|---|---|
| `GET /api/guard/policies` | List guard policies |
| `POST /api/guard/policies` | Create a guard policy |
| `GET /api/guard/policies/{policy_id}` | Get a guard policy |
| `PATCH /api/guard/policies/{policy_id}` | Update a guard policy |
| `DELETE /api/guard/policies/{policy_id}` | Delete a guard policy |

**Policy structure:**
- `name`: human-readable policy name
- `description`: policy description
- `rules`: array of rule definitions (field-level checks, regex, allow/deny lists)
- `action`: `allow`, `deny`, `warn`, `block`
- `priority`: for rule ordering
- `enabled`: whether the policy is active

### 2.2 Guard Tasks

| Endpoint | Description |
|---|---|
| `GET /api/guard/tasks` | List guard tasks |
| `POST /api/guard/tasks` | Create a budgeted guard task |
| `GET /api/guard/tasks/{task_id}` | Get a guard task |
| `PATCH /api/guard/tasks/{task_id}` | Update a guard task |
| `GET /api/guard/tasks/{task_id}/budget` | Check task budget status |
| `POST /api/guard/tasks/{task_id}/usage` | Record task token/turn usage |

**Task structure:**
- `name`: task name
- `description`: task description
- `budget`: token/turn budget (how many times this task can be used)
- `usage_count`: how many times used so far
- `action`: what the task does (e.g., "review endpoint", "check auth flow")
- `enabled`: whether the task is active

### 2.3 Evaluation

```
POST /api/guard/evaluate
{
  "action": "access_endpoint",
  "endpoint": "/api/cybersecurity/assessments",
  "user_role": "code-security-auditor",
  "context": {"session_id": "sess_abc"}
}
→ {"allowed": true, "reason": "policy permits", "restrictions": []}
```

## 3. MCP Servers and Playbooks

### 3.1 MCP Servers

| Endpoint | Description |
|---|---|
| `GET /api/mcp/servers` | List MCP servers |
| `POST /api/mcp/servers` | Create an MCP server |
| `PATCH /api/mcp/servers/{server_id}` | Update an MCP server |
| `DELETE /api/mcp/servers/{server_id}` | Delete an MCP server |
| `POST /api/mcp/servers/{server_id}/call` | Call an MCP tool |
| `POST /api/mcp/servers/{server_id}/connect` | Connect to an MCP server |
| `GET /api/mcp/servers/{server_id}/tools` | List discovered tools for a server |

**MCP Server structure:**
- `id`: server ID
- `name`: server name
- `description`: description
- `command`: e.g., `python`
- `args`: e.g., `["-V"]`
- `secret_refs`: API key references (masked)
- `enabled`: whether the server process is spawned
- `requires_approval`: whether tool calls need approval
- `status`: `connected`, `disconnected`, `error`
- `tools`: list of discovered tools
- `last_error`: last error string (if any)
- `last_connected_at`: timestamp

**MCP Enable Toggle:** Always visible in the UI, with `disabled`/`aria-label`/`data-testid` when no server is configured. Never hidden.

### 3.2 Playbooks

| Endpoint | Description |
|---|---|
| `GET /api/playbooks` | List playbooks (seeds builtins) |
| `POST /api/playbooks` | Create a custom playbook |
| `GET /api/playbooks/{playbook_id}` | Get a playbook |
| `PATCH /api/playbooks/{playbook_id}` | Update a playbook |
| `DELETE /api/playbooks/{playbook_id}` | Delete a playbook |
| `POST /api/playbooks/{playbook_id}/render` | Render a playbook to markdown |

**Playbook structure:**
- `id`: playbook ID
- `name`: playbook name
- `description`: playbook description
- `category`: e.g., `security`
- `inputs`: array of input definitions (name, type, description)
- `seeds`: built-in playbook seeds (e.g., "Dependency & Supply Chain Review")

**Render response:** Markdown output of the playbook.

### 3.3 Execution Workflow

#### Creating a Playbook

```
POST /api/playbooks
{
  "name": "Dependency & Supply Chain Review",
  "description": "Review dependencies and supply chain risk",
  "category": "security",
  "inputs": [
    {"name": "lockfile", "type": "file"},
    {"name": "audit_tool", "type": "string"}
  ],
  "seeds": ["Dependency & Supply Chain Review"]
}
→ 201 with playbook ID
```

#### Rendering a Playbook

```
POST /api/playbooks/{playbook_id}/render
→ 200 with markdown output
```

**Render errors** shown in-dialog via `renderError`.

#### MCP Tool Call

```
POST /api/mcp/servers/{server_id}/call
{
  "tool_name": "some_tool",
  "arguments": {"arg1": "value1"}
}
→ 200 with tool output, or 402 awaiting approval, or 404 tool not found
```

**Approval-gated MCP calls** return `202 awaiting_approval`; the UI shows an "Approve" button.

### 3.4 Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| MCP Enable toggle hidden when no server | UI bug (fixed) | Toggle always visible with disabled/aria-label/data-testid; never hidden |
| `402 awaiting_approval` on MCP call | Tool call is approval-gated | Grant approval via terminal approval gateway |
| Playbook render error in-dialog | Render failure | Error shown in-dialog via `renderError`; check playbook inputs are valid |
| MCP server shows `status: error` | Server process not spawned | Ensure the MCP server command/args can run on this host; check `last_error` |
| `404` on MCP tool call | Tool not discovered for this server | Check `/api/mcp/servers/{server_id}/tools` for available tools |
| Render output empty | Playbook has no inputs/data | Playbooks with only seeds return structured markdown; verify seeds are populated |

## 4. Evidence and Findings

### 4.1 Evidence Assets

| Endpoint | Description |
|---|---|
| `GET /api/evidence/assets` | List security assets |
| `POST /api/evidence/assets` | Create or update a security asset |
| `GET /api/evidence/assets/{asset_id}` | Get a security asset |
| `PATCH /api/evidence/assets/{asset_id}` | Update a security asset |
| `DELETE /api/evidence/assets/{asset_id}` | Delete a security asset |

**Asset structure:**
- `id`: asset ID
- `name`: asset name
- `type`: asset type (e.g., "server", "workstation", "network device")
- `host`: hostname or IP
- `tags`: list of tags
- `metadata`: additional key-value metadata
- `last_seen`: timestamp

### 4.2 Evidence Findings

| Endpoint | Description |
|---|---|
| `GET /api/evidence/findings` | List evidence-backed findings |
| `POST /api/evidence/findings` | Create a finding (deduplicated by key) |
| `GET /api/evidence/findings/{finding_id}` | Get a finding with evidence |
| `PATCH /api/evidence/findings/{finding_id}` | Update a finding |
| `DELETE /api/evidence/findings/{finding_id}` | Delete a finding |
| `POST /api/evidence/findings/{finding_id}/evidence` | Attach evidence to a finding |
| `GET /api/evidence/findings/{finding_id}/report` | Export one finding report |
| `POST /api/evidence/findings/{finding_id}/status` | Set finding status |
| `POST /api/evidence/findings/{finding_id}/verify` | Verify a finding (requires evidence) |

**Finding structure:**
- `id`: finding ID
- `key`: deduplication key
- `description`: finding description
- `severity`: high/medium/low/info
- `status`: open/closed/under_review
- `evidence_hash`: SHA-256 hash of associated evidence
- `created_at`: timestamp
- `updated_at`: timestamp

### 4.3 Report Export

```
GET /api/evidence/findings/{finding_id}/report
→ 200 with PDF/Markdown report
GET /api/evidence/report
→ 200 with full evidence report
```

## 5. Key Takeaways

- **Cybersecurity** has 40+ API endpoints for assessments, assets, findings, scopes, skills, tools, and scans.
- **Guard policies** and **tasks** provide budgeted, auditable security workflows with evaluation.
- **MCP servers** are always visible in the UI; the Enable toggle is disabled/aria-labeled when no server is configured.
- **Playbooks** can be created, updated, and rendered to markdown; render errors shown in-dialog.
- **Evidence assets and findings** are deduplicated by key; findings can be verified, status-set, and exported.
- All APIs require loopback Origin header; non-loopback → 403.
- The full security and integrations API surface is documented in the Command Reference module.

## 6. Known Limitations (from KNOWN_LIMITATIONS.md)

- Most security/recon binaries absent (46 not installed, 1 missing `dnsx`) → 27 tools operational; never auto-install
- Ollama inference may be slow/503 → avoid inference-dependent tests
- ARTEX authenticated UI/workflows not testable: login password/session unknown
- All QA/fixes remain uncommitted on top of `34b4c58`
