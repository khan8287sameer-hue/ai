# Guided Tours and Dashboard Onboarding

**Verified in browser:** 2026-12-31 (Playwright, isolated QA backend `127.0.0.1:8010`)

## 1. First-launch Dashboard welcome popup

`frontend/src/components/academy/dashboard-academy-hooks.tsx` is mounted at the top of the Dashboard `ContentArea` (`frontend/src/app/page.tsx`). It does not redesign the Dashboard.

| Requirement | Implementation |
|---|---|
| Heading | `WELCOME TO ELEVYN.LOG` |
| Message | ELEVYN ACADEMY introduction and what is persisted |
| Buttons | **Start Guided Tour**, **Explore Academy**, **Maybe Later** (`data-testid`: `onboarding-start-tour`, `onboarding-explore-academy`, `onboarding-maybe-later`) |
| Open trigger | Auto-opens only when backend `onboarding.dismissed === false` |
| Dismissal persistence | `POST /api/academy/onboarding/dismiss` with reason (`maybe_later`, `start_tour`, `explore_academy`, `closed`) stored in `academy_onboarding` SQLite row (`profile_id='local'`) |
| Returning users | Once dismissed, popup does not auto-open on reload/relaunch; user can reopen via the Dashboard welcome button (`dashboard-welcome-button`) |
| Explore Academy | Navigates to `/academy` and records `explore_academy` |
| Reset | Backend `POST /api/academy/onboarding/reset` re-enables first-launch behaviour |

Popup uses the shared accessible `Dialog` (focus trap, Escape close, `role="dialog"`, title/description IDs). The QA browser suite verified first launch, `Maybe Later` persistence, no re-interruption after reload, reopen, and `Explore Academy` navigation with persisted reason.

## 2. Tours and real targets

| Tour ID | Where | Steps | Real target selectors (`data-testid`) |
|---|---|---|---|
| `dashboard-onboarding` | Dashboard | 4 | `command-hero`, `hero-command-input`, `command-controls-panel`, `dashboard-tour-hooks` |
| `academy-dashboard` | `/academy` | 5 | `academy-welcome`, `academy-search`, `academy-learning-paths`, `academy-modules`, `academy-recent-bookmarks` |
| `academy-module` | `/academy/[moduleId]` | 4 | `module-hero`, `module-progress-card`, `module-lesson-list`, `module-related` |
| `academy-lesson` | `/academy/[moduleId]/[lessonId]` | 5 | `lesson-header`, `lesson-objectives`, `lesson-content`, `lesson-knowledge-check`, `lesson-complete-actions` |

Selectors live in `frontend/src/lib/academy/tours.ts`. The engine in `frontend/src/components/academy/guided-tour.tsx` measures the target's bounding box and renders a spotlight highlight (`tour-highlight`) plus card/backdrop. It scrolls/positions against the real element; it never invents a highlight when the target is absent.

## 3. Controls and persistence

- Buttons: **Previous** (`tour-prev`), **Next** (`tour-next`), **Skip** (`tour-skip`), **Restart** (`tour-restart`), **Close** (`tour-close`).
- Keyboard: `Escape` closes/skips; `ArrowLeft`/`ArrowRight` move steps while running.
- Step counter (`tour-step-counter`) and completion message **Guided tour complete** are shown.
- Starting calls `POST /api/academy/tours/{tour_id}/start`; each step/status change calls `PUT /api/academy/tours/{tour_id}` with `current_step`, `total_steps`, and `status` (`in_progress`/`completed`/`skipped`/`not_started`).
- State is stored in `academy_tours` and survives reload/backend restart. Completed tours show replay/restart controls; module/lesson tours can be launched from their tour buttons.

## 4. Missing-target safety

If a selector's element does not exist or is hidden, the highlight is not drawn and `tour-missing-target` appears in the card with a clear explanation. Navigation remains functional. This was verified by removing `[data-testid="academy-learning-paths"]` from the DOM during the `academy-dashboard` tour step 3: `tour-missing-target` appeared, zero `tour-highlight` elements existed for that step, and steps 4/5 still highlighted real elements.

## 5. Verification evidence

Playwright results (`academy_suite.js`, 40/40 passed):

- S1.1–S1.6: popup content/buttons, dismissal persistence, no returning-user popup, reopen, Start Guided Tour 4 steps with highlight coverage checks, Previous/Restart/complete, Skip persistence, Explore Academy navigation, no console/page/Academy API errors.
- S2.5–S2.6: Academy dashboard 5-step tour highlight geometry checks, missing-target safety, completion persisted, replay label after reload.
- S3.4: module 4-step tour highlight checks and completion persisted.
- S4.8: lesson 5-step tour highlight checks and completion persisted.

State after restart verified `dashboard-onboarding=skipped@1/4`, `academy-dashboard=completed@4/5`, `academy-module=completed@3/4`, `academy-lesson=completed@4/5` intact.
