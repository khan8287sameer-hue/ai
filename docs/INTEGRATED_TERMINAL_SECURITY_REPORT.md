# Elevyn Integrated Terminal — Security Report

**Date:** 2026-12-28  
**Status:** Implemented and verified  
**Scope:** Local-first AI + cybersecurity OS `elevyn.log`; backend on
`127.0.0.1:8000`; no push/deploy.

---

## 1. Threat model and trust boundary

The terminal feature lets a local user (via the browser) start real shell
sessions (Windows PowerShell 5.1 / CMD) hosted by the `elevyn.log` backend on
`127.0.0.1:8000`. The trust boundary is:

- **Trusted:** the local user operating the browser; the backend process
  (runs as the current user).
- **Untrusted input:** command text typed into manual terminals or proposed by
  the local Ollama model; all command text is treated as potentially hostile.
- **Network:** the backend listens on loopback only; WebSocket origin is
  checked against `FRONTEND_ORIGIN` (`localhost`/`127.0.0.1`). No external
  network is reachable from the frontend; the backend makes no outbound calls
  except the local Ollama probe.

The terminal process runs with the **current user token**. There is **no
elevation** and **no OS-level sandbox**.

---

## 2. Security controls

### 2.1 No browser-side execution
The browser never spawns a process or calls any shell API. All PTY sessions,
input, output, approvals and gateway executions live in the backend. The
frontend only renders xterm.js and sends JSON frames over a loopback WebSocket.

### 2.2 Approved workspace roots and cwd validation
Sessions and one-shot executions are confined to configured approved workspace
roots (default: `backend/workspace`, created if missing). `resolve_workspace_cwd()`
resolves relative paths against the primary root, canonicalises with
`Path.resolve(strict=True)`, and requires the result to be inside one of the
approved roots. Traversal sequences (`../`), absolute out-of-root paths,
device paths (`\\?\`, `.\`), UNC, and symlink/junction escapes are rejected.
Directory listing hides escaping links.

### 2.3 Stripped child environment
`build_child_env()` inherits only an allowlist
(SYSTEMROOT, WINDIR, COMSPEC, PATHEXT, PATH, OS, NUMBER_OF_PROCESSORS,
PROCESSOR_ARCHITECTURE, PROCESSOR_IDENTIFIER, SYSTEMDRIVE, HOMEDRIVE, HOMEPATH,
USERPROFILE, APPDATA, LOCALAPPDATA, PROGRAMFILES, PROGRAMFILES(X86),
COMMONPROGRAMFILES, COMMONPROGRAMFILES(X86), TEMP, TMP, PSModulePath), then adds
`TERM=xterm-256color`, `COLORTERM=truecolor`, `ELEVYN_TERMINAL=1`. Every other
variable (API keys, tokens, proxy credentials, app secrets) is dropped. A
second-layer name filter drops any variable whose name contains KEY, TOKEN,
SECRET, PASSWORD, PASSWD, CREDENTIAL, AUTH, COOKIE, SESSION or PRIVATE.

### 2.4 Secret redaction
`redact_secrets()` is applied to every audit summary and every persisted
gateway output. Patterns cover `password|passwd|secret|token|api_key|...`
key=value pairs, `Authorization: Bearer <cred>`, raw Bearer strings,
`sk-...`, `ghp_...`/`github_pat_...`, `AKIA...`, Slack tokens, Google keys,
JWTs, and `user:pass@host` URLs. Redacted output is truncated to a safe limit.

### 2.5 Command policy classifier
`classify_command()` returns `risk_level` (`low`/`medium`/`high`/`critical`),
`forbidden`, `requires_approval` and reasons.

- **Forbidden (never runs, even with approval):** privilege elevation
  (`runas`, `sudo`, `Start-Process -Verb RunAs`, `-Verb RunAs`) and elevyn.log
  self-tamper (`.env`, elevyn.log SQLite/DB files, `terminal_*`,
  `/api/terminal`, `app/api/terminal`).
- **Critical (approval required):** disk/partition/boot operations,
  shutdown/restart, security-event-log clearing, drive-root/system-directory
  deletion, HKLM/HKCR/HKU registry delete/restore, `regedit`.
- **High (approval required):** process kill/spawn, dynamic code evaluation
  (`iex`, `Invoke-Expression`), service/scheduled-task/registry/firewall/
  execution-policy/permission changes and destructive Git operations
  (`git clean`, `reset --hard`, force push, branch delete).
- **Medium (allowed in manual terminal):** file deletion/overwrite/redirection/
  copy/move/rename, network tools (`curl`, `wget`, `Invoke-WebRequest`, `ssh`,
  `ftp`, `nmap`, `docker pull/push/login/run`), package installs/publishes
  (`npm install`, `pip install`, `winget`, `choco`) and remote Git (`clone`,
  `push`, `fetch`). This keeps ordinary shell workflows usable without
  approval friction.
- **Low (allowed in manual terminal):** read-only inspection (`Get-ChildItem`,
  `git status`, `Write-Output`, …).

Directly typed forbidden, high-risk or critical lines are blocked with a
`command_blocked` notice and audited as `input_blocked` before the shell
receives Enter. Interactive line editing (history recall, tab completion and
cursor/control keys) is forwarded to the shell so the terminal works normally;
the classifier is textual defence-in-depth and does not reconstruct the final
shell buffer after interactive editing. AI proposals always require explicit
human approval regardless of risk level.

### 2.6 Approval gate (human-in-the-loop)
AI-proposed commands never execute automatically. `POST /api/terminal/assist`
returns proposals only; they must be submitted to `POST /api/terminal/approvals`
to become a pending request. A pending request moves to `approved` only via an
explicit human `approve` decision; approve defaults to running once through the
one-shot gateway. Reject / cancel / execute / diagnose are explicit endpoints.
Decisions are final (a decided request cannot be re-decided).

### 2.7 One-shot execution gateway
Approved commands run via `subprocess.Popen(argv, shell=False, ...)` using a
fixed shell argument vector (never user-supplied args, never `shell=True`):
`powershell.exe -NoLogo -NoProfile -NonInteractive -Command <cmd>` or
`cmd.exe /Q /D /C <cmd>`. Controls:
- validated cwd inside an approved root,
- stripped child environment,
- hard timeout (default 30 s) with process-tree termination,
- bounded stdout/stderr capture (default 256 KiB) with overflow termination,
- real exit code captured,
- output redacted before persistence,
- cancel aborts the process tree.

### 2.8 Manual-terminal interrupt
Cancellation uses the pywinpty WinPTY backend, which maps a standalone raw
`0x03` to a real Windows Ctrl+C console event for a foreground command. At an
idle prompt WinPTY emits a literal `c`; a short follow-up backspace burst
removes that artifact and any pending input line. An earlier ConPTY approach
was rejected because raw `0x03` written to a ConPTY input pipe is treated as
text by the hosted shell and does not interrupt a running pipeline.

### 2.9 Audit logging
All session start/input/exit/close, approval create/decide/execute/cancel, and
AI propose/diagnose events are persisted to `terminal_audit_events` with
redacted summaries/metadata. Raw PTY output is **not** persisted (in-memory
ring only).

### 2.10 Session lifecycle and cleanup
- Max live sessions (default 6), per-session idle timeout (default 1800 s) and
  max lifetime (default 14400 s) enforced by a housekeeping thread.
- Stale running sessions marked closed on backend startup.
- `DELETE /api/terminal/sessions/{id}` and backend shutdown terminate the
  process tree; finalized sessions are evicted from memory after 90 s.
- In-flight gateway executions are best-effort aborted on shutdown.

---

## 3. Honest limitations (unsupported / not implemented)

| Area | Status | Notes |
|---|---|---|
| OS-level sandbox | **Not implemented** | Terminal processes run with the current user token. The textual policy guard + stripped env + workspace cwd validation are **not equivalent** to an OS sandbox. Approved commands must be reviewed carefully. |
| Privilege elevation | **Forbidden** | No `runas`/`sudo`/`-Verb RunAs`; no auto elevation. Terminals cannot elevate. |
| Untrusted execution isolation | **Not available** | No container/VM/job-object isolation for untrusted commands. Documented as unsupported. |
| Modifying approval/security policy from terminal | **Forbidden** | `.env`, elevyn.log DB files, `terminal_*`, `/api/terminal` paths are always forbidden. |
| Non-Windows hosts | PTY sessions unavailable | `pty_available()` false on non-Windows; sessions report `501`. One-shot gateway is Windows-only. |
| Secret redaction completeness | Best-effort regex | Redaction is pattern-based; novel secret formats may not be matched. Review output before sharing. |
| PTY line tracking | Heuristic | Directly typed lines are tracked for policy checks; history recall, completion and complex editing are forwarded to the shell for normal usability and bypass the textual line guard. |

---

## 4. Verification

- Backend `pytest`: 92 passing, including terminal tests for PowerShell/CMD
  session start, interactive input, streaming WebSocket, multi-session, cwd
  traversal/symlink rejection, manual workflow/history/tab/high-risk guard, AI approval
  create/reject/approve+execute, timeout, cancel, cleanup, secret redaction
  in audit/output, and env secret stripping.
- Live backend verified: real PowerShell session streams output, `exit 7`
  returns exit code 7; approval create → approve+execute returns real output.
- Frontend: `tsc --noEmit` clean, `lint` 0 errors, `npm run build` produces all
  routes including `/terminal`; browser-verified `/terminal` renders session
  tab and xterm.js viewport.
