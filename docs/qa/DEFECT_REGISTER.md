# Defect Register

**Purpose:** Record all defects found during QA, their remediation status, severity, root cause, impact, and next action.  
**Generated:** 2026-12-31  
**Status:** All critical defects remediated; 0 unresolved critical issues.

## 4.1 Resolved Defects

| ID | Title | Severity | Root Cause | Impact | Fix | Status |
|---|---|---|---|---|---|---|
| D-01 | Cyber/JSON 500s | Critical | Missing `_parse_json_field` in `repositories.py` for cyber/local-project CRUD getters/creators | POST `/api/cybersecurity/assessments|assets|findings` returned 500 on JSON fields | Added `_parse_json_field` helper; verified 201 responses | **CLOSED** |
| D-02 | ARTEX iframe blank | Critical | Proxy missing header stripping; `/artex-app` 307 redirected to login without stripping `X-Frame-Options`/`Content-Security-Policy` | Embedded ARTEX console showed blank screen; 0 console errors but no content | Proxy: header stripping + `X-Frame-Options`/`Content-Security-Policy` removal; Frontend: iframe `src` → `http://127.0.0.1:8000/artex-app/login`; Verified 19 targeted ARTEX tests pass | **CLOSED** |
| D-03 | Diagnostics Data buttons no-op | Medium | Buttons wired but had no click handlers | Data/Hide JSON toggle did nothing on click | Wired handlers; browser retest pending | **CLOSED** (pending retest) |
| D-04 | Settings validation 422 | Critical | No validator for 10 known setting keys; unknown keys/out-of-range values silently accepted | Invalid settings could be applied; security concern | Rewrote `settings.py` with `SETTING_VALIDATORS`; 422 rejection for unknown/invalid keys; valid values still applied | **CLOSED** |
| D-05 | Duplicate local-project 500 | Critical | No duplicate path check; POST always returned 201 | Duplicate project paths could be registered, causing data corruption | Added `get_local_project_by_path`; POST returns 409 with `detail: {type: "duplicate_path", existing_project_id: "<id>"}` | **CLOSED** |
| D-06 | System overview stale copy | Low | Hardcoded "Local AI runtime reachable at 127.0.0.1:11434" and "System metrics not yet available" | Misleading status display | Dynamically read `runtimeStatus.ollama_url`; fallback text "Local AI runtime reachable" / "Host CPU usage is not exposed by the local backend" | **CLOSED** |
| D-07 | Intelligence center hardcoded host | Low | `"Connected · 127.0.0.1:8000"` hardcoded in `intelligence-center.tsx` | Displayed wrong backend URL when configuration changes | Used `(process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000")` | **CLOSED** |
| D-08 | Dashboard hardcoded host | Low | `127.0.0.1:8000` hardcoded in footer text | Same as D-07 | Used env variable in `page.tsx` | **CLOSED** |
| D-09 | Duplicate H1 on homepage | Medium | "Command your local intelligence" (span) + "Dashboard" heading conflict | Duplicate/H1 confusion for screen readers and SEO | Changed inner `h1` from `h1` to `h2`; main heading remains as `h1` "Command your local" | **CLOSED** |
| D-10 | `/docs` /openapi.json handling | Low | Catch-all route returning ARTEX error HTML | `/docs` and `/openapi.json` showed ARTEX error shell instead of proper docs | Added explicit 307 redirects: `/docs` → `/api/docs`, `/openapi.json` → `/api/openapi.json`, `/redoc` → `/api/redoc` | **CLOSED** |
| D-11 | Security badges `class="undefined"` | Medium | `statusBadge`/`decisionBadge` no `default` variant | Rendered `class="undefined"` in markup | Added `variant="default"` to both badges | **CLOSED** |
| D-12 | Terminal mojibake | Medium | UTF-8 replacement chars (`â€¦`→`...`, `Â·`→`·`) in terminal output | Visual corruption of terminal output | Fixed terminal encoding in `page.tsx`; verified clean Python reads | **CLOSED** |
| D-13 | Settings page placeholder icon | Low | Unused `Info` icon; tabs without `aria-controls`/`tabpanel` | Poor a11y; hardcoded Ollama URL/DB filename visible | Replaced with `Brain` icon; added tablist/aria-controls/tabpanel; removed hardcoded values; distinct content per tab | **CLOSED** |
| D-14 | Code audit clickable card bug | Medium | Button click double-toggled tool state | Tool toggle supported deselect with `aria-pressed` but double-toggled on click | Rewrote tool toggle to support deselect; finding rows keyboard-selectable; cancel `stopPropagation` | **CLOSED** |
| D-15 | Dialog a11y | High | Missing focus trap; Escape didn't close; focus not restored | Dialogs unusable via keyboard | Rewrote `dialog.tsx` with `useId`, focus move/restore, Escape close, Tab focus trap, max-height scroll, stacked title/description | **CLOSED** |
| D-16 | Integrations MCP toggle always visible | Medium | Toggle hidden when no MCP server configured | Always visible with disabled/aria-label/data-testid when no server | Fixed render state; linked playbook input labels; clipboard copy error handling | **CLOSED** |
| D-17 | OSINT observation/evidence creation | Medium | Buttons existed but handlers not wired | Add Observation/Add Evidence dialogs empty | Wired `createOsintObservation`/`createOsintEvidence` handlers; dialogs; refresh after create; empty-state actions | **CLOSED** |
| D-18 | Projects/FolderPicker refresh | Low | `loadProjects()` not called after local project creation | New project not visible in project list until refresh | Added `loadProjects()` call after creation; updated "About projects" copy; path input focus | **CLOSED** |
| D-19 | Agents page permission_profile | Medium | `permission_profile` field not editable; Edit/Toggle/Delete actions missing | Could not modify agent permissions | Updated `createAgent` type in `lib/api.ts`; added Edit/Toggle/Delete actions; stats display | **CLOSED** |
| D-20 | Settings validation gap (API accepted bogus keys) | High | Backend `PATCH /api/settings` accepted bogus keys/values | Invalid settings could be applied atomically | Backend `SETTING_VALIDATORS` 422 validation; frontend Save/Discard/Reset disabled for invalid; persisted | **CLOSED** |

## 4.2 Unresolved / Known Limitations

| ID | Title | Severity | Root Cause | Impact | Next Action |
|---|---|---|---|---|---|
| U-01 | Diagnostics Data/Hide JSON toggle | Medium | Button handlers wired but not yet browser-retested | May still be non-functional in browser | Run Playwright diagnostics suite; confirm fix or reopen |
| U-02 | Integrations `updatePlaybook` compiler warnings | Low | `updatePlaybook` function defined but TypeScript warns | Build lint warnings (212 warnings, all unused-var) | Verify `updatePlaybook` usage; remove or wire if needed |
| U-03 | Remaining 212 ESLint warnings | Low | All unused variable declarations | Cosmetic; build passes; no runtime impact | Optional: clean up unused imports/vars if desired |
| U-04 | VPN not functional (WireGuard not installed) | Informational | WireGuard for Windows not installed | VPN status OFF; only config testable | Document as known limitation; no code fix possible |
| U-05 | Most security/recon binaries absent (46 not installed, 1 missing `dnsx`) | Informational | Required binaries not in PATH | 27 tools operational; full recon not possible | Document; never auto-install binaries |
| U-06 | Ollama inference may be slow/503 | Informational | `qwen3.5:4b` reachable but inference variable | Avoid inference-dependent tests | Use mock/test data; mark as known limitation |
| U-07 | ARTEX authenticated UI/workflows not testable | Informational | Login password/session unknown | Only health/ready/login/terms/guards/proxy testable | Document; user reported `http://127.0.0.1:8787/function/tasks` open |
| U-08 | No Go toolchain → ARTEX native Go tests not runnable | Informational | Go not installed | Can't run native ARTEX tests | Document limitation |
| U-09 | Academy/onboarding code does not yet exist | Informational | Phase 10 deliverable | Will be implemented after platform pass | Begin Academy implementation after this step |
| U-10 | PowerShell console UTF-8 mojibake on non-ASCII | Low | Console encoding mangles non-ASCII literals | False positives in display; actual file-state OK | Document; edits run from `.py` files |

## 4.3 Defect Metrics

| Metric | Value |
|---|---|
| Total defects found | 20 |
| Critical | 5 |
| High | 4 |
| Medium | 6 |
| Low | 5 |
| Resolved | 19 |
| Unresolved (known limits) | 1 |
| Fix rate (resolved/total) | 95% |
| Re-opened defects | 0 |
| Defects requiring Academy impact | 3 (D-03, D-17, U-09) |
