# Complete UI Upgrade — Route Matrix

**Date:** 2026-12-28  
**Scope:** All frontend routes in elevyn.log

---

## 1. Complete Route Inventory

| # | Route | Label | Status | Protected? | Upgraded? | Sidebar Icon |
|---|---|---|---|---|---|---|
| 1 | `/` | Dashboard | Implemented | YES | NO (protected) | LayoutDashboard |
| 2 | `/intelligence` | Intelligence | Implemented | YES | NO (protected) | Radar |
| 3 | `/chat` | AI Workspace | Implemented | NO | YES | MessageCircle |
| 4 | `/projects` | Projects | Implemented | NO | YES | FolderKanban |
| 5 | `/git` | Git | Implemented | NO | YES | GitBranch |
| 6 | `/agents` | Agents | Implemented | NO | YES | Bot |
| 7 | `/models` | Models | Implemented | NO | YES | Cpu |
| 8 | `/tools` | Tools | Implemented | NO | YES | PlugZap |
| 9 | `/skills` | Skills | Implemented | NO | YES | BarChart3 |
| 10 | `/knowledge` | Knowledge Base | Implemented | NO | YES | BookOpen |
| 11 | `/memory` | Memory | Implemented | NO | YES | MemoryStick |
| 12 | `/terminal` | Terminal | Implemented | NO | YES | Terminal |
| 13 | `/activity` | Activity Logs | Implemented | NO | YES | Activity |
| 14 | `/settings` | Settings | Implemented | NO | YES | Settings |
| 15 | `/dashboard` | Dashboard redirect | Redirects to `/` | N/A | N/A | N/A |

**Total:** 14 unique routes (13 + redirect), 12 upgraded, 2 protected.

---

## 2. Protected Pages (Do Not Modify)

| Route | Reason | Visual Identity |
|---|---|---|
| `/` | Dashboard Command Centre — visual reference | Emerald/cyan hero, Three.js globe, drawers, palette |
| `/intelligence` | Intelligence Center — visual reference | Advanced holographic visualizations, CCTV-style HUD |

Both pages retain their current visual identity, functionality, and layout. No changes were made.

---

## 3. Upgraded Pages Summary

| Route | Page Title | Section Subtitle | Accent Color | Key New Features |
|---|---|---|---|---|
| `/chat` | Conversation | AI Workspace — Local chat interface | Cyan | Per-message copy/regenerate, streaming animation, token counter, AI side panel |
| `/projects` | Project Management | Project Management Workspace | Purple | Project cards, health indicators, file dialogs, honest empty states |
| `/git` | Git | Git version control | Green | Repo list, changes/history/branches, clone/pull/push, auth dialogs |
| `/agents` | Agent Operations Centre | Configure, enable, and monitor AI agent profiles | Purple | Agent cards, enable/disable, workload counts, honest config-only note |
| `/models` | Model Management Centre | Manage AI models from your local Ollama instance | Cyan | Model catalogue, pull progress, delete confirmation, honest spec display |
| `/tools` | Tool Management Centre | Configure tool definitions, permission boundaries | Purple | Tool catalogue, execution history, safety info, config/execution separation |
| `/skills` | Skills Library | Searchable catalogue of AI skills | Purple | Skill cards, categories, create/edit, honest execution-not-tracked note |
| `/knowledge` | Knowledge Intelligence Centre | Manage knowledge sources, search indexed documents | Purple | Document library, search, tags, categories, honest ingestion-not-tracked note |
| `/memory` | Memory Management | Persistent memories help the AI retain useful information | Purple | Memory entries, retrieval toggle, search, categories, edit/delete dialogs |
| `/terminal` | Integrated Terminal | Real local PTY sessions · browser never executes shell | Cyan | PTY session tabs, WebSocket streaming, AI proposal panel, approval queue |
| `/activity` | Operations & Audit Centre | Chronological activity timeline aggregated from real persisted local records | Purple | Chronological timeline, type filters, event details, honest empty states |
| `/settings` | System Configuration | Organized configuration groups. Changes are saved explicitly | Green | 7 sections, validation, save/reset, unsaved indicators, backup/restore |

---

## 4. Navigation Order (Sidebar)

1. Dashboard (`/`)
2. Intelligence (`/intelligence`)
3. AI Workspace (`/chat`)
4. Projects (`/projects`)
5. Git (`/git`)
6. Agents (`/agents`)
7. Models (`/models`)
8. Tools (`/tools`)
9. Skills (`/skills`)
10. Knowledge Base (`/knowledge`)
11. Memory (`/memory`)
12. Terminal (`/terminal`)
13. Activity Logs (`/activity`)
14. Settings (`/settings`)

---

## 5. Components Created (Design System)

| Component | File | Used By |
|---|---|---|
| PageShell | `components/layout/page-shell.tsx` | All 12 upgraded pages |
| PageHeader | `components/ui/page-header.tsx` | All 12 upgraded pages |
| SectionCard | `components/ui/section-card.tsx` | All 12 upgraded pages |
| EmptyState | `components/ui/empty-state.tsx` | All 12 upgraded pages |
| DataTable | `components/ui/data-table.tsx` | Agents, Models, Tools, Skills, Knowledge, Memory, Activity |
| Dialog | `components/ui/dialog.tsx` | Agents, Models, Tools, Skills, Knowledge, Memory |

---

## 6. Build Output

All 18 routes prerendered as static content:
`/`, `/_not-found`, `/activity`, `/agents`, `/chat`, `/dashboard`, `/git`, `/intelligence`, `/knowledge`, `/memory`, `/models`, `/projects`, `/settings`, `/skills`, `/terminal`, `/tools`
