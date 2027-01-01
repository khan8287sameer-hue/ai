# Elevyn Integrated Terminal — Design

**Date:** 2026-12-28  
**Status:** Implemented and verified (backend + frontend, live backend tested)  
**Scope:** Local-first AI + cybersecurity OS `elevyn.log`; no push/deploy.

---

## 1. Goals

Provide an integrated terminal inside `elevyn.log` where:

- The **browser never executes shell commands itself**; every session, input,
  output, approval and gateway run comes from the local backend on
  `127.0.0.1:8000` (loopback only, no CDNs, no telemetry).
- Real Windows PTY (pywinpty WinPTY backend) sessions for PowerShell 5.1 and CMD are
  supported on the dev host; when unavailable the backend reports `501`
  instead of simulating execution.
- Manual terminals and AI-assisted terminals are **distinct flows**: AI
  proposes/explains/previews commands but nothing runs until an explicit human
  approval decision, executed once through a one-shot gateway.
- Data integrity: real data only, source/last-updated/status shown, honest
  empty/unsupported states, no fake buttons, secrets redacted from logs and
  persisted output.

---

## 2. Architecture

```
frontend (Next.js 16)
  ├─ /terminal page  — session tabs, xterm.js PTY viewport, AI assistant panel
  ├─ Dashboard compact terminal panel (page.tsx)
  └─ Coding Workspace (/chat) terminal panel
      └─ xterm.js (@xterm/xterm 6.0.0, @xterm/addon-fit 0.11.0), client-only (ssr:false)

backend (FastAPI, 127.0.0.1:8000)
  ├─ app/api/terminal.py             — REST + WebSocket routes
  ├─ app/services/terminal_sessions.py — PTY session manager (pywinpty)
  ├─ app/services/terminal_approvals.py — human approval queue + gateway
  ├─ app/services/terminal_ai.py      — local Ollama proposals / diagnosis
  ├─ app/services/terminal_gateway.py — one-shot approved-command execution
  ├─ app/services/terminal_policy.py  — cwd validation, env strip, redaction,
  │                                   command policy classifier
  └─ app/db/terminal_repo.py          — SQLite persistence (schema v8)
```

### Session flow (manual terminal)

1. `POST /api/terminal/sessions` → backend spawns a `pywinpty.PtyProcess`
   (`powershell.exe -NoLogo -NoProfile` or `cmd.exe /Q`) inside an approved
   workspace root; metadata persisted to `terminal_sessions`.
2. Browser opens `WS /api/terminal/sessions/{id}/stream` → server pushes live
   PTY output; browser sends `input`/`resize`/`cancel` JSON frames.
3. On `Enter`, the backend policy classifier evaluates directly typed input
   lines: ordinary low/medium-risk commands (editing, redirection, pipelines,
   local tools, package managers, network clients, Git) submit to the PTY;
   forbidden, high-risk and critical commands are blocked with a WebSocket
   `notice` and audited. Interactive shell editing (history recall, tab
   completion, cursor/control editing) is forwarded to the shell so the
   terminal behaves normally.
4. `POST /api/terminal/sessions/{id}/cancel` interrupts a running foreground
   command with a real Windows Ctrl+C event via the WinPTY backend; at an idle
   prompt WinPTY's literal `c` artifact and any pending line are removed with a
   follow-up backspace cleanup.
5. `DELETE /api/terminal/sessions/{id}` terminates the process tree.

### AI-assisted flow (distinct from manual)

1. User describes a goal; `POST /api/terminal/assist` asks the local Ollama
   model for 1–3 command proposals as structured JSON.
2. Every proposal is classified by the backend policy. Proposals are **not**
   executed and do **not** create approvals automatically.
3. User submits a proposal → `POST /api/terminal/approvals` creates a pending
   approval (risk level, reasons, cwd, shell recorded).
4. Human explicitly approves/rejects via `POST /api/terminal/approvals/{id}/approve|reject`.
   Approve executes **once** through the one-shot gateway (fixed `shell=False`
   argv, validated cwd, stripped env, timeout, bounded output, exit code,
   redacted persisted output).
5. Failed/cancelled executions can be diagnosed via `POST /api/terminal/approvals/{id}/diagnose`
   (local Ollama, advisory only, never auto-executes).

---

## 3. API reference

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/terminal/info` | GET | Capabilities, shells, limits, policy (no sandbox flag = false) |
| `/api/terminal/workspace` | GET | Directory browser inside approved roots |
| `/api/terminal/sessions` | GET/POST | List / create PTY sessions |
| `/api/terminal/sessions/{id}` | GET/DELETE | Session metadata / close + process tree kill |
| `/api/terminal/sessions/{id}/input` | POST | Write input to PTY (policy-checked on Enter) |
| `/api/terminal/sessions/{id}/resize` | POST | Resize PTY |
| `/api/terminal/sessions/{id}/cancel` | POST | Ctrl+C interrupt / clear line |
| `/api/terminal/sessions/{id}/output` | GET | In-memory output ring snapshot |
| `/api/terminal/sessions/{id}/stream` | WS | Live PTY output + input/resize/cancel frames |
| `/api/terminal/audit` | GET | Redacted audit log |
| `/api/terminal/approvals` | GET/POST | List / create pending approvals |
| `/api/terminal/approvals/{id}` | GET | One approval record |
| `/api/terminal/approvals/{id}/approve|reject|execute|cancel|diagnose` | POST | Approval lifecycle |
| `/api/terminal/assist` | POST | Local Ollama command proposals (never executes) |

WebSocket origin is checked against `FRONTEND_ORIGIN` (localhost/127.0.0.1 only).

---

## 4. Backend components

### `terminal_sessions.py` — PTY manager
- Singleton `TerminalManager` started in FastAPI lifespan; marks stale sessions
  closed on startup; runs a 1 s housekeeping thread (idle / max-lifetime
  cleanup).
- Per-session reader thread pushes PTY output to an in-memory bounded ring and
  fans out to WebSocket subscribers; input line buffer is tracked so only
  verified lines submit on Enter.
- Session lifecycle: create → running → exited/closed/errored; process-tree
  cleanup on close/cancel/shutdown; audit events for start/input/exit/close.

### `terminal_approvals.py` — approval queue + gateway
- Persisted approval records (`pending` → `approved`/`rejected`/`executed`/
  `failed`/`cancelled`/`expired`); nothing executes before an explicit approve.
- Approve defaults to approve+execute via `run_oneshot_command` (fixed argv,
  `shell=False`, cwd validated, env stripped, timeout, bounded output, exit
  code, redacted output). Separate `execute` endpoint runs an already-approved
  request.
- Cancel aborts pending requests or in-flight gateway executions (process-tree
  kill).

### `terminal_ai.py` — local Ollama assist
- Proposes commands as JSON; diagnoses failed executions. No fallback
  fabrication when Ollama is unavailable (reports 503 honestly). Every
  suggestion is policy-classified and requires separate human approval.

### `terminal_gateway.py` — one-shot execution
- `subprocess.Popen(argv, shell=False, ...)`, fixed shell prefix, validated cwd,
  stripped child env, hard timeout, bounded capture (stdout+stderr),
  process-tree termination on timeout/cancel/overflow, redacted output, real
  exit code.

### `terminal_policy.py` — policy + cwd + secrets
- `resolve_workspace_cwd()` resolves relative paths against the primary
  approved root, canonicalises via `Path.resolve(strict=True)`, rejects
  traversal and symlink/junction escapes (must stay inside an approved root).
- `build_child_env()` inherits only an allowlist (SYSTEMROOT, PATH, PATHEXT,
  COMSPEC, WINDIR, TEMP, …), drops everything else (API keys, tokens, proxy
  creds), adds `TERM`, `COLORTERM`, `ELEVYN_TERMINAL`.
- `redact_secrets()` applies regex patterns for passwords/tokens/keys/Bearer/
  AWS/Slack/Google/JWT and credentials-in-URLs to audit summaries and persisted
  output.
- `classify_command()` → `low`/`medium`/`high`/`critical` + `forbidden` +
  `requires_approval`. Forbidden = privilege elevation (runas/sudo/-Verb RunAs)
  and elevyn.log self-tamper (.env, DB, approval/security internals). Critical
  = disk/boot/shutdown/drive-root/system-directory deletion and HKLM registry
  tampering. High (approval required) = services, scheduled tasks, registry,
  firewall, execution policy, permissions/ownership, process kill/spawn,
  dynamic eval and destructive Git. Medium (allowed manually for normal shell
  workflows) = file deletion/overwrite/redirection/copy/move/rename, network
  tools, package installs/publishes and remote Git. AI proposals are always
  routed through explicit human approval regardless of risk level.

---

## 5. Frontend components

- `components/terminal/TerminalSession.tsx` — xterm.js PTY viewport attached to
  a backend session over WebSocket; header (shell, session id), toolbar
  (interrupt/Ctrl+C, clear, copy, fullscreen, reconnect), status bar (cwd,
  geometry, live/offline); client-only via `next/dynamic({ ssr: false })`.
- `components/terminal/TerminalPanel.tsx` — compact single-session panel used
  on the Dashboard and in the Coding Workspace (`/chat`).
- `components/terminal/AIAssistantPanel.tsx` — propose commands, preview
  proposals with risk/risk reasons, submit for approval, pending approval queue
  with approve/reject/run/cancel/diagnose, diagnosis suggestions.
- `app/terminal/page.tsx` — dedicated `/terminal` route: session tabs, active
  `TerminalSession`, collapsible AI assistant panel, bottom status bar.
- `lib/terminal.ts` — API client (sessions, WS URL helper, approvals, assist,
  workspace, audit) and types matching backend response shapes.
- `app/page.tsx` — Dashboard gains a compact collapsible `TerminalPanel`.
- `app/chat/page.tsx` — Coding Workspace gains a collapsible `TerminalPanel`.
- `components/layout/sidebar.tsx` — Terminal added as the 14th nav item
  (`/terminal`, `Terminal` icon).

---

## 6. Security model (summary)

- Loopback backend only (`127.0.0.1:8000`); frontend originates all calls.
- Approved workspace roots only; cwd validated server-side (traversal +
  symlink escape rejected).
- Child environment stripped to an allowlist; no secrets inherited.
- Secrets redacted from audit logs and persisted gateway output.
- Manual terminals cannot run privilege elevation or touch elevyn.log
  internals (.env, SQLite DB, approval tables) when typed directly; high-risk
  and critical commands are blocked pending explicit AI approval. Interactive
  line editing is forwarded normally for terminal usability.
- AI proposals never auto-execute; explicit human approval required; each
  approved command runs exactly once through the gateway.
- The policy guard is **textual defence-in-depth, not an OS sandbox**: terminal
  processes run with the current user token. OS-level sandbox isolation for
  untrusted execution is **not implemented** and is documented honestly as
  unsupported in `docs/INTEGRATED_TERMINAL_SECURITY_REPORT.md`.

---

## 7. Verification

- Backend `pytest`: 92 passing (`test_system.py` 7, `test_terminal.py`
  real PTY/policy/approvals/gateway/cleanup, `test_persistence.py` schema v8).
- Live backend `/api/terminal/info` returns `supported: true`, both shells
  available.
- Live real-command verification: PowerShell session streams `LIVE_42`,
  `exit 7` → exit code 7; approval create → approve+execute → `APPR_9`.
- Frontend: `npx tsc --noEmit` clean, `npm run lint` 0 errors,
  `npm run build` produces all 18 routes including `/terminal`; browser-verified
  `/terminal` renders session tab + xterm.js viewport.
