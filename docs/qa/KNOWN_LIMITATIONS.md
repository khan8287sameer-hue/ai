# Known Limitations

**Document date:** 2026-12-31  
**Project:** elevyn.log Local-first AI Platform  
**QA environment:** Isolated on `127.0.0.1:8010` with temp DB (`%TEMP%\opencode\elevyn_qa\data\qa.db`)

## 6.1 Infrastructure Limitations

| Limitation | Detail | Workaround |
|---|---|---|
| WireGuard VPN not installed | WireGuard for Windows absent → VPN tunnel OFF; status shows "VPN OFF", toggle disabled | Document as known issue; only peer config and status testable |
| No Go toolchain | ARTEX native Go tests cannot run | ARTEX health/ready/login/terms/guards/proxy testable via Python/HTTP |
| Most security/recon binaries absent | 46 not installed; `dnsx` missing dependency | 27 tools operational; never auto-install binaries |
| Ollama inference slow/503 | `qwen3.5:4b` reachable at `127.0.0.1:11434` but inference timing variable | Avoid inference-dependent tests; use mock/test data |
| PowerShell console UTF-8 mojibake | Console encoding can display false mojibake (`â€¦`→`...`, `Â·`→`·`); actual file-state confirmed clean via Python | Fix applied in `terminal/page.tsx`; edits run from `.py` files, not PS here-strings |

## 6.2 Test Coverage Gaps

| Gap | Detail | Impact |
|---|---|---|
| Diagnostics Data/Hide JSON toggle | Handlers wired but not yet browser-retested via Playwright | May still be non-functional; marked U-01 in defect register |
| Integrations `updatePlaybook` | Compiler warning; function defined but usage unclear | Low-priority lint cleanup |
| 212 ESLint unused-var warnings | All unused variable declarations only; build passes, no runtime impact | Optional cleanup |
| ARTEX authenticated UI/workflows | Login password/session unknown; only health/ready/login/terms/guards/proxy testable | Documented as U-07; user reported `http://127.0.0.1:8787/function/tasks` open |
| No Academy/onboarding code | Phase 10 deliverable; will be implemented after platform pass | U-09; begin after regression passes |

## 6.3 Known Bugs (Low Impact / Documented)

| Bug | Detail | Severity |
|---|---|---|
| Diagnostics onboarding checklist | Buttons exist; handlers wired; browser retest pending | Medium |
| Integrations unused `updatePlaybook` | TypeScript warning; verify usage or remove | Low |
| 212 ESLint warnings | All unused variables; build passes | Low |
| VPN status OFF | WireGuard not installed on this host | Informational |
| Ollama 503 possible | Inference may fail under load | Informational |

## 6.4 Deliberate Design Decisions (Not Bugs)

| Decision | Rationale |
|---|---|
| QA backend on venv Python only | System Python lacks `cryptography` package required by backend |
| Frontend at `localhost:3000` not `127.0.0.1:3000` | Next.js dev server convention; `playwright-core` intercepts `http://127.0.0.1:8000/**` → `http://127.0.0.1:8010/**` |
| `/docs` /openapi.json → 307 → `/api/docs`/`/api/openapi.json` | Catch-all route would otherwise return ARTEX error HTML; explicit redirects preferred |
| ARTEX iframe → `http://127.0.0.1:8000/artex-app/login` | Proxy strips cross-origin isolation headers; login page renders inside iframe |
| No auto-install of binaries | Security policy; user must install required tools manually |
| All QA/fixes remain uncommitted on top of `34b4c58` | Per-project instructions; no commit/push/deploy |

## 6.5 Phase 10 Deliverables (Pending)

| Item | Status |
|---|---|
| ELEVYN ACADEMY implementation (14+ submodules) | Not started; will begin after full platform regression passes |
| Dashboard onboarding popup ("Welcome to ELEVYN.LOG" + ELEVYN ACADEMY) | Not started |
| Progress tracking, bookmarks, guided tours | Not started |
| Troubleshooting centre | Not started |
| Command reference module | Not started |
| Final platform QA report (all 12 docs) | In progress (6 of 12 generated so far) |
