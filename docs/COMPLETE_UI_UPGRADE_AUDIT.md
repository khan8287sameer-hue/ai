# Complete UI Upgrade — Audit & Implementation Plan

**Date:** 2026-12-28  
**Scope:** All non-protected frontend routes of elevyn.log  
**Protected pages (do not modify):** Dashboard `/`, Intelligence `/intelligence`

---

## 1. Route Matrix

| # | Route | Label | Status | Protected? | Notes |
|---|-------|-------|--------|------------|-------|
| 1 | `/` | Dashboard | Implemented (rich HUD, Three.js globe, drawers, palette) | YES | Visual reference — do not touch |
| 2 | `/intelligence` | Intelligence | Implemented (advanced visualizations) | YES | Visual reference — do not touch |
| 3 | `/chat` | AI Workspace | Implemented (chat, streaming, sidebar, model panel) | NO | Upgrade target |
| 4 | `/projects` | Projects | Implemented (CRUD, files, upload) | NO | Upgrade target |
| 5 | `/git` | Git | Implemented (repo status, diff, stage/commit/branch) | NO | Upgrade target |
| 6 | `/agents` | Agents | Implemented (CRUD, enable/disable) | NO | Upgrade target |
| 7 | `/models` | Models | Implemented (catalogue, pull, delete) | NO | Upgrade target |
| 8 | `/tools` | Tools | Implemented (CRUD, simulated execution, history) | NO | Upgrade target |
| 9 | `/skills` | Skills | Implemented (CRUD) | NO | Upgrade target |
| 10 | `/knowledge` | Knowledge Base | Implemented (documents, search, tags) | NO | Upgrade target |
| 11 | `/memory` | Memory | Implemented (CRUD, categories, retrieval toggle) | NO | Upgrade target |
| 12 | `/terminal` | Terminal | Implemented (PTY, WS, approvals, AI panel) | NO | Recently built; visual polish only |
| 13 | `/activity` | Activity Logs | Implemented | NO | Upgrade target |
| 14 | `/settings` | Settings | Implemented | NO | Upgrade target |
| 15 | `/dashboard` | Dashboard redirect | Redirects to `/` | N/A | Backwards-compat redirect |

Total implemented routes: 14 (13 unique + redirect). 12 require UI/UX upgrade.

---

## 2. Page-by-Page Findings

### A. `/chat` — AI Workspace
**Current state:** Functional chat with conversation sidebar, message area, composer, model selector panel, terminal panel. Uses `useConversation`/`useConversations` hooks, streams SSE from backend.

**Issues:**
- Layout is a basic 3-column split; no premium visual identity.
- Message rendering is functional but lacks markdown/code syntax highlighting, copy/edit/regenerate per-message controls.
- Model selector panel is hidden below `xl`; no token/usage indicators beyond a fake progress bar.
- No attachment interface.
- No contextual AI side panel.
- Empty/error states are basic.

**Plan:** Premium conversation layout with per-message actions, markdown rendering with syntax highlighting, copy/regenerate/edit controls, attachment UI, contextual AI side panel, token indicators from real data.

---

### B. `/projects` — Projects
**Current state:** Project CRUD, file upload/read/delete, file view dialog. Uses `useProjects` hook.

**Issues:**
- Basic card list; no project health indicators, no Git branch/repo status integration, no task history, no project-specific AI sessions.
- No detailed project view with tabs.
- Statistics could be fabricated — must use real data only.

**Plan:** Project cards with visual identity, health indicators from real data, Git repo status where available, detailed project view with tabs (overview, files, memories, sessions, settings), project-specific AI session link.

---

### C. `/git` — Git
**Current state:** Large page (50 KB) with repo status, diff, stage/commit/branch, remotes, etc.

**Issues:**
- Already fairly feature-rich; needs visual polish to match dashboard intelligence quality.
- Need to verify no fake data.

**Plan:** Visual polish only — preserve all functionality, upgrade card/panel styling, add empty/error states, improve diff viewer styling.

---

### D. `/agents` — Agents
**Current state:** Agent CRUD (name, instructions, model, permission profile), enable/disable, delete. Honest note that agents are configuration-only.

**Issues:**
- Basic card list; no agent detail view, no execution history, no workload visualization, no relationship graph.
- Create/edit uses inline dialog.

**Plan:** Agent Operations Centre — advanced agent cards, detail view, execution history from real data, enable/disable controls, workload visualization only where data exists, no fake activity.

---

### E. `/models` — Models
**Current state:** Model catalogue from Ollama, pull, delete, size/family/parameter/quantization info.

**Issues:**
- Basic layout; no model details view, no capabilities, no benchmarking, no comparison, no provider association UI.
- Honest about installed vs available.

**Plan:** Model Management Centre — catalogue cards, detail view, capabilities, pull progress, delete confirmation, benchmarking interface (real data only), comparison table.

---

### F. `/tools` — Tools
**Current state:** Tool CRUD, simulated execution dialog, execution history, enable/disable. Honest note that execution is simulated.

**Issues:**
- "Simulated execution" label present; need to keep honesty.
- No detail drawer, no safety information panel, no usage analytics beyond history list.

**Plan:** Tool Management Centre — catalogue with categories, detail drawer, safety information, execution history, enable/disable, separate config from execution.

---

### G. `/skills` — Skills
**Current state:** Skill CRUD (name, description, instructions, enabled). Basic list + dialog.

**Issues:**
- No search, no categories, no version info, no agent assignments, no execution history, no detail view.

**Plan:** Skills Library — searchable catalogue, categories, detail view, enable/disable, create/edit, version info where available, agent assignments.

---

### H. `/knowledge` — Knowledge Base
**Current state:** Document CRUD, search, tags, categories, expanded view. Honest about indexed docs.

**Issues:**
- Basic layout; no source details, no citation display, no ingestion history, no indexing progress, no relationship graph.

**Plan:** Knowledge Intelligence Centre — source management, indexing status, search, source details, citation display, ingestion history, progress, categories, freshness, retrieval status. Relationship graph only where real relationships exist.

---

### I. `/memory` — Memory
**Current state:** Memory CRUD, categories, retrieval toggle, search.

**Issues:**
- Basic layout; no memory overview stats, no project memory distinction, no inspection view, no privacy controls.

**Plan:** Memory Management — overview, conversation-derived vs project memory distinction, search, categories, source/timestamps, inspection, edit/delete, privacy controls. Clearly distinguish saved data from model context.

---

### J. `/activity` — Activity Logs
**Current state:** Activity timeline (need to verify exact implementation).

**Issues:**
- Need chronological timeline, search/filter, category filters, agent/model/tool/terminal/approval/error events, expandable details, export.

**Plan:** Operations & Audit Centre — chronological timeline, search/filtering, category filters, event sources, expandable details, export where supported. Real events only.

---

### K. `/terminal` — Terminal
**Current state:** Recently implemented — PTY sessions, WebSocket streaming, approval queue, AI assistant panel, compact Dashboard panel, Coding Workspace panel.

**Issues:**
- Visual polish only; enhance tabs, split layout, session manager, command history, output search, session info, approval queue, AI panel, process status, responsive layout, fullscreen.

**Plan:** Visual enhancements only; do not weaken security/permission boundaries.

---

### L. `/settings` — Settings
**Current state:** Settings page (need to verify exact implementation).

**Issues:**
- Need organized sections (General, Appearance, AI Providers, Local AI Runtime, Model Preferences, Network, Security, Terminal, Agent, Notifications, Storage, Backup, Advanced), validation, save/reset, unsaved indicators, confirmations.

**Plan:** System Configuration Centre — sectioned settings, descriptions, validation, save/reset, unsaved-change indicators, destructive confirmations, no secret exposure.

---

## 3. Design System Constraints

- **Palette:** Deep black (`#050505`), graphite (`#0f0f0f`), surface (`#141414`), borders (`#1a1a1a`), neon green (`#00ff88`), neon cyan (`#22e4ff`), purple (`#a78bfa`), magenta (`#ff4fd8`), orange/red controlled.
- **Typography:** Geist Sans (sans), Geist Mono (mono), self-hosted, no CDN.
- **Motion:** Respect `prefers-reduced-motion`; no continuous decorative animations; lazy-load heavy visualizations.
- **Data integrity:** Real data only; honest empty/error/unsupported states; no fake buttons; no fabricated stats.

---

## 4. Common Issues Across Pages

1. **Inconsistent layouts:** Each page uses a different card/dialog structure; no unified page shell beyond Sidebar+Header+PageWrapper.
2. **Basic empty states:** Most pages use simple centered text + icon; no actionable empty states.
3. **No detail views:** Most list-only pages lack a detail drawer/view.
4. **Inline dialogs:** Create/edit uses basic absolutely-positioned dialogs; no consistent dialog component.
5. **No visual identity per page:** All pages share the same neutral styling; no per-page accent color.
6. **No command palette:** No global Ctrl+K palette for navigation/quick actions.

---

## 5. Implementation Plan (Stages)

### Stage 1: Design system foundation
- Add per-page accent color tokens + shared "page shell" components (PageHeader, PageSection, DetailDrawer, DataTable, EmptyState, SectionCard).
- Add command palette component (Ctrl+K).
- Add markdown renderer with syntax highlighting for chat.

### Stage 2: Chat upgrade
- Premium conversation layout, per-message actions, markdown+code blocks, attachment UI, contextual AI side panel.

### Stage 3: Projects, Agents, Models, Tools
- Project/Agent/Model/Tool detail views, real-data health indicators, no fake stats.

### Stage 4: Skills, Knowledge, Memory
- Searchable catalogues, detail views, relationship graphs only where real.

### Stage 5: Activity, Settings
- Audit timeline, sectioned settings with validation.

### Stage 6: Terminal visual polish + Git polish
- Tabs, split, session manager, output search; Git visual polish.

### Stage 7: Global navigation + command palette
- Sidebar improvements, Ctrl+K palette.

### Stage 8: Testing, docs, commits
- tsc, lint, build, backend tests, browser verification, documentation, local commits.

---

## 6. Acceptance Criteria

- [ ] Every non-protected route audited
- [ ] Every remaining page upgraded meaningfully
- [ ] Dashboard unchanged
- [ ] Intelligence unchanged
- [ ] Terminal functionality preserved
- [ ] Every visible control has a working action or is clearly disabled
- [ ] No fake data displayed as real
- [ ] All routes build successfully
- [ ] Tests and limitations documented
