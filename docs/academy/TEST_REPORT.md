# ELEVYN ACADEMY Test Report

**Run date:** 2026-12-31
**Environment:** Windows, Node/Next.js 16.5.3 frontend `http://localhost:3000`; isolated QA FastAPI backend `http://127.0.0.1:8010` with `DATABASE_PATH=%TEMP%\opencode\elevyn_qa\data\qa.db`, `APP_ENV=qa`; live backend `:8000` untouched; Playwright via `playwright-core` + system Chrome headless; Python `backend\.venv`.

## 1. Static/build checks

| Command | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | **PASS** — exit 0, no output |
| `npm run lint` (frontend, full) | **PASS** — 0 errors, 210 warnings (existing unused-variable / react-hooks warnings in non-Academy pages; no Academy lint findings). Targeted Academy lint run earlier exited 0 with no output. |
| `npm run build` (frontend) | **PASS** — compiled in 2.6s, TypeScript finished, 33/33 static pages generated; routes include `/academy`, `/academy/[moduleId]`, `/academy/[moduleId]/[lessonId]` (Partial Prerender due to `instant = false`) |

## 2. Backend tests

| Command | Result |
|---|---|
| `backend\.venv\Scripts\python.exe -m pytest tests -q` | **426 passed, 1 skipped, 1 warning** (includes `backend/tests/test_academy.py` and Academy persistence cases in `test_persistence.py`; warning is pytest-asyncio deprecation) |

Academy API checks verified in tests and/or QA probes:

- `/api/academy/state` full-state shape (progress, bookmarks, recently_viewed, onboarding, tours)
- Progress GET/PUT/POST/DELETE, validation, persistence
- Bookmarks PUT/POST/DELETE/GET
- Recently viewed PUT/GET with 5-item bound and move-to-front
- Onboarding dismiss/reasons/open/reset
- Tour start/update/get/list and status transitions
- Unknown module rejection (`404 academy_module_not_found`), invalid payloads (`422`), loopback origin enforcement
- OpenAPI exposes the `/api/academy/*` routes

## 3. Academy Playwright suite (`academy_suite.js`)

**Result: 40/40 passed** (evidence JSON: `%TEMP%\opencode\elevyn_qa\evidence\academy_browser_results.json`; screenshots in `%TEMP%\opencode\elevyn_qa\shots\academy_*.png`).

### S1 Dashboard onboarding and tour (6/6)
- First-launch `WELCOME TO ELEVYN.LOG` popup with ELEVYN ACADEMY message and Start Guided Tour / Explore Academy / Maybe Later buttons.
- Maybe Later persisted in SQLite; returning user reload did not show popup.
- Reopen, Start Guided Tour, 4 steps with spotlight geometry checks covering each real target, Previous, Restart, completion persisted (`completed`, step 3/4).
- Re-start and Skip persisted (`skipped`, step 1/4).
- Explore Academy navigated to `/academy` and persisted dismissal reason `explore_academy`.
- No console/page/Academy API errors.

### S2 Academy dashboard (7/7)
- Welcome, 15 module cards, 4 learning paths, search, bookmarks/recently viewed, 4 troubleshooting shortcuts, module descriptions/lesson counts.
- Global search: `OSINT` results, `dnsx` results, difficulty/category/kind filters, empty state `zzzznotfoundvalue`, clear restored 15 modules.
- Difficulty chip filter: beginner = 6 modules; All levels = 15.
- Bookmark OSINT persisted to SQLite and survived reload; bookmark item visible.
- 5-step Academy tour highlighted real elements; removed target on step 3 produced `tour-missing-target` with **zero** `tour-highlight` (no fake highlight); steps 4–5 still highlighted; completion persisted step 4/5; replay label after reload.
- No console/page/HTTP errors.

### S3 Module page and tour (4/4)
- OSINT module hero, progress card, 3 lesson links with read time, related modules, continue button.
- Opening module recorded `recently_viewed` order.
- Bookmark off/on persisted.
- 4-step module tour highlight geometry checks and completion persisted.

### S4 Lesson page and tour (9/9)
- Header, objectives, content blocks (diagram, callout), knowledge check, practical exercise, completion actions, related lessons, sidebar with 3 lesson links.
- Copy command button showed `Copied`; clipboard content matched.
- Knowledge check: wrong answer marked `data-correct="false"` with “Not quite”; retry; correct answer marked `"true"` with “Correct”.
- Exercise checklist toggled.
- Mark complete persisted; survived reload; undo and re-complete persisted.
- Previous/Next and sidebar navigation verified (OSINT lessons 1→2→1→3).
- Related lesson link navigated to a real lesson route.
- 5-step lesson tour highlight checks and completion persisted.
- No console/page/HTTP errors.

### S5 Live registry lessons and not-found (6/6)
- Tools panel: 90 rows; counts matched live API; `dnsx` row showed real state; filter to dnsx yielded 1 row; no false “operational: 90”.
- Skills panel: 100 rows; operational/blocked/pending filter row counts matched API; blocked `document-metadata-analysis` showed `exiftool`; pending skill execute returned **409 `skill_not_wired`**.
- Agents panel: 12 role cards with live tool/skill grant states.
- ARTEX panel: 30 capability rows, AGPL-3.0 notice, vendored present, reachability matched API, class counts B/C/D/E/F/G displayed.
- Invalid module/lesson routes rendered safe not-found views with recovery links.
- No console/page/API errors.

### S6 Post-action state (3/3)
- Returning Dashboard did not re-show popup; persisted tour status visible; opened Academy.
- Dashboard/Academy reflected real persisted state: welcome `1/45`, overall `2%`, OSINT module 33%, bookmark and recent item visible, continue link a valid lesson route, Security Investigator path 7%.
- No console/page/Academy API errors.

### S7 Responsive (3/3)
- 390×844 Academy dashboard rendered with 15 cards and no horizontal overflow (390 ≤ 390).
- 390×844 lesson page rendered with no horizontal overflow.
- No console/page errors.

### S8 Accessibility basics (2/2)
- Single H1, labelled search input, 3 labelled filter selects, `role="progressbar"` with `aria-valuenow`, bookmark `aria-pressed="true"`.
- `Ctrl+K` focused `academy-search-input`.

## 4. Persistence across backend restart

Stopped QA backend, restarted without deleting `qa.db`, re-queried `GET /api/academy/state`:

- `onboarding.dismissed = true`, `dismissed_by = explore_academy`
- `bookmarks = ["osint-academy"]`
- `progress["osint-academy"].completed_lesson_ids = ["osint-foundations"]`
- `recently_viewed = ["osint-academy","artex-academy","agents-academy","skills-academy","tools-academy"]`
- tours: `academy-dashboard=completed@4/5`, `academy-lesson=completed@4/5`, `academy-module=completed@3/4`, `dashboard-onboarding=skipped@1/4`

All values unchanged after DB reopen.

## 5. Live truthfulness evidence during Academy suite

| Registry | Live API result at suite time | UI verification |
|---|---|---|
| Tools | 90 total: operational 24, unsupported 16, not_installed 46, missing_dependency 4 (`subfinder`, `dnsx`, `httpx-pd`, `nuclei`; ARTEX/Docker stopped, fresh QA DB after refresh) | Dynamic panel counts matched API; `dnsx` displayed `missing dependency`; verified 2026-12-30 snapshot (27/46/16/1, live backend `:8000` currently returns this) is labelled as dated snapshot in content |
| Skills | 100 total: operational 8, blocked 2 (`document-metadata-analysis`/`exiftool`, `subdomain-discovery`/`subfinder`), pending 90 | Dynamic filters matched API; pending execute returned 409 `skill_not_wired`; content cites verified snapshot 9/1/90 |
| Agents | 12 roles | 12 cards with grants and live availability |
| ARTEX | enabled true, reachable false, vendored present, AGPL-3.0, 30 capabilities | Panel showed Unreachable + Present + AGPL-3.0 + 30 rows and class counts |

## 6. Additional regression attempts / gaps

- Full backend pytest and frontend typecheck/lint/build passed as above.
- The pre-existing QA route-crawl helper (`crawl.js`) was started against the QA backend but aborted with a Playwright `Execution context was destroyed, most likely because of a navigation` error on the second route; it did not produce a complete non-Academy route matrix in this run. The dedicated Academy suite covered all Academy routes/features with zero console/page/HTTP errors.
