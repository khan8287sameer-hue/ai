# ELEVYN.LOG - Master API Reference

**Base URL:** `http://127.0.0.1:8000` (loopback only)  
**Spec:** OpenAPI 3.1.0 at `/api/openapi.json`  
**Auth:** None (local-only; protected by Origin/Host guard and CORS regex)

All error responses use the envelope `{"detail": {"detail": "<message>", "type": "<code>"}}`.

---

## 1. Health & Runtime

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Application health (`{"status": "ok", "version", "environment"}`) |
| GET | `/api/runtime/status` | Ollama runtime status (connected, models, current model) |

---

## 2. AI Providers + Secrets Vault (Power Pack)

### Providers

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/providers` | List all providers (`{providers, total, presets}`). Providers are masked (no plaintext keys). |
| POST | `/api/providers` | Create a provider. Body: `{name, kind, base_url?, api_key?, default_model?, models?, enabled?, extra_headers?}`. Kind presets: ollama, openai, anthropic, google, openrouter, groq, mistral, deepseek, xai, custom. |
| PATCH | `/api/providers/{id}` | Update provider (name, base_url, default_model, models, enabled, api_key, clear_api_key, extra_headers). |
| DELETE | `/api/providers/{id}` | Delete provider + vault secret. Returns `{deleted: true}`. |
| POST | `/api/providers/{id}/test` | Test connectivity (15s timeout). Returns `{ok, status, error, models}`. |
| GET | `/api/providers/chat-models` | Chat model options: `{models: [{provider_id, provider_name, kind, model, label, available}], ollama_connected, default_model}`. |

### Secrets Vault

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/vault/secrets` | List masked secrets (`{secrets, encryption: {os_encryption_available, mode}, total}`). |
| PUT | `/api/vault/secrets/{name}` | Create/update secret. Body: `{value, kind?, hint?}`. Returns masked meta. |
| DELETE | `/api/vault/secrets/{name}` | Delete secret. Returns `{deleted: bool}`. |
| GET | `/api/vault/audit?limit=` | Audit events (`{events, total}`). Hash-chained, append-only. |

**Encryption:** Windows DPAPI via `crypt32` (`CRYPTPROTECT_UI_FORBIDDEN`, entropy `b"elevyn.log.vault.v1"`). On non-Windows or DPAPI failure, falls back to base64 (`insecure_base64`) with an honest warning. `is_os_encryption_available()` reports the mode. Keys are never logged or returned in plaintext.

---

## 3. Chat + Provider Routing + RAG (Power Pack)

### Conversations (extended)

`POST /api/conversations/{id}/messages` and `POST /api/conversations/{id}/messages/stream` now accept an optional `provider_id` field in `ChatRequest`. When `provider_id` is `null` (default), local Ollama is used with existing validation. When set, the request is routed through the provider gateway (OpenAI/Anthropic/Google/etc.).

`POST /api/chat` also accepts `provider_id`.

### RAG (Retrieval-Augmented Generation)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/rag/ingest/text` | Ingest raw text. Body: `{title, content, category?, tags?, source?}`. |
| POST | `/api/rag/ingest/file` | Ingest uploaded file (multipart). Supports .txt/.md/.py/.js/.ts/.json/.csv/.html/.pdf/.docx and more (10 MB cap). |
| POST | `/api/rag/documents/{id}/reindex` | Rebuild chunks + embeddings for an existing document. |
| DELETE | `/api/rag/documents/{id}/chunks` | Delete all chunks for a document. |
| GET | `/api/rag/search?q=&top_k=5&category=&mode=hybrid` | Hybrid keyword (FTS5 BM25) + vector (cosine, RRF k=60) search. |
| GET | `/api/rag/stats` | Index stats: documents, chunks, embedded/pending/unavailable, model, last error. |
| GET | `/api/rag/jobs?limit=50` | Ingestion jobs. |
| GET | `/api/rag/chunks?document_id=&limit=200` | Chunks (no raw embedding). |

**RAG context injection:** When `rag_enabled=true` (default), chat streams prepend retrieved knowledge as a system message with numbered source citations. Falls back gracefully to plain chat if RAG is unavailable.

Embedding model: `nomic-embed-text` via local Ollama (`POST /api/embed`). If Ollama is down or the model is missing, chunks remain keyword-searchable and are marked `unavailable` honestly — no fabricated embeddings.

---

## 4. Guard Engine + Evidence Vault (Power Pack)

### Guard Policies

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/guard/policies` | List policies. |
| POST | `/api/guard/policies` | Create policy (name, scope, allow_network, allowed_tools, blocked_tools, allowed_paths, require_approval, limits, rules). |
| PATCH | `/api/guard/policies/{id}` | Update policy. |
| DELETE | `/api/guard/policies/{id}` | Delete policy. Returns `{deleted: bool}`. |

### Guard Tasks (budgeted)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/guard/tasks` | List tasks (filter by status). |
| POST | `/api/guard/tasks` | Create task (name, kind, policy_id, limits). |
| GET | `/api/guard/tasks/{id}` | Get task + budget info. |
| PATCH | `/api/guard/tasks/{id}` | Update task (status, limits, etc.). Terminal status sets `ended_at`. |
| POST | `/api/guard/tasks/{id}/usage` | Record usage: `{turns, tokens}`. |
| GET | `/api/guard/tasks/{id}/budget` | Budget check: `{allowed, reasons, task}`. |

### Guard Decisions & Evaluation

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/guard/decisions` | List decisions (filter by task_id, decision, action_type). |
| POST | `/api/guard/evaluate` | Evaluate an action without executing: `{actor, action_type, tool_name?, payload?, task_id?, policy_id?}` → `{decision, reasons, policy_id, decision_id}`. Rules: blocked_tools, allowed_tools, network gating, path confinement, require_approval. |

### Evidence Vault (Assets, Findings, Evidence)

| Method | Path | Description |
|--------|------|-------------|
| GET/POST | `/api/evidence/assets` | List/create assets (type, value, source, metadata). |
| PATCH/DELETE | `/api/evidence/assets/{id}` | Update/delete asset. |
| GET | `/api/evidence/findings` | List findings (filter by severity, status, domain, query). |
| POST | `/api/evidence/findings` | Create finding (with optional initial evidence). Returns full finding with nested evidence. |
| GET/PATCH/DELETE | `/api/evidence/findings/{id}` | Get/update/delete finding. |
| POST | `/api/evidence/findings/{id}/evidence` | Add evidence record (command, output, sha256, tool, version, target). |
| POST | `/api/evidence/findings/{id}/verify` | Verify finding (requires at least 1 evidence record). |
| POST | `/api/evidence/findings/{id}/status` | Set status (hypothesis/verified/retest/resolved/false_positive). |
| GET | `/api/evidence/findings/{id}/report?format=markdown\|json` | Export single-finding report (attachment). |
| GET | `/api/evidence/report?format=&severity=&status=` | Export filtered report (attachment). |

### Exploration Graph

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/graph/{run_id}` | Graph: `{run_id, nodes, edges, counts}`. |
| POST | `/api/graph/{run_id}/nodes` | Create node. |
| GET | `/api/graph/{run_id}/nodes?node_type=` | List nodes. |

---

## 5. Code Security Audit (Power Pack)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/code-audit/tools` | Detected tools: bandit, semgrep, gitleaks, pip-audit, npm, trivy (installed bool, version, requires_network, install_hint). Nothing is auto-installed. |
| POST | `/api/code-audit/scans` | Create scan: `{name?, project_id, tools?, allow_network?}`. Network tools require explicit consent. Returns `awaiting_approval` scan; nothing executes yet. |
| GET | `/api/code-audit/scans` | List scans (filter by project_id, status). |
| GET | `/api/code-audit/scans/{id}` | Get scan with parsed summary (steps, tools_used, tools_skipped, tool_errors, severity_counts). |
| GET | `/api/code-audit/scans/{id}/findings` | List findings (filter by severity, tool, status). |
| PATCH | `/api/code-audit/findings/{id}` | Update finding status (open/false_positive/resolved/accepted). |
| POST | `/api/code-audit/scans/{id}/cancel` | Cancel scan (cancels pending approvals). |
| DELETE | `/api/code-audit/scans/{id}` | Delete scan (only in terminal state). |
| GET | `/api/code-audit/scans/{id}/report?format=markdown\|json` | Export scan report (attachment). |

**Execution:** Every scan command is gated by `terminal_approvals.create_approval` → human approves via `POST /api/terminal/approvals/{id}/approve`. Output is parsed by real tool parsers (bandit/semgrep/gitleaks/pip-audit/npm-audit/trivy), secrets are redacted, and findings are promoted to the evidence vault (`sec_assets`/`sec_findings`/`sec_evidence`).

---

## 6. Multi-Agent Orchestration + Learning Lab (Power Pack)

### Agent Jobs

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/jobs` | Create job: `{title?, goal, project_id?, workflow_id?, provider_id?, model?, budget?}`. |
| GET | `/api/jobs` | List jobs (filter by status). |
| GET | `/api/jobs/{id}` | Job detail with tasks, events, artifacts, exploration nodes. |
| POST | `/api/jobs/{id}/cancel` | Cancel job (cancels tasks + pending approvals). |
| DELETE | `/api/jobs/{id}` | Delete job (only terminal state). |

### Workflows

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/workflows` | List workflows (includes 3 builtins: Security Review, Feature Implementation, Research Brief). |
| POST | `/api/workflows` | Create custom workflow. |
| GET/PATCH/DELETE | `/api/workflows/{id}` | Get/update/delete (builtins are read-only). |

### Learning Lab (Evaluations)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/learning/runs` | Create eval run: `{name, description, dataset, models, temperature?, max_tokens?}`. |
| GET | `/api/learning/runs` | List runs. |
| GET | `/api/learning/runs/{id}` | Run detail with results (case × model matrix). |
| POST | `/api/learning/runs/{id}/cancel` | Cancel run. |
| DELETE | `/api/learning/runs/{id}` | Delete run (only terminal state). |

**Honest behavior:** If no AI provider/model is reachable, jobs and eval runs fail with clear errors — never fabricated outputs. File writes produce proposed artifacts only (never written to disk automatically). Terminal commands go through the human approval queue.

---

## 7. Code Editor (Power Pack)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/editor/projects` | List registered local projects (with availability flag). |
| GET | `/api/editor/projects/{id}/tree?path=` | File tree (lazy, ignores .git/node_modules/.venv/etc.). |
| GET | `/api/editor/projects/{id}/file?path=` | Read file (content, language, sha256, mtime, size). |
| PUT | `/api/editor/projects/{id}/file` | Save file: `{path, content, expected_sha256?}`. Conflict detection via sha256 (409). |
| POST | `/api/editor/projects/{id}/file` | Create file: `{path, content?}`. |
| POST | `/api/editor/projects/{id}/folder` | Create folder: `{path}`. |
| POST | `/api/editor/projects/{id}/rename` | Rename: `{from_path, to_path}`. |
| DELETE | `/api/editor/projects/{id}/file?path=` | Delete file/empty folder. |
| GET | `/api/editor/projects/{id}/search?q=&content=false&limit=50` | Search files (filename or content). |
| GET | `/api/editor/projects/{id}/revisions?path=&limit=20` | Audit revisions. |

All operations are restricted to registered local project roots with strict path traversal/symlink escape protection. Every write is audited via `editor_revisions` + `guard_decisions`.

---

## 8. MCP Servers + Playbooks (Power Pack)

### MCP Servers

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/mcp/servers` | List servers (masked: no env values, exposes `env_keys` + `secret_refs` names). |
| POST | `/api/mcp/servers` | Create server: `{name, description?, command, args?, env?, secret_refs?, enabled?, requires_approval?}`. |
| PATCH | `/api/mcp/servers/{id}` | Update server. |
| DELETE | `/api/mcp/servers/{id}` | Delete server (cascade calls). |
| POST | `/api/mcp/servers/{id}/connect` | Connect (stdio JSON-RPC handshake, discover tools). |
| GET | `/api/mcp/servers/{id}/tools` | List discovered tools. |
| POST | `/api/mcp/servers/{id}/call` | Call tool: `{tool_name, arguments?, confirm?}`. Approval-gated if `requires_approval`. |
| GET | `/api/mcp/calls` | List tool calls (filter by server_id, status). |
| GET | `/api/mcp/calls/{id}` | Get call. |
| POST | `/api/mcp/calls/{id}/approve` | Approve + execute pending call. |
| POST | `/api/mcp/calls/{id}/deny` | Deny pending call. |
| POST | `/api/mcp/calls/{id}/cancel` | Cancel pending/approved call. |

**MCP client:** JSON-RPC 2.0 over stdio (`asyncio.create_subprocess_exec`). `.cmd`/`.bat` wrapped with `cmd.exe /c`. Secrets resolved from vault via `secret_refs` (never exposed in errors/logs).

### Playbooks

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/playbooks` | List playbooks (seeds 3 builtins: Local Repository Security Review, Dependency & Supply Chain Review, Knowledge Base Digest). |
| POST | `/api/playbooks` | Create custom playbook. |
| GET/PATCH/DELETE | `/api/playbooks/{id}` | Get/update/delete (builtins read-only). |
| POST | `/api/playbooks/{id}/render` | Render to markdown: `{inputs: {}}` → `{playbook_id, name, markdown, compiled_steps}`. `{{key}}` substitution. Runbook only — no auto-execution. |

---

## 9. Diagnostics + Onboarding (Power Pack)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/diagnostics` | Environment checks: backend, database, ollama, embeddings, terminal, ai_providers, secrets_vault, local_tools, mcp, local_api_guard, workspace_paths, system, sandbox. |
| GET | `/api/diagnostics/onboarding` | Onboarding checklist: `{steps, completed, total, ready}`. |

Each check: `{id, label, status (ok/warn/fail/unavailable), detail, remediation?, data?}`. Probes use short timeouts and never raise — failures are reported honestly.

---

## 10. Tools & Skills Capability Registry (schema v23)

Universal capability registry (`capability_tools`, `capability_skills`, `capability_executions`) with live host detection, metadata (permissions, input/output schemas, risk, timeout, docs, test_status), human-approval-gated binary/Docker execution, SSRF-guarded `http-headers`, workspace-confined `file-info`, and 12 seeded agent role grants. Full reference: `TOOL_ECOSYSTEM_CATALOG.md`, `SKILL_ECOSYSTEM_CATALOG.md`, `AGENT_CAPABILITY_MATRIX.md`, `PLATFORM_USER_GUIDE.md`.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/capabilities/tools?category=&health=&q=&limit=&offset=` | List capability tools (`{tools, total}`); limit 1–500. |
| POST | `/api/capabilities/tools/refresh` | Re-detect all tools on this host (`{summary, tools}`). |
| GET | `/api/capabilities/tools/{tool_id}` | Get one tool with full metadata (schemas, permissions, docs, test_status, health). |
| POST | `/api/capabilities/tools/{tool_id}/health` | Re-detect one tool (fixed catalogue version probe; no user input). |
| POST | `/api/capabilities/tools/{tool_id}/execute` | Body `{inputs: {...}, approval_id?: int}`. Binary/Docker tools create a pending terminal approval (`202 awaiting_approval`); API/internal tools run in-process; refusals return 409 with `{detail, type, ...}`. Returns execution record. |
| GET | `/api/capabilities/skills?category=&q=` | List capability skills (`{skills, total}`). |
| GET | `/api/capabilities/skills/{skill_id}` | Get one skill with metadata, required/missing tools, workflow steps. |
| POST | `/api/capabilities/skills/{skill_id}/execute` | Body `{inputs: {...}}`. Runs a wired workflow only when non-empty and all declared required tools + step tools are operational; otherwise 409 `skill_not_wired` / `missing_tools` / `approval_required`. Executions recorded. |
| GET | `/api/capabilities/executions?kind=&tool_id=&skill_id=&limit=` | Execution audit history (limit 1–200). |
| GET | `/api/capabilities/agents` | 12 capability role grants (`{agents: [{role, name, agent_db_id, tools, skills}], total}`). |
| GET | `/api/capabilities/summary` | Tool totals/by_health/by_category, skill totals, recent executions, mapped role count. |

- **Errors:** `{"detail": {"detail": "<message>", "type": "<code>", ...}}` (e.g. `ssrf_blocked`, `path_outside_workspace`, `approval_pending`, `tool_not_operational`, `missing_tools`, `skill_not_wired`).
- **Approval:** binary and `docker_artex` execution only via existing `terminal_approvals` gateway; approve/deny through the existing terminal approval endpoints. Per-run approval required unless a row was explicitly configured otherwise.
- **SSRF guard:** `http-headers` validates initial URL and every redirect hop (max 5) against loopback/private/link-local/metadata/reserved/multicast/unspecified addresses; response bodies are never stored.
- **Workspace confinement:** `file-info` (and file/log/document skills) accept only paths resolving inside `TERMINAL_WORKSPACE_ROOTS`.
- **Live state on this host (2026-12-30):** 90 tools (27 operational, 46 not_installed, 16 unsupported, 1 missing_dependency `dnsx`), 100 skills (10 workflow-wired: 9 executable, 1 blocked on `exiftool`, 90 pending), 12 mapped agent roles.

---

## 11. Existing Endpoints (unchanged)

Conversations, messages, models, chat, tasks, terminal, projects, knowledge, memory, skills, activity, git, cybersecurity, backup, system, tools, visualizations, files, settings — see existing route documentation. All protected by the same loopback CORS regex + Origin/Host guard.

---

## Security Model

- **Loopback only:** Backend binds to `127.0.0.1`. CORS allows any `localhost`/`127.0.0.1`/`[::1]` port.
- **Origin/Host guard:** Rejects non-loopback Host headers (DNS rebinding) and cross-site `Sec-Fetch-Site` / `Origin` from non-local origins.
- **No secrets in transit:** API keys are stored encrypted in the local vault; never in env files, never in logs, never in error messages.
- **No auto-execution:** Scans, agent terminal steps, and MCP tool calls all require explicit human approval.
- **No fabricated results:** All data comes from real tool execution, real DB records, or honest "unavailable" states.
