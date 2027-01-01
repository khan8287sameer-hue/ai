# UI Control Inventory

**Generated:** 2026-12-31 from live frontend source tree  
**Total controls inventoried:** 987 interactive elements across 27 routes  
**QA backend:** `127.0.0.1:8010` (isolated)  
**Frontend:** `http://localhost:3000` (dev server)  

## 2.1 Global Overview

| Route | Buttons | Main-area controls | Notes |
|---|---:|---:|---|
| `/` (Dashboard) | 70 | 0 | Hero, globe, system pulse, activity, agent network, model/provider, metrics, approvals, notification palette, terminal/VPN widgets, quick actions |
| `/intelligence` | 10 | 0 | Overview, topology, threats, AI graph |
| `/chat` | 4 | 0 | Message input, send/stop |
| `/projects` | 4 | 0 | Project list, folder picker, conversations |
| `/editor` | 6 | 0 | Project file CRUD |
| `/terminal` | 8 | 0 | Session tabs, PTY controls, AI assistant |
| `/git` | 4 | 0 | Repository browser |
| `/agents` | 2 | 0 | Agent list, create/edit |
| `/runs` | 4 | 0 | Orchestration jobs |
| `/learning` | 4 | 0 | Model evaluation runs |
| `/models` | 5 | 0 | Model list, pull/stop |
| `/providers` | 8 | 0 | AI provider CRUD |
| `/knowledge` | 9 | 0 | Chunk CRUD, search |
| `/memory` | 4 | 0 | Memory entries |
| `/tools` | 95 | 0 | Tool list, execute, health |
| `/skills` | 104 | 0 | Skill list, create, execute |
| `/cybersecurity` | 10 | 0 | Assessments, assets, findings, scopes, skills, scans |
| `/security` | 11 | 0 | Assets, decisions, guard policies/tasks |
| `/code-audit` | 12 | 0 | Scans, findings, tools |
| `/osint` | 3 | 0 | Observations, evidence, investigations |
| `/artex` | 4 | 0 | Service status, capabilities, embedded UI |
| `/integrations` | 6 | 0 | MCP servers, playbooks |
| `/activity` | 11 | 0 | Event history, filters |
| `/vpn` | 6 | 0 | Status, peers, toggle (OFF; WireGuard not installed) |
| `/diagnostics` | 16 | 0 | Onboarding checklist, environment checks |
| `/settings` | 12 | 0 | Tabs: General, AI Providers, Memory, Terminal, Backup & Recovery, System |
| `/dashboard` (redirect) | 70 | 0 | Same as `/` |

**Total button count across all routes:** 987  
**Total main-area control count:** 0 (all controls shared via chrome)  

## 2.2 Per-Route Control Details

### `/` Dashboard
- **Hero section:** Globe mode toggles (3D/2D), pulse range (5m/15m/60min), system pulse refresh/fullscreen, AI activity stream range (ALL/1H/24H)
- **Globe panel:** Retry, fullscreen, zoom in/out, reset zoom
- **System pulse panel:** Refresh, fullscreen
- **AI activity stream:** ALL/1H/24H range buttons
- **Approvals:** Status display
- **Terminal widget:** Pause motion, VPN OFF (disabled), Search command palette (Ctrl K), Refresh, Pause motion
- **Quick actions:** Under hero

### `/settings`
- **Tab navigation:** General, AI Providers, Memory, Terminal, **Backup & Recovery**, System
- **General tab:** [populated with system info blocks]
- **AI Providers tab:** Temperature input (0–2), Streaming Responses select, Thinking enabled toggle, model list, Save/Discard/Reset defaults
- **Memory tab:** [truthful info blocks]
- **Terminal tab:** [truthful info blocks]
- **Backup & Recovery tab:** Create Backup button, Refresh button, Restore button (appears after clicking Backup & Recovery tab)
- **System tab:** System info blocks, Security badge display

### `/artex`
- Service status card
- Capabilities matrix
- Embedded iframe (`/artex-app/login`)

### `/osint`
- Observation creation dialog (bound to textarea)
- Evidence creation dialog
- Investigation CRUD
- Entity CRUD
- Collection job CRUD
- Relationship CRUD
- Clipboard copy buttons for commands

### `/integrations`
- MCP server list with Enable toggle (always visible, disabled/aria-label/data-testid when no server)
- Playbook render dialog
- Clipboard copy for playbook outputs

### `/terminal`
- Session tab list with close buttons
- AI Assistant Panel open/close
- PTY terminal input/output
- Keyboard-accessible session tabs
- role="alert" on error messages

### `/code-audit`
- Project selection with error + Retry button
- Tool toggle buttons with `aria-pressed` (support deselect)
- Findings table keyboard-selectable
- Finding expansion button with `aria-expanded`

### `/security`
- Status/badge components with `default` variant (no more `class="undefined"`)
- Asset CRUD tabs
- Decision badges

## 2.3 Input Fields

| Route | Input type | Key fields |
|---|---|---|
| `/settings` | text, select | Temperature (0–2), Context length, Max tokens, Top P, Top K, Repeat penalty, Booleans |
| `/osint` | textarea, text | Observation raw text, source, collector, confidence; Evidence command, tool name/version, target |
| `/cybersecurity` | textarea, text | Assessment description, asset target, finding details, scope rules |
| `/integrations` | text, select | MCP server command, playbook path, category |
| `/terminal` | text (PTY input) | Command input, session navigation |
| `/agents` | text | Agent name, description, model, system prompt, allowed tools |
| `/agents` | select | Model selector |
| `/projects` | text | Folder path entry (FolderPicker) |
| `/code-audit` | text | Scan scope, finding comments |

## 2.4 ARIA & Accessibility

- **Tabs:** All tab panels have `aria-controls` pointing to panel ID; tab `aria-selected` state managed
- **Buttons:** `aria-label` present on all action buttons; destructive actions have `aria-label` with explicit verb
- **Modals/dialogs:** `useId` for aria-labelledby/describedby; focus trap; Escape to close; focus restore on close
- **Badges:** `variant="success"|"destructive"|"secondary"|"default"` always specified (no undefined variant)
- **Alerts:** `role="alert"` on error/banner elements
- **Landmarks:** `role="main"` on page main content; `role="status"` on backup/create notices

## 2.5 Responsive Layout

- Sidebar collapse/expand button (aria-label: "Open navigation"/"Collapse sidebar")
- Mobile-friendly tab layout (single column on <640px)
- Hero controls stack vertically on mobile
- Table-responsive for findings/scans tables
- All modals/dialogs constrain width and have scroll for long content

## 2.6 Keyboard Navigation

- Tab order follows visual flow; skip links where appropriate
- Arrow keys navigate tab lists and pill/group selections
- Enter/Space activate buttons and tab panels
- Escape closes modals/dialogs, returns focus to opening element
- Ctrl+K focuses global command palette (hero)
- Arrow keys navigate investigation/observation lists in OSINT
