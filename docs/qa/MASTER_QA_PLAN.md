# Master QA Plan

**Project:** elevyn.log Local-first AI Platform  
**Phase:** Full QA, Remediation, and ELEVYN ACADEME Implementation  
**Last reviewed:** 2026-12-31  

## 1. Audit Scope

### 1.1 Platform audit
- Full route inventory of 27 application routes + `/dashboard` redirect
- All UI controls, buttons, inputs, tabs, and interactive elements tested
- Backend API inventory: 160+ endpoints across all modules
- Skills/agents/ARTEX/workflows tool coverage validation
- Cross-module workflow verification (ARTEX ↔ backend, OSINT ↔ RAG, Cyber ↔ terminal)

### 1.2 Test categories
- **Static audit:** stale copy, hardcoded strings, duplicate H1, ARIA gaps, import warnings
- **Interaction suites:** per-module Playwright interaction tests with expected-result assertions
- **API negative tests:** 422 validation, 409 duplicate handling, 404 not found, method not allowed
- **Build/lint:** Next.js `next build` TypeScript compilation, ESLint pass
- **Regression:** All previously fixed defects re-tested plus new boundary conditions

### 1.3 Data isolation
- QA backend on `127.0.0.1:8010` with isolated DB (`%TEMP%\opencode\elevyn_qa\data\qa.db`)
- QA frontend at `http://localhost:3000` with route interception to QA backend
- All evidence and screenshots stored under `%TEMP%\opencode\elevyn_qa\`

## 2. Required QA Documentation

| Doc ID | File | Status |
|---|---|---|
| MQP-01 | `docs/qa/MASTER_QA_PLAN.md` | **Generated** |
| UI-01 | `docs/qa/UI_CONTROL_INVENTORY.md` | Pending |
| API-01 | `docs/qa/API_INVENTORY.md` | **Generated** (partial) |
| TOOL-01 | `docs/qa/TOOLS_INVENTORY.md` | **Generated** |
| SKL-01 | `docs/qa/SKILLS_INVENTORY.md` | **Generated** |
| AGT-01 | `docs/qa/AGENTS_INVENTORY.md` | **Generated** |
| ARX-01 | `docs/qa/ARTEX_INVENTORY.md` | **Generated** |
| FR-01 | `docs/qa/FINAL_PLATFORM_QA_REPORT.md` | Pending |
| DEF-01 | `docs/qa/DEFECT_REGISTER.md` | Pending |
| TST-01 | `docs/qa/TEST_EVIDENCE.md` | Pending |
| KLL-01 | `docs/qa/KNOWN_LIMITATIONS.md` | Pending |

## 3. Execution Order (mandatory)

1. **Platform audit** → route inventory → static audit → defect remediation
2. **Full retest** → backend pytest rerun → frontend build + lint → Playwright interaction suites
3. **API negative/security checks** → tools/skills/agents/workflows via `/api/*`
4. **Write remaining 6 QA docs**
5. **Implement ELEVYN ACADEMY** (14+ submodules, onboarding, progress, tours)
6. **Academy testing + final regression**
7. **Final reports** (all 12 docs populated)

No Academy coding begins until step 4 is complete and the platform passes full regression.

## 4. Known Constraints

- QA backend must run with venv Python (`backend\.venv\Scripts\python.exe`); system Python lacks `cryptography`
- Frontend dev server at `http://localhost:3000` (not `127.0.0.1:3000`)
- Browser tests use Playwright-core with Chrome executable at `C:/Program Files/Google/Chrome/Application/chrome.exe`
- WireGuard VPN not installed on this host → VPN status OFF, only config testable
- Most security/recon binaries absent (46 not installed, 1 missing `dnsx` dependency); 27 tools operational
- Ollama reachable (`qwen3.5:4b`) but inference may be slow/503; avoid inference-dependent tests
- ARTEX authenticated UI/workflows not testable (login credentials unknown)
- No Go toolchain → ARTEX native Go tests not runnable
- Academy/onboarding code does not yet exist; existing `diagnostics` onboarding checklist only

## 5. Non-Goals (do not attempt)

- Auto-install software or binaries
- Weaken security/approval controls
- Fabricate metrics or statuses
- Commit/push/deploy changes (all QA/fixes remain uncommitted on top of `34b4c58`)
- Access or modify the live DB at port 8000
