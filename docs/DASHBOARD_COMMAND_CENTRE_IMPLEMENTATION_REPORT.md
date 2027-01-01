# Dashboard Command Centre — Implementation Report

**Date:** 2026-12-28  
**Status:** Complete and live-verified  
**Scope:** Dashboard Command Centre redesign at `/` + Elevyn Integrated Terminal
(`/terminal`, dashboard panel, coding-workspace panel); local commits only, no
push/deploy.

---

## 1. Summary of work

The Dashboard Command Centre redesign is implemented and live at `/`, and the
Elevyn Integrated Terminal is implemented end-to-end (backend PTY session
manager, REST + WebSocket API, approval gateway, AI assist, frontend xterm.js
terminal, `/terminal` page, dashboard panel, coding-workspace panel).

All work committed locally; no push/deploy performed.

---

## 2. Backend changes

| File | Change |
|---|---|
| `backend/app/db/schema.py` | Schema v8: `terminal_sessions`, `terminal_audit_events`, `terminal_approvals` tables + indexes; migration `(8, "terminal_sessions_approvals")` |
| `backend/app/db/terminal_repo.py` | New: session/audit/approval CRUD, `utc_now_iso()`, `mark_stale_sessions_closed()` |
| `backend/app/core/config.py` | Terminal safety-limit settings (workspace roots, max sessions, idle/lifetime/command timeouts, output/input/ring bytes, max pending approvals) |
| `backend/app/api/system.py` | New: telemetry, pulse, model switch, scoped Ollana start/stop |
| `backend/app/services/system_service.py` | psutil sampler + Windows PDH GPU + Ollana probe/model switch |
| `backend/app/api/terminal.py` | New: `/api/terminal/*` REST + WebSocket routes |
| `backend/app/services/terminal_sessions.py` | New: pywinpty WinPTY session manager, streaming, housekeeping, interrupt (Ctrl+C for running commands; Ctrl+E/backspace line clear when idle) |
| `backend/app/services/terminal_approvals.py` | New: approval queue, approve/reject/execute/cancel/diagnose, one-shot gateway |
| `backend/app/services/terminal_ai.py` | New: local Ollana proposals + diagnosis (never executes) |
| `backend/app/services/terminal_gateway.py` | New: one-shot approved-command execution (shell=False, bounded, timeout, redacted) |
| `backend/app/services/terminal_policy.py` | New: cwd validation, env strip, secret redaction, command policy classifier |
| `backend/app/services/_console_break_helper.py` | Removed: WinPTY delivers raw `0x03` as real Ctrl+C for foreground commands, so no helper process is needed |
| `backend/main.py` | Registered `terminal_router`; lifespan starts/stops `terminal_sessions` |
| `backend/requirements.txt` | Added `pywinpty`, `psutil` |
| `backend/tests/test_system.py` | 7 tests; Ollana probe mocked; sampler state reset between tests |
| `backend/tests/test_terminal.py` | New: 25 real-PTY/policy/approval/gateway/cleanup tests |
| `backend/tests/test_persistence.py` | Updated for schema v8 (version 8, terminal tables) |

Baseline DB preserved; backup at
`backend/workspace/backups/elevyn_backup_20261228_024818.db`; no seeded rows
left in the live DB.

---

## 3. Frontend changes

| File | Change |
|---|---|
| `frontend/src/app/page.tsx` | Dashboard orchestrator; added compact collapsible `TerminalPanel`; hydration fix in `CommandHero` (SVG tick `.toFixed(2)`) |
| `frontend/src/app/terminal/page.tsx` | New: `/terminal` route — session tabs, active `TerminalSession`, collapsible AI assistant, status bar |
| `frontend/src/components/terminal/TerminalSession.tsx` | New: xterm.js PTY viewport over WebSocket; toolbar (interrupt, clear, copy, fullscreen, reconnect); status bar |
| `frontend/src/components/terminal/TerminalPanel.tsx` | New: compact single-session panel (Dashboard + Coding Workspace) |
| `frontend/src/components/terminal/AIAssistantPanel.tsx` | New: propose/preview/approve queue/diagnose panel |
| `frontend/src/components/layout/sidebar.tsx` | Terminal added as 14th nav item (`/terminal`, `Terminal` icon) |
| `frontend/src/app/chat/page.tsx` | Coding Workspace gains collapsible `TerminalPanel` |
| `frontend/src/lib/terminal.ts` | Expanded: full session/approval/AI/workspace API client + WS URL helper |
| `frontend/src/app/globals.css` | Added `.term-*` terminal styles + xterm.js CSS variable overrides |
| `frontend/package.json` / `package-lock.json` | `@xterm/xterm@6.0.0`, `@xterm/addon-fit@0.11.0` |

Existing dashboard panels/globe/hero/palette preserved; no unrelated rewrites.

---

## 4. Verification performed

- Backend `pytest`: 92 passing.
- Frontend `tsc --noEmit`: clean; `npm run lint`: 0 errors; `npm run build`:
  all 18 routes built (including `/terminal`).
- Live backend `/api/terminal/info`: `supported: true`; real PowerShell +
  CMD sessions stream output; approval create → approve+execute returns real
  output; secrets redacted.
- Browser-verified `/terminal`: 14 nav items incl. Terminal; "New session"
  creates session; xterm.js viewport renders; status bar live.

---

## 5. Commit plan (local only)

Logical groups:
1. Backend terminal service + API + router + lifespan + schema v8 + tests.
2. Frontend terminal lib + components + `/terminal` page + sidebar + dashboard
   panel + chat panel + styles.
3. Docs (audit update + design + data-source audit + test report +
   implementation report + terminal design + terminal security report).

Final commit message must contain `feat(ui): transform dashboard into AI command centre` (dashboard commit) — the terminal commits use `feat(terminal): ...`.

No push/deploy; confirm clean tree after committing.
