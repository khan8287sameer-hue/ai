# ARTEX — Source Mapping

**Vendored:** `third_party/artex/` = exact fork tree at
`556506c7381546f18a51de9c790569127285cb08` (3,101 files, ~44.8 MB, `.git/`
excluded from the working-tree copy; history recoverable per
`ARTEX_SOURCE_PROVENANCE.md`). No vendored file was modified during import.

## ARTEX capability → source locations → elevyn.log integration point

| ARTEX capability | Primary source dirs | elevyn.log integration |
|---|---|---|
| Server/API | `server/` (598 files), `cmd/artex/` | Loopback client `integrations/artex/client.py`; `/api/health`, `/api/ready` probes |
| Agent/planner/workers | `agent/` (465), `llmpool/`, `llmpolicy/` | Role mapping `permissions.map_role`; execution stays in ARTEX |
| DB layer | `db/` (369) PostgreSQL migrations/models | Untouched; ARTEX-owned DB |
| Traffic/intercept | `traffic/` (215), `intercept/` (112) | Separate service; replay requires approval (documented, not auto-enabled) |
| Sandbox/runner | `sandbox/` (122), `cmd/artex-runner`, `landlock/`, `egress/`, `egress-guard/`, `hardening/` | Preserved as-is in Docker images; never replaced by elevyn terminal gateway |
| Web UI | `web/` (452, Next.js) | **Not** embedded; elevyn UI remains primary, ARTEX tab shows engine status |
| Skills | `skills/` (23 dirs) | Vendored preserved; import into `cyber_skills` only after per-skill validation |
| MCP | `mcphttp/`, `cmd/artex-mcp-server`, `cmd/artex-mcp-bridge` | elevyn MCP manager unchanged |
| Evidence | `evidence/`, `archivestore/` | Adapter maps findings → elevyn evidence items with hashes |
| Graph | `codegraph/` (71), exploration in `server/`, `db/` | Dual-graph: ARTEX keeps its graphs; elevyn OSINT mirrors via sync plans |
| Ghidra | `ghidra/`, `docker-compose.ghidra.yml` | Extra infrastructure; not started by default |
| Android | `android/`, `cmd/artex-adb*` | Extra infrastructure; not started by default |
| Browser extension | `extension/` | Vendored; manual install only |
| Reports | `report/` | ARTEX-internal; elevyn exports remain separate |
| Knowledge/CVSS | `knowledge/`, `cvss/` | Vendored data preserved |
| OOB (out-of-band) | `oob/` | ARTEX-internal |
| OpenAPI | `openapi/` | Reference for adapter contracts |

## elevyn.log-side files (original work)

- `backend/app/integrations/artex/{__init__,config,client,health,permissions,compatibility,adapter,synchronization,models}.py`
- `backend/app/api/artex.py`
- `backend/tests/test_artex_integration.py`
- `frontend/src/app/integrations/page.tsx` (ARTEX Engine tab only)
- `docs/ARTEX_*.md`, `docs/LICENSE_COMPLIANCE_REPORT.md`

## Modification log

Local modifications to vendored ARTEX files: **none at import time.**
Any future patch must be recorded in `ARTEX_PATCH_HISTORY.md` with file,
reason, and upstream-alignment notes.
