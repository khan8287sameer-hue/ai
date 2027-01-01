# Terminal Academy Guide

**Source:** elevyn.log backend APIs at `127.0.0.1:8010`; frontend at `http://localhost:3000`  
**Key APIs:** `/api/terminal/sessions`, `/api/terminal/approvals`, `/api/terminal/ws` (WebSocket)  
**QA Reality:** Terminal execution is NOT OS-level sandboxed; all commands go through the human approval gateway and are bounded to the approved workspace root.

## 1. Terminal Session API

### POST `/api/terminal/sessions`

Create a new real PTY terminal session.

**Request:**
```json
{}
```

**Response:**
```json
{
  "session_id": "string",     // e.g. "sess_abc123"
  "shell": "powershell",      // or "cmd", "bash", etc.
  "cwd": "string",            // approved workspace root path
  "output_ring_size": number  // e.g. 50 (in-memory output ring)
}
```

**Purpose:** Establish a PTY terminal session that the user can input commands into, approve, and close.

### POST `/api/terminal/sessions/{session_id}/input`

Write input to an active terminal session.

**Request:**
```json
{
  "input": "command string"   // the command to send to the PTY
}
```

**Response:** Acknowledges input; command is queued for execution.

**Purpose:** Send a command to a running terminal session.

### DELETE `/api/terminal/sessions/{session_id}`

Close a terminal session and its process tree.

**Purpose:** Cleanly terminate the PTY and any running process.

### GET `/api/terminal/sessions`

List all terminal sessions.

**Response:** Array of session objects with `id`, `shell`, `cwd`, `status`, `process_running`.

### GET `/api/terminal/sessions/{session_id}`

Get terminal session metadata.

**Response:** Session details including `id`, `shell`, `cwd`, `status`, `pid`, `output_ring` (last N outputs).

### POST `/api/terminal/sessions/{session_id}/resize`

Resize a terminal session PTY.

**Request:**
```json
{
  "rows": number,   // e.g., 40
  "cols": number    // e.g., 120
}
```

### GET `/api/terminal/info`

Get terminal capabilities, shells, limits and policy.

**Response includes:**
- Available shells (powershell, cmd, etc.)
- Working directory constraints (approved workspace roots)
- Policy notes (see Security Limitations section below)

## 2. Approval Gateway

All terminal command execution goes through the human approval gateway. No command is executed until explicitly approved.

### POST `/api/terminal/approvals`

Create a pending terminal command approval request.

**Request:**
```json
{
  "session_id": "string",   // the terminal session
  "command": "string",     // the command to approve
  "description": "string"  // optional human-readable description
}
```

**Response:**
```json
{
  "approval_id": "string",   // e.g. "approval_xyz789"
  "status": "pending"
}
```

### GET `/api/terminal/approvals`

List pending approval requests.

### GET `/api/terminal/approvals/{approval_id}`

Get one approval request with full details.

### POST `/api/terminal/approvals/{approval_id}/approve`

Approve (and by default run once) a pending request.

**Purpose:** Execute the approved command in the terminal session.

### POST `/api/terminal/approvals/{approval_id}/cancel`

Cancel a pending request or abort an in-flight execution.

### POST `/api/terminal/approvals/{approval_id}/diagnose`

Ask local Ollama to diagnose an executed/failed request.

### POST `/api/terminal/approvals/{approval_id}/execute`

Execute an already-approved request (runs the command in the session).

## 3. Security Limitations (CRITICAL)

### The terminal is NOT OS-level sandboxed.

**Important safety rules:**

| Rule | Detail |
|---|---|
| **Workspace-bounded** | All commands run inside the **elevyn approved workspace root**. Commands cannot escape to arbitrary paths on the host filesystem. |
| **Approval-gated** | Every command must pass through `/api/terminal/approvals/{approval_id}/approve`. No command executes without explicit human approval. |
| **Audit-logged** | Console output is redacted in audit logs via `/api/terminal/audit`. Sensitive data (passwords, keys, paths) is stripped. |
| **No process isolation** | There is no OS-level process isolation between sessions. Multiple sessions share the same elevated context within the workspace root. |
| **Working directory** | All relative paths are resolved from the session's `cwd` (approved workspace root). Absolute paths must also be within the approved workspace. |
| **Session termination** | `DELETE /api/terminal/sessions/{session_id}` closes the process tree. |

### Do NOT assume:
- OS-level sandboxing or process isolation
- That commands can access host paths outside the workspace root
- That commands can run without approval
- That output is not audited/redacted

### Safety Pattern

1. Create session: `POST /api/terminal/sessions`
2. Review command in approval gateway
3. Approve: `POST /api/terminal/approvals/{approval_id}/approve`
4. Command executes in PTY within workspace root
5. Output appears in session output ring
6. Close session: `DELETE /api/terminal/sessions/{session_id}`

## 4. WebSocket Terminal (`/api/terminal/ws`)

For real-time, bidirectional terminal interaction:

- **Upgrade:** WebSocket upgrade from HTTP
- **Message format:** JSON messages over WebSocket
- **Input:** `{"type": "input", "data": "command\n"}` sends a command
- **Output:** `{"type": "output", "data": "command output\n"}` receives output
- **Audit:** All input/output is logged via `/api/terminal/audit`
- **Approval:** Commands still go through the approval gateway even via WebSocket

## 5. Execution Workflow

### Standard Workflow

1. **Create session:**
   ```
   POST /api/terminal/sessions
   → {"session_id": "sess_abc", "shell": "powershell", "cwd": "C:\\elevyn\\workspace"}
   ```

2. **Input command:**
   ```
   POST /api/terminal/sessions/sess_abc/input
   {"input": "dir C:\\elevyn\\workspace"}
   ```

3. **Approve command (if policy requires):**
   ```
   POST /api/terminal/approvals
   {"session_id": "sess_abc", "command": "dir C:\\elevyn\\workspace"}
   → {"approval_id": "auth_abc", "status": "pending"}
   ```

4. **Approve and execute:**
   ```
   POST /api/terminal/approvals/auth_abc/approve
   → command runs in PTY, output returned
   ```

5. **Close session:**
   ```
   DELETE /api/terminal/sessions/sess_abc
   ```

### Example: Listing Files

```
# 1. Create session
POST /api/terminal/sessions
→ {"session_id": "sess_001", "shell": "powershell", "cwd": "C:\\elevyn\\workspace"}

# 2. Input dir command
POST /api/terminal/sessions/sess_001/input
{"input": "dir"}

# 3. (If policy requires) Create approval
POST /api/terminal/approvals
{"session_id": "sess_001", "command": "dir"}
→ {"approval_id": "app_001", "status": "pending"}

# 4. Approve and execute
POST /api/terminal/approvals/app_001/approve
→ Output: listing of files in C:\elevyn\workspace

# 5. Close session
DELETE /api/terminal/sessions/sess_001
```

## 6. Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| `403 origin_forbidden` when creating session | Non-loopback Origin header | Use `http://localhost:3000` (not `127.0.0.1:3000`); all API requests go to loopback `127.0.0.1:8010` |
| Session created but no output | Command still awaiting approval | Create approval via `/api/terminal/approvals` → approve → execute |
| `409` or error when writing input | Session not found or closed | Create a new session; previous session may have been closed |
| Output contains mojibake (`â€¦`, `Â·`) | UTF-8 encoding issue in console display | **Fixed:** terminal/page.tsx encoding fix; actual file-state is clean; Python reads confirm no replacement chars |
| Cannot escape from running command | No Ctrl+C sent via approval gateway | Use `POST /api/terminal/approvals/{approval_id}/cancel` or send Ctrl+C via the approval system |
| Working directory not as expected | Session cwd not within approved workspace | Ensure working directory is under the approved workspace root (set at session creation) |
| WebSocket connection fails | Missing Origin header or wrong URL | Use `ws://localhost:3000/terminal/ws` with proper Origin; QA intercepts `http://127.0.0.1:8000/**` → `http://127.0.0.1:8010/**` |

## 7. Key Takeaways

- **Terminal execution is NOT OS-level sandboxed.** All commands are workspace-bounded, approval-gated, and audit-logged.
- **Every command** must go through the human approval gateway (`/api/terminal/approvals`).
- **Sessions** are PTY-based with a `session_id`, `shell`, and `cwd` (approved workspace root).
- **Output is redacted** in audit logs; sensitive data is stripped.
- **WebSocket** (`/api/terminal/ws`) provides real-time bidirectional interaction but still goes through approval.
- **The approved workspace root** is set at session creation and all paths are resolved from it.
- **Never assume** commands can escape the workspace or run without approval.
- Full terminal API reference available via `GET /api/terminal/info`.

## 11. Known Limitations (from KNOWN_LIMITATIONS.md)

- WireGuard VPN not installed → VPN tunnel OFF; only status and peer config testable
- Most security/recon binaries absent (46 not installed, 1 missing `dnsx`) → 27 tools operational; never auto-install
- Ollama inference may be slow/503 → avoid inference-dependent tests
- No Go toolchain → ARTEX native Go tests not runnable
- All QA/fixes remain uncommitted on top of `34b4c58`
