# ELEVYN ACADEMY Architecture

**Verified:** 2026-12-31
**Stack:** Next.js 16.5.3 (App Router, `cacheComponents: true`), React 19, FastAPI backend, SQLite (schema v24).
**Frontend:** `http://localhost:3000/academy` — **QA backend used for verification:** `http://127.0.0.1:8010` — **Live backend (untouched):** `http://127.0.0.1:8000`.

## 1. Overview

ELEVYN ACADEMY is the persisted learning centre inside the existing ELEVYN shell. It contains **15 modules / 45 structured lessons** covering every workspace, plus a dashboard search, learning paths, bookmarks, progress, recently viewed, troubleshooting shortcuts, guided tours, and the Dashboard first-launch welcome popup.

All learner state is stored in SQLite through backend APIs under `/api/academy/*`. Browser storage is **not** used as a persistence layer. Live status content (tools, skills, agents, ARTEX) is fetched from the real registry APIs so the Academy never invents health or execution state.

## 2. Frontend structure

### Routes

| Route | Component | Purpose |
|---|---|---|
| `/academy` | `frontend/src/app/academy/page.tsx` → `AcademyDashboard` | Learning dashboard: welcome, search/filters, real progress, continue learning, learning paths, 15 module cards, bookmarks, recently viewed, troubleshooting shortcuts, Academy tour |
| `/academy/[moduleId]` | `frontend/src/app/academy/[moduleId]/page.tsx` → `AcademyModuleView` | Module overview, lesson list with per-lesson completion, difficulty, estimated reading time, module progress, bookmark, APIs, related modules, module tour, not-found state |
| `/academy/[moduleId]/[lessonId]` | `frontend/src/app/academy/[moduleId]/[lessonId]/page.tsx` → `AcademyLessonView` | Structured lesson, objectives, copyable code, callouts, tables, diagrams, live registry panels, knowledge check, practical exercise, completion/bookmark, prev/next, sidebar navigation, related lessons, lesson tour, not-found state |

Both dynamic routes export `export const instant = false` because Next.js 16 `cacheComponents` requires blocking param resolution during prerender.

### Content and data layer

| File | Responsibility |
|---|---|
| `frontend/src/lib/academy/types.ts` | Typed module/lesson/block model (`paragraph`, `heading`, `list`, `code`, `callout`, `steps`, `table`, `example`, `facts`, `diagram`, `live`), knowledge checks, exercises |
| `frontend/src/lib/academy/modules-core.ts` | Modules 1–5 (Getting Started, Dashboard Guide, Intelligence Centre, Chat and AI Workspace, Projects and Git) |
| `frontend/src/lib/academy/modules-platform.ts` | Modules 6–10 (Tools, Skills, Agents, OSINT, ARTEX) |
| `frontend/src/lib/academy/modules-ops.ts` | Modules 11–15 (Terminal, Security and Integrations, Settings, Troubleshooting, Command Reference) |
| `frontend/src/lib/academy/modules.ts` | Aggregated `MODULES`, `LEARNING_PATHS`, search and progress helpers |
| `frontend/src/lib/academy/client.ts` | Typed fetch client for `/api/academy/*` |
| `frontend/src/hooks/use-academy-state.ts` | Loads `/api/academy/state`, holds optimistic/error state, calls progress/bookmark/recent/onboarding/tour endpoints |
| `frontend/src/lib/academy/tours.ts` | Tour IDs, titles and selectors for real `data-testid` targets |
| `frontend/src/lib/academy/capabilities.ts` | Existing capability API client reused by live panels |

### Components

| File | Responsibility |
|---|---|
| `frontend/src/components/academy/academy-dashboard.tsx` | Premium welcome, overall progress, continue learning, learning paths, search/filter results, module cards, bookmarks, recently viewed, troubleshooting shortcuts, tour launch/status |
| `frontend/src/components/academy/academy-module-view.tsx` | Breadcrumb, hero, progress, lesson list, bookmark, APIs, related modules, recently-viewed recording, tour |
| `frontend/src/components/academy/academy-lesson-view.tsx` | Sidebar lesson navigation, header, objectives, content, completion, prev/next, related lessons, tour |
| `frontend/src/components/academy/lesson-blocks.tsx` | Block renderers, copyable commands with clipboard + fallback feedback, knowledge-check retry/feedback, exercise checklist |
| `frontend/src/components/academy/live-registry-panels.tsx` | Live Tools (90), Skills (100), Agents (12), ARTEX (status + 30 capabilities) panels with loading/error/retry and dynamic counts |
| `frontend/src/components/academy/academy-common.tsx` | Badges, progress bars, bookmark button, module icons/meta |
| `frontend/src/components/academy/guided-tour.tsx` | Spotlight engine, Next/Previous/Skip/Restart/Close, keyboard support, missing-target safety (`tour-missing-target`), backend persistence |
| `frontend/src/components/academy/OnboardingPopup.tsx` | `WELCOME TO ELEVYN.LOG` dialog with Start Guided Tour, Explore Academy, Maybe Later |
| `frontend/src/components/academy/dashboard-academy-hooks.tsx` | Self-contained Dashboard onboarding/tour integration mounted at top of Dashboard `ContentArea` |
| `frontend/src/components/academy/academy-icons.tsx` | Stable icon component map |

## 3. Backend API and persistence

### Database (schema v24, migration `(24, "academy_state")`)

`backend/app/db/schema.py` creates:

| Table | Key fields |
|---|---|
| `academy_progress` | `module_id`, `lesson_id`, `completed`, `time_spent_seconds`, timestamps; primary key (`module_id`, `lesson_id`) |
| `academy_bookmarks` | `module_id` primary key, `created_at` |
| `academy_recently_viewed` | `module_id` primary key, `viewed_at` |
| `academy_tours` | `tour_id` primary key, `status` (`not_started`/`in_progress`/`completed`/`skipped`), `current_step`, `total_steps`, timestamps |
| `academy_onboarding` | `profile_id` (`local`), `dismissed`, `dismissed_at`, `dismissed_by`, `last_opened_at`, `updated_at` |

Repository CRUD methods live in `backend/app/db/repositories.py`.

### API endpoints (`backend/app/api/academy.py`)

All endpoints are protected by the existing loopback-origin middleware and validate module IDs against the 15 module catalogue, lesson IDs against the module's lessons, tour IDs against the four known tours, and request payloads through Pydantic models.

| Method + path | Purpose |
|---|---|
| `GET /api/academy/state` | Complete learner state (progress, bookmarks, recently viewed with module summaries, onboarding, tours) |
| `GET /api/academy/progress` / `GET /api/academy/progress/{module_id}` | List all / one module's progress |
| `PUT`/`POST /api/academy/progress/{module_id}` | Set/update lesson completion (`lesson_id`, `completed`, optional time) |
| `DELETE /api/academy/progress/{module_id}/{lesson_id}` | Reset one lesson's progress |
| `GET /api/academy/bookmarks` | List bookmarks |
| `PUT`/`POST /api/academy/bookmarks/{module_id}` | Bookmark a module |
| `DELETE /api/academy/bookmarks/{module_id}` | Remove bookmark |
| `GET /api/academy/recently-viewed` | List recently viewed modules (bounded order) |
| `PUT`/`POST /api/academy/recently-viewed/{module_id}` | Record/refresh recent module |
| `GET /api/academy/onboarding` | Welcome-popup state |
| `POST /api/academy/onboarding/open` | Mark welcome popup opened |
| `POST /api/academy/onboarding/dismiss` | Persist dismissal with reason (`maybe_later`, `start_tour`, `explore_academy`, `closed`) |
| `POST /api/academy/onboarding/reset` | Reset dismissal (re-enable first-launch behavior) |
| `GET /api/academy/tours` / `GET /api/academy/tours/{tour_id}` | List / get tour state |
| `POST /api/academy/tours/{tour_id}/start` | Start/restart tour, set `in_progress`, step 0 |
| `PUT /api/academy/tours/{tour_id}` | Persist step/status (`in_progress`, `completed`, `skipped`, `not_started`) |

### State flow

1. `useAcademyState` loads `/api/academy/state` on route mount.
2. Dashboard auto-opens the welcome popup only when `onboarding.dismissed === false`; static server HTML does not flash the popup.
3. Module pages record recently viewed through `PUT /api/academy/recently-viewed/{module_id}`.
4. Lesson completion toggles `PUT /api/academy/progress/{module_id}` and refreshes state; bookmark toggles `PUT`/`DELETE /api/academy/bookmarks/{module_id}`.
5. Tour steps call `POST /api/academy/tours/{tour_id}/start` and `PUT /api/academy/tours/{tour_id}` as the user navigates.
6. Persistence survives full page reload and backend restart (SQLite file).

## 4. Live status truthfulness

The Tools/Skills/Agents/ARTEX lessons embed live panels that read existing endpoints (`/api/capabilities/tools`, `/api/capabilities/skills`, `/api/capabilities/agents`, `/api/artex/status`, `/api/artex/capabilities`) with loading/error/retry states. Static lesson text cites the verified QA snapshot dated 2026-12-30 and explicitly labels it as a snapshot; live panels compute counts from the current API response.

- Tools: 90 total — verified snapshot 27 operational, 46 not_installed, 16 unsupported, 1 missing_dependency (`dnsx`). If the ARTEX runtime/containers are stopped, re-detection honestly reports additional `missing_dependency` tools instead of claiming them operational.
- Skills: 100 total — verified snapshot 9 operational, 1 wired-but-blocked (`document-metadata-analysis`, missing `exiftool`), 90 pending returning `409 skill_not_wired`.
- Agents: 12 role mappings, each with granted tool/skill IDs; grants do not make unavailable tools or pending skills executable.
- ARTEX: AGPL-3.0 notice preserved; vendored source present at `third_party/artex`, commit `556506c7381546f18a51de9c790569127285cb08`; 30 capabilities classified B/C/D/E/F/G (no A). Reachability is reported live.

## 5. Dashboard onboarding and guided tours

`DashboardAcademyHooks` is mounted at the top of the Dashboard `ContentArea` without redesigning the Dashboard. It renders `OnboardingPopup` and provides reopen/tour controls:

- Popup content: `WELCOME TO ELEVYN.LOG`, ELEVYN ACADEMY message, **Start Guided Tour**, **Explore Academy**, **Maybe Later**.
- Dismissal persists via `/api/academy/onboarding/dismiss`; returning users are not interrupted again until they reopen it (Dashboard welcome button) or the state is reset.
- Four tours: `dashboard-onboarding` (4 steps), `academy-dashboard` (5), `academy-module` (4), `academy-lesson` (5).
- Selectors target real elements (`command-hero`, `hero-command-input`, `command-controls-panel`, `dashboard-tour-hooks`, `academy-welcome`, `academy-search`, `academy-learning-paths`, `academy-modules`, `academy-recent-bookmarks`, `module-hero`, `module-progress-card`, `module-lesson-list`, `module-related`, `lesson-header`, `lesson-objectives`, `lesson-content`, `lesson-knowledge-check`, `lesson-complete-actions`).
- If a target is missing or hidden, no highlight is drawn; an explicit `tour-missing-target` notice is shown and navigation still works.

## 6. Search, progress, accessibility

- Global search covers module titles/descriptions and lesson titles/summaries/tags; difficulty, category, and result-kind filters; Ctrl+K focuses search; clear restores the full grid; explicit empty state.
- Progress is derived from persisted completion records (45 lessons total), module cards show per-module progress, learning paths aggregate their modules, and the welcome area shows completed/total and overall percent.
- Accessibility basics verified: one H1 per route, labelled search/filter controls, `role="progressbar"` with `aria-valuenow`, `aria-pressed` bookmarks, focus-trapping `Dialog` with title/description wiring, keyboard-accessible tour controls, and no horizontal overflow at 390×844.

## 7. Verified limitations

- No authentication/multi-user accounts: Academy state is for the local profile (`profile_id: "local"`). This matches the local-first single-user design.
- Live capability counts depend on the runtime environment: the verified 2026-12-30 snapshot had ARTEX reachable and reported 27 tools operational / 1 missing dependency and 9 skills operational / 1 blocked; with ARTEX containers stopped, a fresh QA refresh reported 24/46/16/4 tools and 8 operational / 2 blocked / 90 pending skills. The UI always displays the current API result truthfully.
- ARTEX authenticated workflows were not exercised (login credentials/session unknown in QA); only status/capabilities, proxy/embed, licensing, and vendor presence are verified.
- Terminal execution is not OS-level sandboxed; see `terminal-academy-guide.md`.
- All changes remain uncommitted on top of `34b4c58` as required.
