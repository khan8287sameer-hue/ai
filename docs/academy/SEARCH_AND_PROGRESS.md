# Search, Progress, Bookmarks, and Recently Viewed

**Verified:** 2026-12-31 (Playwright + QA API + backend restart)

## 1. Global Academy search

Location: `/academy` dashboard (`academy-search-input` inside `academy-search`).

- Searches across all **15 modules** and **45 lessons** in the client-side Academy content model: module titles/descriptions/overview/tags and lesson titles/summaries/objectives/tags.
- Triggered as the user types; results panel (`academy-search-results`) shows matching modules/lessons with result rows (`academy-search-result-*`) and links to real routes.
- Filters (`academy-filter-difficulty`, `academy-filter-category`, `academy-filter-kind`) narrow results by difficulty, category, and kind (module/lesson).
- Difficulty chips on the dashboard (`academy-level-all`, `academy-level-beginner`, `academy-level-intermediate`, `academy-level-advanced`) filter the module grid; "All levels" restores all 15 cards.
- Clear button (`academy-search-clear`) clears query and filters and restores the full module grid.
- Empty state (`academy-search-empty`) appears when no result matches; it never fabricates matches.
- `Ctrl+K` focuses the global search input; the input has an accessible `aria-label`.
- Verified queries: `OSINT` returned OSINT Academy results; `dnsx` returned a matching advanced Security module; empty query `zzzznotfoundvalue` showed the empty state; clear restored 15 cards. Beginner chip returned 6 modules (all 15 after reset).

## 2. Progress model

- Every Academy module has exactly 3 lessons (45 total).
- Completion is stored per `(module_id, lesson_id)` in `academy_progress` (`completed` boolean, timestamps, optional `time_spent_seconds`).
- Lesson page: **Mark as completed** (`lesson-complete-button`) toggles completion through `PUT /api/academy/progress/{module_id}`; completed state shows `lesson-completed-badge` and `lesson-completion-status`. Undo and re-complete work and persist.
- Module page: progress card (`module-progress-card`) and lesson list badges/links (`module-lesson-*`) reflect completed lessons.
- Dashboard: welcome shows completed/total (e.g. 1/45) and overall percent (`academy-overall-percent`, 2% for 1/45); overall progressbar (`academy-overall-progress`, `role="progressbar"`, `aria-valuenow`) matches. Module cards show per-module progress; learning paths aggregate module progress (`academy-path-progress-*`).
- "Continue learning" button (`academy-continue-button`) targets a real lesson route based on recent/progress state.

## 3. Bookmarks

- Bookmark buttons exist on dashboard/search module cards and module pages (`academy-bookmark-{moduleId}`, `aria-pressed`).
- Backend: `GET /api/academy/bookmarks`, `PUT`/`POST /api/academy/bookmarks/{module_id}`, `DELETE /api/academy/bookmarks/{module_id}`; stored in `academy_bookmarks`.
- Dashboard "Bookmarked modules" section (`academy-bookmark-item-{moduleId}`) lists real bookmarks and links to modules.
- Verified add/remove toggle on module page, persistence in SQLite, presence after full page reload.

## 4. Recently viewed

- Module and lesson page mounts record the module via `PUT /api/academy/recently-viewed/{module_id}`.
- SQLite table `academy_recently_viewed` uses `ON CONFLICT ... DO UPDATE` to move the module to the front, then trims to the **5 most recent** modules.
- Dashboard "Recently viewed" section (`academy-recent-item-{moduleId}`) links back to modules; sidebar/lesson "recent" context uses the same persisted order.
- Verified: opening OSINT Academy recorded `osint-academy`; after visiting multiple modules the persisted order was `osint-academy,artex-academy,agents-academy,skills-academy,tools-academy`, surviving backend restart.

## 5. Persistence APIs

| Action | Endpoint |
|---|---|
| Load everything | `GET /api/academy/state` |
| Complete/update lesson | `PUT /api/academy/progress/{module_id}` body `{lesson_id, completed}` (also `DELETE /api/academy/progress/{module_id}/{lesson_id}`) |
| Add/remove bookmark | `PUT`/`DELETE /api/academy/bookmarks/{module_id}` |
| Record/read recent | `PUT /api/academy/recently-viewed/{module_id}`, `GET /api/academy/recently-viewed` |
| Onboarding | `POST /api/academy/onboarding/dismiss` / `open` / `reset`, `GET /api/academy/onboarding` |
| Tours | `POST /api/academy/tours/{tour_id}/start`, `PUT /api/academy/tours/{tour_id}`, `GET /api/academy/tours/{tour_id}` |

No browser-localStorage persistence is required. Backend restart check: before/after reopening the same SQLite QA database preserved onboarding dismissal (`explore_academy`), bookmark `osint-academy`, OSINT completion `osint-foundations`, recent list, and all four tour states.

## 6. Verified live result (after browser suite)

- Progress: 1/45 lessons complete (2% overall), OSINT module 33% (1/3), Security Investigator path 7% (1 of its lessons/modules as computed).
- Bookmark/recent visible on dashboard after reload.
- Backend validation rejects unknown module IDs (404 `academy_module_not_found`), invalid payloads (422), unknown/invalid tour IDs safely; owned by backend tests in `backend/tests/test_academy.py` (included in full pytest run).
