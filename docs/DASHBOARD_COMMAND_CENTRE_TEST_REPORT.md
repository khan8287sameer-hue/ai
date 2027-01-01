# Dashboard Command Centre — Test Report

**Date:** 2026-12-28  
**Status:** All tests passing  
**Scope:** Backend + frontend verification for the Dashboard Command Centre and
Integrated Terminal. No push/deploy.

---

## 1. Backend test results

`pytest` run from `backend/`:

| File | Tests | Result |
|---|---|---|
| `tests/test_system.py` | 7 | ✅ passing |
| `tests/test_terminal.py` | 25 | ✅ passing |
| `tests/test_persistence.py` | includes schema v8 migration | ✅ passing |
| **Total** | **92** | ✅ passing |

### `tests/test_system.py` (7 passing)
- Telemetry reports real measured metrics (CPU/RAM/disk, Ollana probe mocked).
- Pulse returns bounded real history and snapshot.
- Active-model switch + scoped Ollana start/stop.
- Model switch rejection + connectivity/availability controls.

### `tests/test_terminal.py` (25 passing)
Real PTY-backed tests against a temporary isolated DB + tmp workspace root:

- Policy classifier: low/medium/high/critical levels; `forbidden` rules
  (runas/sudo, `.env`, elevyn.log DB, approval internals); destructive and
  network commands require approval; `$null`/`nul` redirection excluded.
- Secret redaction: passwords, tokens, Bearer, `sk-`, `ghp_`, AWS, Slack,
  Google, JWT, `user:pass@` URLs all redacted; plain text untouched.
- Child env strips `OPENAI_API_KEY`, `AWS_SECRET_ACCESS_KEY`, etc.; inherits
  only allowlist; adds `TERM`, `COLORTERM`, `ELEVYN_TERMINAL`.
- Workspace cwd validation blocks `../`, absolute out-of-root, `\\?\`, missing
  paths, non-directories, and symlink/junction escapes; directory listing hides
  escaping links.
- `/api/terminal/info` returns `supported: true`, both shells available,
  `os_sandbox: false`, `auto_elevation: false`, `unrestricted_process_api:
  false`.
- Real PowerShell session: command runs, `CWD=` reported, `exit 7` → exit code
  7, `process_exited`; finished session rejects input (409).
- Real CMD session: `echo` streams, `exit /b 3` → exit code 3.
- Multiple sessions + WebSocket streaming: snapshot then live `output`,
  `notice` on policy-blocked input, resize updates PTY, WebSocket close does
  not kill the persistent session; `DELETE` closes process tree; per-session
  audit remains queryable.
- Manual terminal blocks destructive/network input (403, file untouched);
  history recall + Enter and tab completion blocked as unverifiable; Ctrl+C
  clears and next command runs; `input_blocked` audit events recorded.
- Session creation rejects unapproved cwd (`../outside`, absolute out-of-root,
  `\\?\`, missing, `bash` shell).
- Cancel interrupts a foreground command with real Ctrl+C (WinPTY); idle/blocked
  clearing uses Ctrl+E + backspaces so no stray character is inserted. Session
  stays usable afterwards; `session_cancelled` audit event.
- Idle session cleaned up by housekeeping (`idle_timeout`, actor `system`).
- Approval queue: forbidden commands refused (403) before queuing; reject
  flow executes nothing; approve+execute runs once (PowerShell `APPR_5`,
  CMD `CMD_APPROVED_9`); approve-without-execute then separate `execute`;
  pending cancel; failing command captures real exit code + output; session-bound
  approval uses session cwd; audit lifecycle (`approval_created`/`approved`/
  `executed`).
- Gateway: secrets redacted in output and audit; timeout kills process (<8 s);
  output limit (128 B) terminates with truthful error.
- AI assist: mocked local Ollama returns classified proposals, `executed: false`,
  no approvals created, no file changes; forbidden proposals flagged critical.
  Ollama connection failure → 503 `ollama_unavailable`; malformed JSON → 502
  `ai_invalid_response`; no fabrication.
- AI diagnose: requires executed request (400 otherwise); returns diagnosis +
  suggestions (all require approval); never creates approvals or executes.

### `tests/test_persistence.py`
- Schema migrations record all versions 1→8; migration `8` =
  `terminal_sessions_approvals`; tables `terminal_sessions`,
  `terminal_audit_events`, `terminal_approvals` present after migration.
- Upgrade from v3 handles terminal tables.

---

## 2. Frontend verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean (exit 0) |
| `npm run lint` | 0 errors (18 warnings, all unused-var/missing-dependency style) |
| `npm run build` | ✅ all 18 routes built, including `/terminal` |
| Browser: `/terminal` loads | nav shows 14 items incl. Terminal; "New session" creates a session; xterm.js viewport renders (1 `.xterm` container); status bar shows live |
| Dashboard homepage | terminal panel renders; all existing panels/globe/hero intact |

---

## 3. Live backend verification

Against the running backend (`127.0.0.1:8000`):
- `GET /api/terminal/info` → `supported: true`, PowerShell + CMD available,
  default cwd = `backend/workspace`.
- Real PowerShell session → `Write-Output ('LIVE_' + 42)` streams `LIVE_42`;
  `exit 7` → status `exited`, exit_code `7`, reason `process_exited`.
- Approval create → `pending`; approve+execute → `executed`, exit 0, output
  `APPR_9`.

---

## 4. Browser interaction checklist (per requirements)

| Check | Status |
|---|---|
| Globe drag/zoom; lazy 3D vs 2D toggle | implemented, lazy mount + 2D fallback |
| Pulse pause / polling range / toggles | implemented, 5 s polling, visibility-aware |
| Palette Ctrl+K + full-text search | implemented (`CommandPalette`) |
| Fullscreen (panels) | implemented (`.dash-panel:fullscreen`) |
| Notifications / approvals drawers | implemented (`NotificationsDrawer`, `ApprovalsDrawer`) |
| Model switch rejection + availability controls | implemented (`ModelProviderPanel`, `CommandControls`) |
| Responsive 390px | implemented (mobile sidebar drawer + breakpoints) |
| API-failure / stale states | notifications derive from polled errors; honest empty states |
| Reduced motion | animations disabled under `prefers-reduced-motion` |
| WebGL fallback | 2D canvas fallback when WebGL unavailable |
| Console clean after terminal backend | `/api/terminal/approvals` 404 resolved by terminal router |

---

## 5. Honest limitations

- OS-level sandbox isolation for untrusted terminal execution is **not
  implemented**; documented in `INTEGRATED_TERMINAL_SECURITY_REPORT.md`.
- No agent orchestration; Agent Network shows configured nodes only.
- No token usage estimation; shown as not recorded.
- GPU unavailable on non-Windows/without PDH; `supported: false`.
