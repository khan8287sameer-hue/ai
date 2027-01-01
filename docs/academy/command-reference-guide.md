# Command Reference Guide

**Source:** All 160+ API endpoints from the QA backend at `127.0.0.1:8010`  
**Base URL:** `http://127.0.0.1:8010/api/` (loopback only)  
**CORS:** Loopback Origin protection; non-loopback → 403 `origin_forbidden`

## 1. Health and Status

### GET `/api/health`

**Description:** Application health check.

**Response:**
```json
{
  "status": "ok",
  "version": "0.1.0",
  "environment": "development"
}
```

**Example:**
```bash
curl http://127.0.0.1:8010/api/health
```

### GET `/api/runtime/status`

**Description:** Ollama runtime status.

**Response:**
```json
{
  "ollama_connected": true,
  "current_model": "qwen3.5:4b",
  "active_models": ["qwen3.5:4b"]
}
```

**Example:**
```bash
curl http://127.0.0.1:8010/api/runtime/status
```

### GET `/api/system/pulse`

**Description:** Resource history since backend start.

**Response:** Time-series data of resource usage (CPU, memory, etc.).

**Example:**
```bash
curl http://127.0.0.1:8010/api/system/pulse
```

### GET `/api/system/telemetry`

**Description:** Live local system telemetry.

**Response:** Real-time telemetry data (resource metrics, etc.).

**Example:**
```bash
curl http://127.0.0.1:8010/api/system/telemetry
```

## 2. Settings

### GET `/api/settings`

**Description:** Get application settings.

**Response:** See Settings Academy guide for full schema (10 known keys).

**Example:**
```bash
curl http://127.0.0.1:8010/api/settings
```

### PATCH `/api/settings`

**Description:** Update application settings.

**Request:**
```json
{
  "settings": {
    "temperature": "0.5",
    "thinking_enabled": "true"
  }
}
```

**Responses:**
- `200` — settings updated successfully
- `422` — invalid settings (unknown key, out-of-range value, wrong boolean format)

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/settings \
  -H "Content-Type: application/json" \
  -d '{"settings": {"temperature": "0.5"}}'
```

### POST `/api/settings/reset`

**Description:** Reset settings to factory defaults.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/settings/reset
```

## 3. Local Projects

### GET `/api/local-projects`

**Description:** List local projects.

**Response:**
```json
{
  "projects": [
    {"name": "QA Project Alpha", "description": "Isolated QA fixture project", "id": 1, ...}
  ],
  "total": 1
}
```

**Example:**
```bash
curl http://127.0.0.1:8010/api/local-projects
```

### POST `/api/local-projects`

**Description:** Register a local project.

**Request:**
```json
{
  "name": "My Project",
  "absolute_path": "/path/to/project"
}
```

**Responses:**
- `201` — project created
- `409` — duplicate path (project already registered at that path)

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/local-projects \
  -H "Content-Type: application/json" \
  -d '{"name":"My Project","absolute_path":"/tmp/qa-project"}'
```

### POST `/api/local-projects/pick-folder`

**Description:** Open native folder picker dialog.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/local-projects/pick-folder
```

### POST `/api/local-projects/validate-path`

**Description:** Validate a local project path.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/local-projects/validate-path \
  -H "Content-Type: application/json" \
  -d '{"path": "/tmp/qa-project"}'
```

### GET `/api/local-projects/{project_id}`

**Description:** Get a local project by ID.

**Example:**
```bash
curl http://127.0.0.1:8010/api/local-projects/1
```

### PATCH `/api/local-projects/{project_id}`

**Description:** Update a local project.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/local-projects/1 \
  -H "Content-Type: application/json" \
  -d '{"name":"Updated Name"}'
```

### DELETE `/api/local-projects/{project_id}`

**Description:** Unregister a local project.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/local-projects/1
```

### POST `/api/local-projects/{project_id}/verify`

**Description:** Verify a local project directory.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/local-projects/1/verify
```

## 4. OSINT

### GET `/api/osint/investigations`

**Description:** List OSINT investigations.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/investigations
```

### POST `/api/osint/investigations`

**Description:** Create an OSINT investigation.

**Request:**
```json
{
  "name": "QA OSINT Investigation",
  "target": "example.com",
  "investigation_type": "passive",
  "target_type": "domain",
  "authorization_status": "authorized",
  "scope_definition": ["example.com"],
  "collection_mode": "passive"
}
```

**Response:** `201` with investigation ID.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/investigations \
  -H "Content-Type: application/json" \
  -d '{"name":"QA OSINT Investigation","target":"example.com"}'
```

### GET `/api/osint/observations`

**Description:** List OSINT observations.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/observations
```

### POST `/api/osint/observations`

**Description:** Create an OSINT observation.

**Request:**
```json
{
  "investigation_id": "inv_abc123",
  "observation_type": "raw",
  "raw_observation": "domain example.com resolves to 93.184.216.34",
  "source": "manual",
  "collector_name": "pytest",
  "confidence": "medium"
}
```

**Response:** `201` with observation data.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/observations \
  -H "Content-Type: application/json" \
  -d '{"investigation_id":"inv_abc123","observation_type":"raw","raw_observation":"domain example.com resolves to 93.184.216.34","source":"manual","collector_name":"pytest","confidence":"medium"}'
```

### GET `/api/osint/evidence`

**Description:** List OSINT evidence items.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/evidence
```

### POST `/api/osint/evidence`

**Description:** Create an OSINT evidence item.

**Request:**
```json
{
  "investigation_id": "inv_abc123",
  "evidence_type": "note",
  "original_observation": "domain example.com resolves to 93.184.216.34",
  "collector_name": "pytest",
  "confidence": "high"
}
```

**Response:** `201` with evidence data including `metadata` (dict) and `tags` (list).

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/evidence \
  -H "Content-Type: application/json" \
  -d '{"investigation_id":"inv_abc123","evidence_type":"note","original_observation":"domain example.com resolves to 93.184.216.34","collector_name":"pytest","confidence":"high"}'
```

### GET `/api/osint/entities`

**Description:** List OSINT entities.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/entities
```

### POST `/api/osint/entities`

**Description:** Create an OSINT entity.

**Request:**
```json
{
  "investigation_id": "inv_abc123",
  "entity_type": "domain",
  "entity_value": "example.com",
  "normalized_value": "example.com"
}
```

**Response:** `201` with entity data.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/entities \
  -H "Content-Type: application/json" \
  -d '{"investigation_id":"inv_abc123","entity_type":"domain","entity_value":"example.com"}'
```

### GET `/api/osint/collection-jobs`

**Description:** List collection jobs.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/collection-jobs
```

### POST `/api/osint/collection-jobs`

**Description:** Create a collection job.

**Request:**
```json
{
  "name": "QA Collection Job",
  "description": "Passive OSINT collection job",
  "target": "example.com",
  "target_type": "domain",
  "authorization_status": "pending"
}
```

**Response:** `201` with job ID.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/collection-jobs \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Collection Job","description":"Passive OSINT collection job","target":"example.com"}'
```

### POST `/api/osint/collection-jobs/{job_id}/authorize`

**Description:** Authorize a collection job.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/collection-jobs/job_abc/authorize
```

### GET `/api/osint/dashboard`

**Description:** OSINT dashboard summary.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/dashboard
```

### GET `/api/osint/provider-configs`

**Description:** List OSINT provider configurations.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/provider-configs
```

### POST `/api/osint/provider-configs`

**Description:** Create an OSINT provider configuration.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/provider-configs \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Provider","kind":"rdap","base_url":"https://rdap.example.com"}'
```

### GET `/api/osint/relationships`

**Description:** List OSINT relationships.

**Example:**
```bash
curl http://127.0.0.1:8010/api/osint/relationships
```

### POST `/api/osint/relationships`

**Description:** Create an OSINT relationship.

**Request:**
```json
{
  "source_entity_id": 1,
  "target_entity_id": 2,
  "relationship_type": "resolves_to"
}
```

**Response:** `201` with relationship data.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/osint/relationships \
  -H "Content-Type: application/json" \
  -d '{"source_entity_id":1,"target_entity_id":2,"relationship_type":"resolves_to"}'
```

## 5. Cybersecurity

### GET `/api/cybersecurity/assessments`

**Description:** List security assessments.

**Example:**
```bash
curl http://127.0.0.1:8010/api/cybersecurity/assessments
```

### POST `/api/cybersecurity/assessments`

**Description:** Create a security assessment.

**Request:**
```json
{
  "name": "QA Cyber Assessment",
  "description": "QA fixture",
  "domain": "reconnaissance",
  "target": "example.com",
  "authorized_scope": "local_lab",
  "permitted_operations": ["passive_recon"],
  "rate_limit_per_minute": 10,
  "max_duration_seconds": 300
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/assessments \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Cyber Assessment","description":"QA fixture","domain":"reconnaissance","target":"example.com","authorized_scope":"local_lab","permitted_operations":["passive_recon"],"rate_limit_per_minute":10,"max_duration_seconds":300}'
```

### GET `/api/cybersecurity/assets`

**Description:** List discovered assets.

**Example:**
```bash
curl http://127.0.0.1:8010/api/cybersecurity/assets
```

### POST `/api/cybersecurity/assets`

**Description:** Create a discovered asset.

**Request:**
```json
{
  "name": "example-asset",
  "type": "server",
  "host": "93.184.216.34",
  "tags": ["web", "production"]
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/assets \
  -H "Content-Type: application/json" \
  -d '{"name":"example-asset","type":"server","host":"93.184.216.34","tags":["web","production"]}'
```

### GET `/api/cybersecurity/findings`

**Description:** List security findings.

**Example:**
```bash
curl http://127.0.0.1:8010/api/cybersecurity/findings
```

### POST `/api/cybersecurity/findings`

**Description:** Create a security finding.

**Request:**
```json
{
  "description": "Potential XSS vulnerability",
  "severity": "high",
  "key": "vuln-xss-example",
  "remediation": "Input validation and output encoding"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/findings \
  -H "Content-Type: application/json" \
  -d '{"description":"Potential XSS vulnerability","severity":"high","key":"vuln-xss-example","remediation":"Input validation and output encoding"}'
```

### POST `/api/cybersecurity/scans`

**Description:** Create a loopback-only security scan.

**Request:**
```json
{
  "name": "QA Security Scan",
  "description": "Loopback-only scan for QA purposes",
  "target": "127.0.0.1",
  "operations": ["port_scan"],
  "rate_limit_per_minute": 10,
  "max_duration_seconds": 60
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/scans \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Security Scan","description":"Loopback-only scan","target":"127.0.0.1","operations":["port_scan"],"rate_limit_per_minute":10,"max_duration_seconds":60}'
```

### GET `/api/cybersecurity/scopes`

**Description:** List security scope policies.

**Example:**
```bash
curl http://127.0.0.1:8010/api/cybersecurity/scopes
```

### POST `/api/cybersecurity/scopes`

**Description:** Create a security scope policy.

**Request:**
```json
{
  "name": "local_lab_scope",
  "target_type": "domain",
  "target_value": "example.com",
  "allowed_operations": ["passive_recon"],
  "rate_limit_per_minute": 10
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/scopes \
  -H "Content-Type: application/json" \
  -d '{"name":"local_lab_scope","target_type":"domain","target_value":"example.com","allowed_operations":["passive_recon"],"rate_limit_per_minute":10}'
```

### GET `/api/cybersecurity/skills`

**Description:** List cybersecurity skills.

**Example:**
```bash
curl http://127.0.0.1:8010/api/cybersecurity/skills
```

### POST `/api/cybersecurity/skills`

**Description:** Register a cybersecurity skill.

**Request:**
```json
{
  "name": "New Skill",
  "description": "A new cybersecurity skill",
  "category": "code-security",
  "difficulty": "advanced",
  "required_tools": ["nmap", "nikto"]
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/cybersecurity/skills \
  -H "Content-Type: application/json" \
  -d '{"name":"New Skill","description":"A new cybersecurity skill","category":"code-security","difficulty":"advanced","required_tools":["nmap","nikto"]}'
```

## 6. Agents and Orchestration

### GET `/api/agents`

**Description:** List agents.

**Example:**
```bash
curl http://127.0.0.1:8010/api/agents
```

### POST `/api/agents`

**Description:** Create an agent.

**Request:**
```json
{
  "name": "My Agent",
  "description": "An agent for elevated tasks",
  "instructions": "Collect public-source evidence only. Cite sources and timestamps, and report unknowns honestly.",
  "model": "qwen3.5:4b",
  "system_prompt": "Collect public-source evidence only.",
  "allowed_tools": ["amass", "crtsh"]
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/agents \
  -H "Content-Type: application/json" \
  -d '{"name":"My Agent","description":"An agent for elevated tasks","instructions":"Collect public-source evidence only. Cite sources and timestamps, and report unknowns honestly.","model":"qwen3.5:4b","system_prompt":"Collect public-source evidence only.","allowed_tools":["amass","crtsh"]}'
```

### GET `/api/agents/{agent_id}`

**Description:** Get an agent by ID.

**Example:**
```bash
curl http://127.0.0.1:8010/api/agents/1
```

### PATCH `/api/agents/{agent_id}`

**Description:** Update an agent.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/agents/1 \
  -H "Content-Type: application/json" \
  -d '{"instructions":"Updated instructions"}'
```

### DELETE `/api/agents/{agent_id}`

**Description:** Delete an agent.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/agents/1
```

### POST `/api/tasks`

**Description:** Decompose a natural language request into an executable plan.

**Request:**
```json
{
  "request": "list files in the workspace"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tasks \
  -H "Content-Type: application/json" \
  -d '{"request":"list files in the workspace"}'
```

### GET `/api/tasks`

**Description:** List task plans.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tasks
```

### GET `/api/tasks/{task_id}`

**Description:** Get one task plan.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tasks/1
```

### POST `/api/tasks/{task_id}/approve`

**Description:** Approve pending subtasks of a plan through the terminal gateway.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tasks/1/approve
```

### POST `/api/tasks/{task_id}/cancel`

**Description:** Cancel pending subtasks of a plan.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tasks/1/cancel
```

### GET `/api/tasks/{task_id}/status`

**Description:** Get the aggregated status of a task plan.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tasks/1/status
```

### POST `/api/jobs`

**Description:** Create and start a multi-agent orchestration job.

**Request:**
```json
{
  "name": "QA Orchestration Job",
  "description": "Test multi-agent orchestration"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/jobs \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Orchestration Job","description":"Test multi-agent orchestration"}'
```

### GET `/api/jobs`

**Description:** List orchestration jobs.

**Example:**
```bash
curl http://127.0.0.1:8010/api/jobs
```

### GET `/api/jobs/{job_id}`

**Description:** Get a single orchestration job.

**Example:**
```bash
curl http://127.0.0.1:8010/api/jobs/1
```

### DELETE `/api/jobs/{job_id}`

**Description:** Delete a finished orchestration job.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/jobs/1
```

### POST `/api/jobs/{job_id}/cancel`

**Description:** Cancel an orchestration job.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/jobs/1/cancel
```

## 7. Agents and Orchestration (continued)

### GET `/api/jobs/{job_id}/cancel`

**Description:** Cancel a finished orchestration job.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/jobs/1/cancel
```

## 7. MCP and Integrations

### GET `/api/mcp/servers`

**Description:** List MCP servers.

**Example:**
```bash
curl http://127.0.0.1:8010/api/mcp/servers
```

### POST `/api/mcp/servers`

**Description:** Create an MCP server.

**Request:**
```json
{
  "name": "QA MCP Server",
  "description": "QA MCP server for testing",
  "command": "python",
  "args": ["-V"],
  "requires_approval": true,
  "enabled": false
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/mcp/servers \
  -H "Content-Type: application/json" \
  -d '{"name":"QA MCP Server","description":"QA MCP server for testing","command":"python","args":["-V"],"requires_approval":true,"enabled":false}'
```

### GET `/api/mcp/servers/{server_id}`

**Description:** Get an MCP server by ID.

**Example:**
```bash
curl http://127.0.0.1:8010/api/mcp/servers/1
```

### POST `/api/mcp/servers/{server_id}/call`

**Description:** Call an MCP tool.

**Request:**
```json
{
  "tool_name": "some_tool",
  "arguments": {"arg1": "value1"}
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/mcp/servers/1/call \
  -H "Content-Type: application/json" \
  -d '{"tool_name":"some_tool","arguments":{"arg1":"value1"}}'
```

### GET `/api/mcp/servers/{server_id}/tools`

**Description:** List discovered tools for an MCP server.

**Example:**
```bash
curl http://127.0.0.1:8010/api/mcp/servers/1/tools
```

### GET `/api/playbooks`

**Description:** List playbooks (seeds builtins).

**Example:**
```bash
curl http://127.0.0.1:8010/api/playbooks
```

### POST `/api/playbooks`

**Description:** Create a custom playbook.

**Request:**
```json
{
  "name": "Dependency & Supply Chain Review",
  "description": "Review dependencies and supply chain risk",
  "category": "security",
  "inputs": [
    {"name": "lockfile", "type": "file"}
  ],
  "seeds": ["Dependency & Supply Chain Review"]
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/playbooks \
  -H "Content-Type: application/json" \
  -d '{"name":"Dependency & Supply Chain Review","description":"Review dependencies and supply chain risk","category":"security","inputs":[{"name":"lockfile","type":"file"}],"seeds":["Dependency & Supply Chain Review"]}'
```

### GET `/api/playbooks/{playbook_id}`

**Description:** Get a playbook by ID.

**Example:**
```bash
curl http://127.0.0.1:8010/api/playbooks/1
```

### PATCH `/api/playbooks/{playbook_id}`

**Description:** Update a playbook.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/playbooks/1 \
  -H "Content-Type: application/json" \
  -d '{"name":"Updated Playbook"}'
```

### DELETE `/api/playbooks/{playbook_id}`

**Description:** Delete a playbook.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/playbooks/1
```

### POST `/api/playbooks/{playbook_id}/render`

**Description:** Render a playbook to markdown.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/playbooks/1/render \
  -H "Content-Type: application/json" \
  -d '{}'
```

## 8. Graph and Knowledge

### GET `/api/graph/{run_id}`

**Description:** Get an exploration graph.

**Example:**
```bash
curl http://127.0.0.1:8010/api/graph/run_abc
```

### POST `/api/graph/{run_id}/nodes`

**Description:** Upsert an exploration graph node.

**Request:**
```json
{
  "label": "Node Label",
  "type": "concept",
  "metadata": {"key": "value"}
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/graph/run_abc/nodes \
  -H "Content-Type: application/json" \
  -d '{"label":"Node Label","type":"concept","metadata":{"key":"value"}}'
```

### GET `/api/graph/{run_id}/nodes`

**Description:** List exploration graph nodes.

**Example:**
```bash
curl http://127.0.0.1:8010/api/graph/run_abc/nodes
```

### GET `/api/knowledge`

**Description:** List or search knowledge documents.

**Example:**
```bash
curl http://127.0.0.1:8010/api/knowledge
```

### POST `/api/knowledge`

**Description:** Create a knowledge document.

**Request:**
```json
{
  "title": "QA Knowledge Doc",
  "content": "Legacy knowledge fixture content for CRUD checks.",
  "category": "qa",
  "tags": ["qa"]
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/knowledge \
  -H "Content-Type: application/json" \
  -d '{"title":"QA Knowledge Doc","content":"Legacy knowledge fixture content for CRUD checks.","category":"qa","tags":["qa"]}'
```

### GET `/api/knowledge/{doc_id}`

**Description:** Get a knowledge document.

**Example:**
```bash
curl http://127.0.0.1:8010/api/knowledge/1
```

### PATCH `/api/knowledge/{doc_id}`

**Description:** Update a knowledge document.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/knowledge/1 \
  -H "Content-Type: application/json" \
  -d '{"title":"Updated Doc"}'
```

### DELETE `/api/knowledge/{doc_id}`

**Description:** Delete a knowledge document.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/knowledge/1
```

## 8. RAG (Retrieval-Augmented Generation)

### GET `/api/rag/stats`

**Description:** Index statistics and embedding capability status.

**Example:**
```bash
curl http://127.0.0.1:8010/api/rag/stats
```

### GET `/api/rag/search`

**Description:** Search indexed knowledge chunks.

**Request:** `?q=search+term` (query parameter)

**Example:**
```bash
curl "http://127.0.0.1:8010/api/rag/search?q=QA+knowledge"
```

### GET `/api/rag/jobs`

**Description:** List ingestion jobs.

**Example:**
```bash
curl http://127.0.0.1:8010/api/rag/jobs
```

### GET `/api/rag/chunks`

**Description:** List indexed chunks (without embeddings).

**Example:**
```bash
curl http://127.0.0.1:8010/api/rag/chunks
```

### DELETE `/api/rag/documents/{document_id}/chunks`

**Description:** Delete all indexed chunks for a document.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/rag/documents/doc_1/chunks
```

### GET `/api/rag/documents/{document_id}/chunks`

**Description:** List indexed chunks for a specific document.

**Example:**
```bash
curl http://127.0.0.1:8010/api/rag/documents/doc_1/chunks
```

### POST `/api/rag/ingest/file`

**Description:** Upload and ingest a file into the chunk index.

**Request:** `multipart/form-data` with file field.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/rag/ingest/file -F "file=@myfile.txt"
```

### POST `/api/rag/ingest/text`

**Description:** Ingest a text document into the chunk index.

**Request:**
```json
{
  "text": "This is a text document to index.",
  "title": "My Document"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/rag/ingest/text \
  -H "Content-Type: application/json" \
  -d '{"text":"This is a text document to index.","title":"My Document"}'
```

### POST `/api/rag/documents/{document_id}/reindex`

**Description:** Rebuild the chunk/embedding index for a document.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/rag/documents/doc_1/reindex
```

## 9. Memory

### GET `/api/memory`

**Description:** List memory entries.

**Example:**
```bash
curl http://127.0.0.1:8010/api/memory
```

### POST `/api/memory`

**Description:** Create a memory entry.

**Request:**
```json
{
  "content": "QA memory: verify backups before restore.",
  "category": "procedure",
  "importance": 4
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/memory \
  -H "Content-Type: application/json" \
  -d '{"content":"QA memory: verify backups before restore.","category":"procedure","importance":4}'
```

### DELETE `/api/memory`

**Description:** Clear all memory entries.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/memory
```

### GET `/api/memory/retrieve`

**Description:** Retrieve relevant memories.

**Request:** `?query=search+term` (query parameter)

**Example:**
```bash
curl "http://127.0.0.1:8010/api/memory/retrieve?query=backup"
```

### POST `/api/memory/search`

**Description:** Search memory entries.

**Request:**
```json
{
  "query": "backup procedure"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/memory/search \
  -H "Content-Type: application/json" \
  -d '{"query":"backup procedure"}'
```

### GET `/api/memory/{entry_id}`

**Description:** Get a memory entry.

**Example:**
```bash
curl http://127.0.0.1:8010/api/memory/1
```

### PATCH `/api/memory/{entry_id}`

**Description:** Update a memory entry.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/memory/1 \
  -H "Content-Type: application/json" \
  -d '{"importance": 5}'
```

### DELETE `/api/memory/{entry_id}`

**Description:** Delete a memory entry.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/memory/1
```

## 10. VPN

### GET `/api/vpn/status`

**Description:** VPN status.

**Example:**
```bash
curl http://127.0.0.1:8010/api/vpn/status
```
**Response:** `{"enabled_setting": false, "wireguard_installed": false, "tunnel_running": false, ...}`

### GET `/api/vpn/peers`

**Description:** List VPN peers.

**Example:**
```bash
curl http://127.0.0.1:8010/api/vpn/peers
```

### POST `/api/vpn/peers`

**Description:** Create a VPN peer.

**Request:**
```json
{
  "name": "peer1",
  "public_key": "base64encodedkey",
  "listen_port": "51820",
  "address": "10.8.0.2/24",
  "dns": "1.1.1.1"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/vpn/peers \
  -H "Content-Type: application/json" \
  -d '{"name":"peer1","public_key":"base64encodedkey","listen_port":"51820","address":"10.8.0.2/24","dns":"1.1.1.1"}'
```

### GET `/api/vpn/server-config`

**Description:** Download the server WireGuard config.

**Example:**
```bash
curl http://127.0.0.1:8010/api/vpn/server-config
```

### POST `/api/vpn/toggle`

**Description:** Turn the VPN tunnel on or off.

**Request:**
```json
{
  "action": "toggle"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/vpn/toggle \
  -H "Content-Type: application/json" \
  -d '{"action":"toggle"}'
```

## 11. System

### PUT `/api/system/model`

**Description:** Switch the active local model.

**Request:**
```json
{
  "model_name": "qwen3.5:4b"
}
```

**Example:**
```bash
curl -X PUT http://127.0.0.1:8010/api/system/model \
  -H "Content-Type: application/json" \
  -d '{"model_name":"qwen3.5:4b"}'
```

### POST `/api/system/ollama/start`

**Description:** Start Ollama if it is not running.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/system/ollama/start
```

### POST `/api/system/ollama/stop`

**Description:** Stop the Ollama process started by elevyn.log.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/system/ollama/stop
```

### GET `/api/system/pulse`

**Description:** Resource history since backend start.

**Example:**
```bash
curl http://127.0.0.1:8010/api/system/pulse
```

### GET `/api/system/telemetry`

**Description:** Live local system telemetry.

**Example:**
```bash
curl http://127.0.0.1:8010/api/system/telemetry
```

## 12. Tasks and Approvals

### POST `/api/tasks/{task_id}/approve`

**Description:** Approve pending subtasks of a plan through the terminal gateway.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tasks/1/approve
```

### POST `/api/tasks/{task_id}/cancel`

**Description:** Cancel pending subtasks of a plan.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tasks/1/cancel
```

### GET `/api/terminal/approvals`

**Description:** List terminal approval requests.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/approvals
```

### GET `/api/terminal/approvals/{approval_id}`

**Description:** Get one approval request.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/approvals/1
```

### POST `/api/terminal/approvals`

**Description:** Create a pending terminal command approval request.

**Request:**
```json
{
  "session_id": "sess_abc",
  "command": "dir C:\\elevyn\\workspace"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/approvals \
  -H "Content-Type: application/json" \
  -d '{"session_id":"sess_abc","command":"dir C:\\\\elevyn\\\\workspace"}'
```

### POST `/api/terminal/approvals/{approval_id}/approve`

**Description:** Approve (and by default run once) a pending request.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/approvals/1/approve
```

### POST `/api/terminal/approvals/{approval_id}/cancel`

**Description:** Cancel a pending request or abort an in-flight execution.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/approvals/1/cancel
```

### POST `/api/terminal/approvals/{approval_id}/diagnose`

**Description:** Ask local Ollama to diagnose an executed/failed request.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/approvals/1/diagnose
```

### POST `/api/terminal/approvals/{approval_id}/execute`

**Description:** Execute an already-approved request.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/approvals/1/execute
```

## 13. Terminal

### GET `/api/terminal/info`

**Description:** Terminal capabilities, shells, limits and policy.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/info
```

### GET `/api/terminal/sessions`

**Description:** List terminal sessions.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/sessions
```

### POST `/api/terminal/sessions`

**Description:** Create a real PTY terminal session.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/sessions \
  -H "Content-Type: application/json" \
  -d '{}'
```

### GET `/api/terminal/sessions/{session_id}`

**Description:** Get terminal session metadata.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/sessions/sess_abc
```

### DELETE `/api/terminal/sessions/{session_id}`

**Description:** Close a terminal session and its process tree.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/terminal/sessions/sess_abc
```

### POST `/api/terminal/sessions/{session_id}/cancel`

**Description:** Send Ctrl+C to cancel input or the foreground command.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/sessions/sess_abc/cancel
```

### POST `/api/terminal/sessions/{session_id}/input`

**Description:** Write input to a terminal session.

**Request:**
```json
{
  "input": "command string"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/sessions/sess_abc/input \
  -H "Content-Type: application/json" \
  -d '{"input":"dir"}'
```

### POST `/api/terminal/sessions/{session_id}/resize`

**Description:** Resize a terminal session PTY.

**Request:**
```json
{
  "rows": 40,
  "cols": 120
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/sessions/sess_abc/resize \
  -H "Content-Type: application/json" \
  -d '{"rows":40,"cols":120}'
```

### GET `/api/terminal/sessions/{session_id}/output`

**Description:** Get the in-memory output ring for a session.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/sessions/sess_abc/output
```

### POST `/api/terminal/assist`

**Description:** Ask local Ollama to propose commands (never executes).

**Request:**
```json
{
  "session_id": "sess_abc",
  "prompt": "list files"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/terminal/assist \
  -H "Content-Type: application/json" \
  -d '{"session_id":"sess_abc","prompt":"list files"}'
```

### GET `/api/terminal/audit`

**Description:** Redacted terminal audit log.

**Example:**
```bash
curl http://127.0.0.1:8010/api/terminal/audit
```

## 14. Tools

### GET `/api/tools`

**Description:** List tools.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tools
```

### POST `/api/tools`

**Description:** Create a tool.

**Request:**
```json
{
  "name": "New Tool",
  "category": "code",
  "description": "A new tool for elevyn.log",
  "schema": {"type": "object", "properties": {}},
  "health": "operational"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tools \
  -H "Content-Type: application/json" \
  -d '{"name":"New Tool","category":"code","description":"A new tool for elevyn.log","schema":{"type":"object","properties":{}},"health":"operational"}'
```

### GET `/api/tools/{tool_id}`

**Description:** Get a tool.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tools/ping
```

### PATCH `/api/tools/{tool_id}`

**Description:** Update a tool.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/tools/ping \
  -H "Content-Type: application/json" \
  -d '{"health":"unsupported"}'
```

### DELETE `/api/tools/{tool_id}`

**Description:** Delete a tool.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/tools/ping
```

### POST `/api/tools/{tool_id}/execute`

**Description:** Execute a tool.

**Request:**
```json
{}
```

**Responses:**
- `200` — tool executed successfully (operational, no approval needed)
- `202` — awaiting approval (approval-gated tool)
- `409` — skill_not_wired (tool not installed/unsupported/missing dependency)
- `400` — input failed schema validation

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tools/ping/execute \
  -H "Content-Type: application/json" \
  -d '{}'
```

### GET `/api/tools/executions`

**Description:** List all tool executions.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tools/executions
```

### GET `/api/tools/{tool_id}/executions`

**Description:** List tool executions for a specific tool.

**Example:**
```bash
curl http://127.0.0.1:8010/api/tools/ping/executions
```

### POST `/api/tools/{tool_id}/health`

**Description:** Re-detect tool status.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/tools/ping/health \
  -H "Content-Type: application/json" \
  -d '{}'
```

## 15. Vault

### GET `/api/vault/audit`

**Description:** List vault audit events.

**Example:**
```bash
curl http://127.0.0.1:8010/api/vault/audit
```

### GET `/api/vault/secrets`

**Description:** List vault secrets (masked).

**Example:**
```bash
curl http://127.0.0.1:8010/api/vault/secrets
```

### PUT `/api/vault/secrets/{name}`

**Description:** Create or update a vault secret.

**Request:**
```json
{
  "value": "secret-value",
  "masked": true
}
```

**Example:**
```bash
curl -X PUT http://127.0.0.1:8010/api/vault/secrets/mysecret \
  -H "Content-Type: application/json" \
  -d '{"value":"secret-value","masked":true}'
```

### DELETE `/api/vault/secrets/{name}`

**Description:** Delete a vault secret.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/vault/secrets/mysecret
```

### PUT `/api/vault/secrets/{name}`

**Description:** Put a vault secret (alias for create/update).

## 16. Conversations

### GET `/api/conversations`

**Description:** List conversations.

**Example:**
```bash
curl http://127.0.0.1:8010/api/conversations
```

### POST `/api/conversations`

**Description:** Create a conversation.

**Request:**
```json
{
  "title": "QA Conversation",
  "model": "qwen3.5:4b",
  "project_id": 1
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/conversations \
  -H "Content-Type: application/json" \
  -d '{"title":"QA Conversation","model":"qwen3.5:4b","project_id":1}'
```

### GET `/api/conversations/{conversation_id}`

**Description:** Get a conversation.

**Example:**
```bash
curl http://127.0.0.1:8010/api/conversations/1
```

### PATCH `/api/conversations/{conversation_id}`

**Description:** Update a conversation.

**Example:**
```bash
curl -X PATCH http://127.0.0.1:8010/api/conversations/1 \
  -H "Content-Type: application/json" \
  -d '{"title":"Updated Conversation"}'
```

### DELETE `/api/conversations/{conversation_id}`

**Description:** Delete a conversation.

**Example:**
```bash
curl -X DELETE http://127.0.0.1:8010/api/conversations/1
```

### GET `/api/conversations/{conversation_id}/messages`

**Description:** List messages.

**Example:**
```bash
curl http://127.0.0.1:8010/api/conversations/1/messages
```

### POST `/api/conversations/{conversation_id}/messages`

**Description:** Send a message.

**Request:**
```json
{
  "role": "user",
  "content": "Hello, how are you?"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/conversations/1/messages \
  -H "Content-Type: application/json" \
  -d '{"role":"user","content":"Hello, how are you?"}'
```

### POST `/api/conversations/{conversation_id}/messages/stop`

**Description:** Stop active generation.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/conversations/1/messages/stop
```

### POST `/api/conversations/{conversation_id}/messages/stream`

**Description:** Stream assistant response.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/conversations/1/messages/stream \
  -H "Content-Type: application/json" \
  -d '{"continue": true}'
```

## 17. ARTEX

### GET `/api/artex/status`

**Description:** ARTEX service status.

**Example:**
```bash
curl http://127.0.0.1:8010/api/artex/status
```
**Response:** `{"ok": true, "ready": true}`

### GET `/api/artex/capabilities`

**Description:** ARTEX capability compatibility matrix.

**Example:**
```bash
curl http://127.0.0.1:8010/api/artex/capabilities
```
**Response:** 30-row matrix with class assignments B, C, D, E, F, G

### POST `/api/artex/sync-plan`

**Description:** Plan an idempotent ARTEX sync.

**Request:**
```json
{
  "sync_type": "full",
  "force": false
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/artex/sync-plan \
  -H "Content-Type: application/json" \
  -d '{"sync_type":"full","force":false}'
```

## 18. Backup

### GET `/api/backup`

**Description:** List backups.

**Example:**
```bash
curl http://127.0.0.1:8010/api/backup
```
**Response:** `{"backups": [{"filename": "elevyn_backup_2026-12-30", "created_at": "2026-12-30T14:00:00", "size": 1495040}]}`

### POST `/api/backup`

**Description:** Create a backup.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/backup
```

### POST `/api/backup/restore`

**Description:** Restore from backup.

**Example:**
```bash
curl -X POST "http://127.0.0.1:8010/api/backup/restore?filename=elevyn_backup_2026-12-30"
```

**Responses:**
- `200` — database restored
- `400` — traversal filename (`../../elevyn.db`)
- `409` — non-existent filename

## 19. AI Chat

### POST `/api/chat`

**Description:** Send a chat message.

**Request:**
```json
{
  "message": "Hello, tell me about elevyn.log"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"Hello, tell me about elevyn.log"}'
```

### POST `/api/chat/stop`

**Description:** Stop active generation.

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/chat/stop
```

## 19. Guard

### GET `/api/guard/policies`

**Description:** List guard policies.

**Example:**
```bash
curl http://127.0.0.1:8010/api/guard/policies
```

### POST `/api/guard/policies`

**Description:** Create a guard policy.

**Request:**
```json
{
  "name": "New Policy",
  "description": "A new guard policy",
  "rules": [{"field": "endpoint", "action": "allow", "pattern": "/api/health"}],
  "action": "allow",
  "enabled": true
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/guard/policies \
  -H "Content-Type: application/json" \
  -d '{"name":"New Policy","description":"A new guard policy","rules":[{"field":"endpoint","action":"allow","pattern":"/api/health"}],"action":"allow","enabled":true}'
```

### POST `/api/guard/evaluate`

**Description:** Evaluate an action against guard policy.

**Request:**
```json
{
  "action": "access_endpoint",
  "endpoint": "/api/cybersecurity/assessments",
  "user_role": "code-security-auditor"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"action":"access_endpoint","endpoint":"/api/cybersecurity/assessments","user_role":"code-security-auditor"}'
```

### GET `/api/guard/tasks`

**Description:** List guard tasks.

**Example:**
```bash
curl http://127.0.0.1:8010/api/guard/tasks
```

### POST `/api/guard/tasks`

**Description:** Create a budgeted guard task.

**Request:**
```json
{
  "name": "New Task",
  "description": "A new guard task",
  "budget": 10,
  "action": "review_endpoint",
  "endpoint": "/api/cybersecurity/assessments"
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/guard/tasks \
  -H "Content-Type: application/json" \
  -d '{"name":"New Task","description":"A new guard task","budget":10,"action":"review_endpoint","endpoint":"/api/cybersecurity/assessments"}'
```

### GET `/api/guard/tasks/{task_id}/budget`

**Description:** Check task budget status.

**Example:**
```bash
curl http://127.0.0.1:8010/api/guard/tasks/1/budget
```

### POST `/api/guard/tasks/{task_id}/usage`

**Description:** Record task token/turn usage.

**Request:**
```json
{
  "task_id": "1",
  "tokens_used": 1
}
```

**Example:**
```bash
curl -X POST http://127.0.0.1:8010/api/guard/tasks/1/usage \
  -H "Content-Type: application/json" \
  -d '{"task_id":"1","tokens_used":1}'
```

## 20. Search

### GET `/api/search`

**Description:** Global search.

**Example:**
```bash
curl "http://127.0.0.1:8010/api/search?q=health"
```

### GET `/api/search/conversations`

**Description:** Search conversations.

**Example:**
```bash
curl "http://127.0.0.1:8010/api/search/conversations?q=qa"
```

### GET `/api/search/messages`

**Description:** Search messages.

**Example:**
```bash
curl "http://127.0.0.1:8010/api/search/messages?q=hello"
```

### GET `/api/search/projects`

**Description:** Search projects.

**Example:**
```bash
curl "http://127.0.0.1:8010/api/search/projects?q=qa+project"
```

## 21. API Conventions

### Origin/CORS

- All API requests must include an `Origin` header from a loopback origin (`localhost`, `127.0.0.1`, `::1`, `testserver`).
- Non-loopback origins receive `403 origin_forbidden`.
- OPTIONS preflight requests are handled directly for loopback origins (200 with proper CORS headers).

### Status Code Summary

| Code | Meaning |
|---|---|
| `200` | OK — standard GET responses, successful updates |
| `201` | Created — POST for create operations |
| `202` | Awaiting Approval — approval-gated tool/execution |
| `204` | No Content — DELETE operations |
| `400` | Bad Request — invalid input, traversal attempts, schema validation failure |
| `401` | Unauthorized — not implemented in QA mode |
| `403` | Forbidden — non-loopback Origin header |
| `404` | Not Found — unknown routes, missing resources |
| `409` | Conflict — duplicate local-project path, skill_not_wired, missing backup filename |
| `422` | Unprocessable Entity — invalid settings values, unknown keys, out-of-range parameters |
| `500` | Internal Server Error — unhandled exceptions (should be 0 in QA) |

### Error Response Format

Most error responses follow this structure:
```json
{
  "detail": {
    "detail": "specific error message",
    "type": "error_type",
    "errors": ["list of error details"]
  }
}
```

**Examples:**
- Settings 422: `{"detail": {"detail": "Invalid settings: unknown setting 'bogus_key'", "type": "invalid_settings", "errors": ["unknown setting 'bogus_key'"]}}`
- Duplicate project 409: `{"detail": {"type": "duplicate_path", "existing_project_id": "1"}}`
- Skill not wired 409: `{"detail": {"type": "skill_not_wired"}}`

### Request Headers

- `Content-Type: application/json` (for POST/PATCH bodies)
- `Origin: http://localhost:3000` or `Origin: http://127.0.0.1` (loopback required)
- `Accept: application/json` (recommended)

### Response Format

Successful JSON responses are typically enclosed in a root object or are direct JSON depending on the endpoint. The health endpoint returns `{"status": "ok", "version": "0.1.0", "environment": "development"}`. Settings return `{"settings": {...}}`. Most other endpoints return the requested data directly or a status confirmation.

## 22. Quick Reference: Most-Used Commands

| Purpose | Command |
|---|---|
| Health check | `curl http://127.0.0.1:8010/api/health` |
| List settings | `curl http://127.0.0.1:8010/api/settings` |
| Update temperature | `curl -X PATCH http://127.0.0.1:8010/api/settings -d '{"settings": {"temperature": "0.5"}}'` |
| Reset settings | `curl -X POST http://127.0.0.1:8010/api/settings/reset` |
| List projects | `curl http://127.0.0.1:8010/api/local-projects` |
| Create project | `curl -X POST http://127.0.0.1:8010/api/local-projects -d '{"name":"P","absolute_path":"/tmp/p"}'` |
| List tools | `curl http://127.0.0.1:8010/api/tools` |
| Execute tool (ping) | `curl -X POST http://127.0.0.1:8010/api/tools/ping/execute -d '{}'` |
| List OSINT investigations | `curl http://127.0.0.1:8010/api/osint/investigations` |
| Create investigation | `curl -X POST http://127.0.0.1:8010/api/osint/investigations -d '{"name":"T","target":"example.com"}'` |
| Check VPN status | `curl http://127.0.0.1:8010/api/vpn/status` |
| ARTEX status | `curl http://127.0.0.1:8010/api/artex/status` |
| List agents | `curl http://127.0.0.1:8010/api/agents` |
| Create agent | `curl -X POST http://127.0.0.1:8010/api/agents -d '{"name":"A","model":"qwen3.5:4b"}'` |
| Create task | `curl -X POST http://127.0.0.1:8010/api/tasks -d '{"request":"list files"}'` |
| Create job | `curl -X POST http://127.0.0.1:8010/api/jobs -d '{"name":"J"}'` |
| Backup | `curl -X POST http://127.0.0.1:8010/api/backup` |
| List findings | `curl http://127.0.0.1:8010/api/cybersecurity/findings` |
