# Academy Authoring Guide

## 1. Where content lives

- Content types: `frontend/src/lib/academy/types.ts`
- Module/lesson content:
  - `frontend/src/lib/academy/modules-core.ts` — modules 1–5
  - `frontend/src/lib/academy/modules-platform.ts` — modules 6–10 (Tools, Skills, Agents, OSINT, ARTEX)
  - `frontend/src/lib/academy/modules-ops.ts` — modules 11–15
- Aggregation/search/learning paths: `frontend/src/lib/academy/modules.ts`
- Rendering: `frontend/src/components/academy/*` (`lesson-blocks.tsx` renders every block type; `live-registry-panels.tsx` renders live registry blocks).

Do not edit generated docs as the source of truth; edit the TypeScript content files and keep the module catalogue/coverage docs in sync.

## 2. Module shape

Each module object has: `id` (kebab-case), `order`, `title`, `description`, `overview`, `difficulty` (`beginner` | `intermediate` | `advanced`), `category`, `estimatedMinutes`, `icon`, `accent`, `apiEndpoints`, `relatedModules`, and `lessons`.

Each lesson has: `id` (kebab-case unique within module), `title`, `summary`, `estimatedMinutes`, `objectives` (string array), `blocks` (array of typed blocks), `knowledgeCheck` `{question, options, correctIndex, explanation}`, `exercise` `{title, steps}` (see existing lessons for exact shape), `relatedLessons` (`"module-id/lesson-id"`), `tags`.

## 3. Block types

| Block | Fields | Notes |
|---|---|---|
| `paragraph` | `text` | Main prose |
| `heading` | `text` | Section heading |
| `list` | `items`, optional `ordered` | Bulleted/numbered |
| `code` | `language?`, `label?`, `code`, `copyable?` | Copy button copies exact `code` text; verified `Copied` feedback |
| `callout` | `tone`, `title`, `text` | Tones include `info`, `warning`, `success`, `tip`, etc. (see `CalloutTone` in `types.ts`) |
| `steps` | optional `title`, `items: [{title, detail}]` | Step-by-step procedures |
| `table` | headers/rows per type definition | Comparisons/status tables |
| `example` | per type definition | Worked example |
| `facts` | `{label, value}[]` | Key facts strip |
| `diagram` | per type definition | Visual flow/structure |
| `live` | `widget: "tools" \| "skills" \| "agents" \| "artex"` | Fetches real API at runtime; never hardcode live statuses in a live block |

## 4. Truthfulness rules

- Only cite statuses verified from real APIs or documented QA snapshots; label snapshot dates.
- Never describe unavailable tools, blocked skills, or pending skills as usable. Pending skills must be described as returning `409 skill_not_wired`.
- Use `live` blocks for dynamic registries so the UI stays honest when the environment changes (for example ARTEX stopped changes tool/skill dependency states).
- Preserve ARTEX AGPL-3.0 notice and distinguish verified / partial / unavailable / unverified.
- Terminal content must state execution is **not OS-level sandboxed**.
- OSINT content must distinguish passive vs authorised active collection.

## 5. Adding or renaming a module/lesson

1. Add/edit the content in the appropriate `modules-*.ts` file.
2. Update `frontend/src/lib/academy/modules.ts` imports/order if adding a file or module.
3. **Backend validation**: `backend/app/api/academy.py` has `ACADEMY_MODULE_IDS` and module/lesson validation. Add the module ID there; unknown module IDs otherwise return 404 `academy_module_not_found` and progress/bookmark/recent writes fail.
4. Add/update tests in `backend/tests/test_academy.py` and run backend pytest.
5. Update `docs/academy/MODULE_CATALOG.md` and `docs/academy/LESSON_COVERAGE.md` (and relevant guide docs).
6. Run `npx tsc --noEmit`, `npm run lint`, `npm run build`, and the Playwright Academy suite.

## 6. Adding a tour step

Edit `frontend/src/lib/academy/tours.ts`: add a step with a unique `id`, `title`, `description`, and optional `target` selector. Prefer `[data-testid="..."]` on real rendered elements. Tour engine handles missing/hidden targets safely (`tour-missing-target`, no fake highlight). Keep `total_steps` in sync automatically via the steps array; persistence endpoints accept step positions.

## 7. Adding a live widget

Add the API client call in `live-registry-panels.tsx`, loading/error/retry states, a `data-testid`, and a truthfulness check. Implement a case in `LiveRegistryPanel`, extend `LiveWidgetKind` in `types.ts`, then place `{ type: "live", widget: "..." }` in lesson blocks. Avoid static claims that can contradict the live API; include a dated snapshot label only where useful.

## 8. Docs checklist

Required docs under `docs/academy/`:

- `architecture.md`
- `MODULE_CATALOG.md`
- `LESSON_COVERAGE.md`
- `tools-academy-guide.md`
- `skills-academy-guide.md`
- `AGENTS_GUIDE.md`
- `OSINT_GUIDE.md`
- `artex-academy-guide.md`
- `terminal-academy-guide.md`
- `security-integrations-guide.md`
- `settings-academy-guide.md`
- `troubleshooting-academy-guide.md`
- `command-reference-guide.md`
- `GUIDED_TOURS.md`
- `SEARCH_AND_PROGRESS.md`
- `AUTHORING_GUIDE.md`
- `TEST_REPORT.md`
- `FINAL_IMPLEMENTATION_REPORT.md`
