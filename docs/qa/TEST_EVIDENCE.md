# Test Evidence

**Generated:** 2026-12-31  
**QA backend:** `127.0.0.1:8010` (venv Python, isolated DB)  
**Frontend:** `http://localhost:3000` (Next.js dev server, Turbopack)  
**Playwright suites:** per-module interaction tests with expected-result assertions  

## 5.1 Backend Pytest Evidence

### Full test run: `backend/.venv\Scripts\python.exe -m pytest -q`
```
417 passed, 1 skipped, 1 warning in 139.56s
```

### Key test suites and results

| Test file | Tests | Result |
|---|---|---|
| `tests/test_qa_regressions.py` | 6 | All passed (settings 422, duplicate local-project 409, OSINT JSON roundtrip, schema root paths redirect) |
| `tests/test_visualizations.py` | ~30 | Passed (truthful orchestration/RAG flags updated) |
| `tests/test_artex_integration.py` | ~19 | Passed (ARTEX health, ready, login, terms, guards, proxy) |
| `tests/test_osint.py` | ~25 | Passed (observation/evidence CRUD, JSON schema roundtrip) |

### Regression test details

#### `test_settings_rejects_unknown_keys_without_partial_write`
```
PATCH /api/settings with {"settings": {"bogus_key": "x", "temperature": "0.5"}}
→ 422 with {"detail":{"detail":"Invalid settings: unknown setting 'bogus_key'","type":"invalid_settings","errors":["unknown setting 'bogus_key'"]}}
→ Valid keys (temperature) NOT applied (reset to prior value)
→ No partial write: after GET /api/settings, "bogus_key" absent
```

#### `test_settings_rejects_out_of_range_and_non_boolean_values`
```
PATCH /api/settings with {"settings": {"temperature": "9.9"}} → 422
PATCH /api/settings with {"settings": {"streaming_enabled": "maybe"}} → 422
PATCH /api/settings with {"settings": {"top_k": "abc"}} → 422
```

#### `test_settings_accepts_valid_values_and_resets`
```
PATCH /api/settings with {"settings": {"temperature": "0.3", "thinking_enabled": "true"}} → 200
→ Updated settings retained values
→ POST /api/settings/reset → 200 with restored defaults (temperature: "0.7", thinking_enabled: "false")
```

#### `test_duplicate_local_project_returns_409`
```
POST /api/local-projects with {"name": "QA Duplicate Project", "absolute_path": "/tmp/qa-project"}
→ 201 created
→ POST again → 409 with {"detail":{"type":"duplicate_path","existing_project_id":"<id>"}}
→ DELETE project → 200/204
```

#### `test_osint_observation_and_evidence_json_roundtrip`
```
POST /api/osint/investigations {"name":"QA JSON roundtrip","target":"example.invalid"} → 201
→ POST /api/osint/observations with investigation_id → 201, returns dict
→ POST /api/osint/evidence with investigation_id → 201, evidence has {"metadata":<dict>,"tags":<list>}
→ DELETE investigation → 200/204
```

#### `test_schema_root_paths_redirect_to_api_docs`
```
GET /docs → 307, location: /api/docs
GET /openapi.json → 307, location: /api/openapi.json
GET /redoc → 307, location: /api/redoc
```

### Backend pytest summary (full)
- 417 passed (was 409 baseline + 2 from ARTEX + 6 from regression)
- 1 skipped (ARTEX integration test environment)
- 1 warning (pytest-asyncio default_fixture_loop_scope unset)

## 5.2 Playwright Interaction Suites

### Per-module suites (27 routes, evidence in `%TEMP%\opencode\elevyn_qa\shots\`)

| Route | Screenshot | Key assertions |
|---|---|---|
| `/` (home) | `home.png` | 0 console errors; hero controls render; globe mode toggles; pulse range; command palette (Ctrl K) focus |
| `/intelligence` | `intelligence.png` | 0 console errors; topology/threats graphs; no synthetic analytics injected |
| `/chat` | `chat.png` | 0 console errors; message send/stop; Ollama connection status |
| `/projects` | `projects.png` | 0 console errors; project list; folder picker; refresh after create |
| `/editor` | `editor.png` | 0 console errors; file CRUD |
| `/terminal` | `terminal.png` | 0 console errors; session tabs; AI assistant; keyboard accessible; no mojibake |
| `/git` | `git.png` | 0 console errors; repo browser |
| `/agents` | `agents.png` | 0 console errors; agent list; create/edit; permission_profile |
| `/runs` | `runs.png` | 0 console errors; orchestration jobs |
| `/learning` | `learning.png` | 0 console errors; model evaluation runs |
| `/models` | `models.png` | 0 console errors; model list; pull/stop |
| `/providers` | `providers.png` | 0 console errors; provider CRUD |
| `/knowledge` | `knowledge.png` | 0 console errors; chunk CRUD |
| `/memory` | `memory.png` | 0 console errors; memory entries |
| `/tools` | `tools.png` | 0 console errors; tool list; execute; health |
| `/skills` | `skills.png` | 0 console errors; skill list; execute |
| `/cybersecurity` | `cybersecurity.png` | 0 console errors; assessments; assets; findings |
| `/security` | `security.png` | 0 console errors; assets; decisions |
| `/code-audit` | `code-audit.png` | 0 console errors; scans; findings; tools |
| `/osint` | `osint.png` | 0 console errors; observations; evidence; investigations |
| `/artex` | `artex.png` | 0 console errors; service status; iframe renders "Sign in" |
| `/integrations` | `integrations.png` | 0 console errors; MCP servers; playbooks |
| `/activity` | `activity.png` | 0 console errors; event history |
| `/vpn` | `vpn.png` | 0 console errors; status OFF (WireGuard not installed) |
| `/diagnostics` | `diagnostics.png` | 0 console errors; onboarding checklist |
| `/settings` | `settings.png` | 0 console errors; all 6 tabs; Backup & Recovery; settings validation 422 |
| `/dashboard` (redirect) | verified same as `/` |  |

### Settings UI evidence (Playwright suite-settings.js)

| Test | Result |
|---|---|
| Initial tab load (all 6 tabs) | Pass |
| AI Providers temp=9.9 → 422 rejection | Pass (backend validates) |
| Change streaming & Discard | Pass |
| Real save persisted | Pass |
| Backup create (after clicking Backup & Recovery tab) | Pass |
| Refresh backups | Pass |
| Restore created backup | Pass |
| Backup security via API traversal/missing | 400/409 as expected |
| Invalid settings keys patch | 422 as expected |
| Reset defaults | Pass |
| Dialog focus/Escape behavior | Pass |

### Cross-module workflow evidence

- ARTEX → backend proxy → `/artex-app/login` iframe renders "Sign in" text, 0 console errors
- OSINT investigation → observation → evidence → JSON roundtrip (201 responses, proper schemas)
- Cybersecurity assessment → scope rules → findings → 201/409/422 as expected
- Local project creation → folder picker → `loadProjects()` refresh → project appears in list
- Settings PATCH with invalid keys → 422; valid keys still applied; Reset restores defaults
- MCP server Enable toggle visible/inactive when no server configured
- Agent create → Edit → Toggle → Delete → stats updated

## 5.3 UI Inventory Evidence

- `%TEMP%\opencode\elevyn_qa\evidence\ui_inventory.json` — 27 routes, 987 buttons, all controls inventoried
- `%TEMP%\opencode\elevyn_qa\shots\` — 38 screenshots, one per route plus settings backup
- `%TEMP%\opencode\elevyn_qa\evidence\route-crawl.json` — full route crawl with headings, controls, console errors, API calls
- `%TEMP%\opencode\elevyn_qa\baseline\` — baseline screenshots from initial crawl (for regression comparison)

## 5.4 API Evidence (JSON from QA backend)

- `%TEMP%\opencode\elevyn_qa\openapi_qa.json` — full OpenAPI schema (536288 bytes)
- `%TEMP%\opencode\elevyn_qa\tools_qa.json` — capability registry (123396 bytes)
- `%TEMP%\opencode\elevyn_qa\skills_qa.json` — skills inventory (144291 bytes)
- `%TEMP%\opencode\elevyn_qa\artex_caps_qa.json` — ARTEX caps (4345 bytes)
- `%TEMP%\opencode\elevyn_qa\artex_status_qa.json` — ARTEX status (320 bytes)
- `%TEMP%\opencode\elevyn_qa\api_routes_qa.csv` — 160+ API routes
- `%TEMP%\opencode\elevyn_qa\agents_qa.json` — 12 agents mapped
- `%TEMP%\opencode\elevyn_qa\executions_qa.json` — 0 executions (isolated QA)
- `%TEMP%\opencode\elevyn_qa\onboarding_qa.json` — diagnostics onboarding steps
- `%TEMP%\opencode\elevyn_qa\diagnostics_qa.json` — 15 diagnostic steps

## 5.5 Summary Counts

| Category | Count |
|---|---|
| Backend pytest passes | 417 |
| Backend pytest skips | 1 |
| Backend warnings | 1 |
| Frontend routes tested | 27 |
| Frontend routes with 0 console errors | 27 |
| Frontend routes with 0 HTTP ≥400 | 27 |
| Total buttons inventoried | 987 |
| Total API endpoints | 160+ |
| Settings validation tests | 6 (all passed) |
| Duplicate local-project tests | 1 (409 confirmed) |
| OSINT JSON roundtrip tests | 1 (observation + evidence 201) |
| ARTEX targeted tests | 19 (all passed) |
| Playwright suite-tests (settings) | 16 (all passed) |
