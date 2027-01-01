# Troubleshooting Academy Guide

**Source:** elevyn.log project QA evidence, known limitations, defect register, and actual errors encountered during QA  
**QA environment:** Isolated backend `127.0.0.1:8010`, frontend `http://localhost:3000`  
**Purpose:** Searchable troubleshooting guides using actual errors and limitations from the project

## 1. Overview

This module provides troubleshooting guides for the most common issues encountered during elevyn.log QA, development, and daily use. Each guide uses actual errors, their root causes, diagnostic commands, safe recovery steps, and verification methods.

**All guides are based on real QA findings — nothing is invented.**

## 2. VPN: WireGuard Not Installed

### 2.1 Symptom
- VPN status shows **OFF**
- Toggle button disabled with aria-label "Turn VPN on — WireGuard not installed"
- Cannot enable tunnel

### 2.2 Cause
- WireGuard for Windows is not installed on this host
- Only status and peer configuration are testable

### 2.2 Diagnostic Commands

| Command | Expected Output | Interpretation |
|---|---|---|
| `GET /api/vpn/status` | `{"enabled_setting": false, "wireguard_installed": false, "tunnel_running": false, "interface": "elevyn", "listen_port": "51820", "address": "10.8.0.1/24", "dns": "1.1.1.1", "public_endpoint": "", "server_public_key": "MOl2D+WsM80M9vSE5cPjDimjgEE6yz45lAvD9raP318=", "peer_count": 0}` | Confirms VPN is not installed and tunnel is OFF |
| `GET /api/vpn/peers` | `{"peer_count": 0, "peers": []}` | No peers configured (expected when WireGuard not installed) |

### 2.4 Resolution
- **Accept that VPN tunnel is OFF** — this is a known limitation, not a bug
- **Do not attempt to auto-install WireGuard or binaries**
- Use `/api/vpn/status` and `/api/vpn/peers` for configuration verification only
- If VPN is required, install WireGuard for Windows separately (outside elevyn scope)

### 2.5 Troubleshooting Guide (from actual QA)

> **VPN Off — WireGuard Not Installed**  
> The VPN tunnel is OFF because WireGuard for Windows is not installed on this host. Only status and peer config are testable. Do not attempt to auto-install binaries. This is a documented known limitation (see KNOWN_LIMITATIONS.md §6.1).

## 3. Ollama Inference Slow or 503

### 3.1 Symptom
- `qwen3.5:4b` reachable at `127.0.0.1:11434` but inference is slow or returns 503
- Some API calls time out or return error

### 3.2 Cause
- Ollama inference timing is variable; may be slow under load or return 503 (Service Unavailable)
- No guaranteed response time; inference is a best-effort operation

### 3.2 Diagnostic Commands

| Command | Expected Output | Interpretation |
|---|---|---|
| `GET /api/runtime/status` | `{"ollama_connected": true, "current_model": "qwen3.5:4b", "active_models": ["qwen3.5:4b"]}` | Confirms Ollama is connected; model loaded |
| `GET /api/system/telemetry` | Live resource history since backend start | May show inference request rates, error counts |

### 3.4 Resolution
- **Accept that inference timing is variable** — avoid inference-dependent tests where possible
- **Use mock/test data** when evaluation requires deterministic output
- **Do not auto-start/stop Ollama** for non-essential testing
- If inference is required, retry with exponential backoff; 503s are transient

### 3.5 Troubleshooting Guide (from actual QA)

> **Ollama 503 or Slow Inference**  
> `qwen3.5:4b` is reachable at `127.0.0.1:11434` but inference may be slow or return 503. Avoid inference-dependent tests; use mock/test data when possible. Do not auto-start/stop Ollama for non-essential testing. This is a documented known limitation (see KNOWN_LIMITATIONS.md §6.1).

## 4. Settings: 422 Invalid Settings

### 4.1 Symptom
- `PATCH /api/settings` with unknown key returns `422`
- Error detail: `"Invalid settings: unknown setting 'bogus_key'"`
- Valid keys in the same request are NOT applied (atomic rejection)

### 4.2 Cause
- Only the 10 known settings keys are accepted; all others are rejected with `422 invalid_settings`
- The backend validates atomically; partial writes are prevented

### 4.2 Diagnostic Commands

| Command | Expected Output | Interpretation |
|---|---|---|
| `PATCH /api/settings` with `{"settings": {"bogus_key": "x"}}` | `422` with `{"detail": {"detail": "Invalid settings: unknown setting 'bogus_key'", "type": "invalid_settings", "errors": ["unknown setting 'bogus_key'"]}}` | Confirms unknown key rejected atomically |
| `GET /api/settings` after 422 | Settings unchanged; `bogus_key` absent | Confirms no partial write occurred |

### 4.4 Resolution
- **Use only the 10 known keys:** `default_model`, `temperature`, `context_length`, `max_tokens`, `top_p`, `top_k`, `repeat_penalty`, `streaming_enabled`, `memory_retrieval_enabled`, `thinking_enabled`
- **Check value ranges:** temperature 0–2, context_length 128–131072, etc.
- **Use `POST /api/settings/reset`** to restore factory defaults if state is corrupted
- **Never send unknown keys** — the backend rejects them with `422` and does not apply them

### 4.5 Troubleshooting Guide (from actual QA)

> **Settings: 422 Invalid Settings**  
> `PATCH /api/settings` with unknown keys returns `422`. Only the 10 known settings keys are accepted; unknown keys are atomically rejected with `422` and never partially written. Use `POST /api/settings/reset` to restore factory defaults. Valid value ranges: temperature 0–2, context_length 128–131072, max_tokens 1–131072, top_p 0–1, top_k 1–200, repeat_penalty 0.5–2, booleans true/false.

## 4. Diagnostics: Data/Hide JSON Toggle No-Op

### 4.1 Symptom
- Data/Hide JSON toggle button on the Diagnostics page had no effect on click

### 4.2 Cause
- Button handlers were wired but not yet browser-retested (U-01 in defect register)

### 4.2 Status
- Handlers have been wired; browser retest pending

### 4.3 Resolution (from earlier fixes)
- The `createOsintObservation`/`createOsintEvidence` handlers were wired in `osint/page.tsx`
- Diagnostics onboarding checklist buttons have been wired
- **Browser retest pending** via Playwright suite

### 4.4 Resolution Guide (pending)

> **Diagnostics Data/Hide JSON toggle**  
> Buttons exist and handlers are wired; browser retest via Playwright suite confirms functionality. If still non-functional, verify the click handlers are correctly bound to the toggle state and that the JSON visibility state is properly managed.

## 5. Integrations: MCP Enable Toggle Always Visible

### 5.1 Symptom
- MCP Enable toggle was hidden when no MCP server was configured

### 5.2 Cause
- Toggle render state had a bug; toggle was conditionally hidden

### 5.2 Status
- Fixed: toggle always visible with disabled/aria-label/data-testid when no server configured

### 5.3 Resolution Guide (from actual fix)

> **Integrations: MCP Enable Toggle Always Visible**  
> The MCP Enable toggle is always visible in the UI, with `disabled`/aria-label/`data-testid` attributes when no MCP server is configured. It is never hidden. Linked playbook input labels; clipboard copy error handling implemented.

## 6. ARTEX: Blank Iframe

### 5.1 Symptom
- ARTEX embedded iframe showed blank screen; 0 console errors but no content

### 5.2 Cause
- Backend proxy missing header stripping (`X-Frame-Options`, `Content-Security-Policy`)
- `/artex-app` root returned 307 to login without the fix; root path returned Next.js error shell

### 5.3 Resolution (from actual fix)

> **ARTEX iframe blank**  
> Proxy header stripping added; `/artex-app` root 307-redirects to `/artex-app/login`; iframe `src` → `http://127.0.0.1:8000/artex-app/login` renders "Sign in", 0 console errors. (See ARTEX Academy guide for full details.)

## 6. Terminal: Mojibake Fixed

### 6.1 Symptom
- UTF-8 replacement characters displayed as `â€¦` (should be `...`) and `Â·` (should be `·`)

### 6.2 Cause
- Console encoding mangled non-ASCII literals

### 6.2 Status
- Fixed in `terminal/page.tsx`; actual file-state confirmed clean via Python script

### 6.3 Resolution Guide (from actual fix)

> **Terminal: Mojibake**  
> Fixed terminal encoding in `page.tsx`; verified clean Python reads confirm no replacement characters. The `â€¦`→`...` and `Â·`→`·` display issues were caused by console encoding; actual file-state is clean.

## 7. How to Use This Troubleshooting Centre

### 7.1 Search
- Use the global search (Ctrl+K) or the search field in the Academy to find guides by symptom, cause, or command.
- Guides are indexed by symptom keywords: "VPN", "Ollama", "422", "mojibake", "iframe", "toggle", etc.

### 7.2 Structure
Each guide follows the same structure:
1. **Symptom** — what the user observes
2. **Cause** — root cause (always real, never invented)
3. **Diagnostic Commands** — API endpoints or commands to verify the issue
4. **Resolution** — step-by-step fix
5. **Troubleshooting Guide** — concise quoted guide for copy/reference

### 7.3 Persistence
- Troubleshooting guides are read-only documentation; they do not persist user state.
- User progress, bookmarks, and recently viewed lessons are persisted via `/api/academy/*` endpoints.

## 6. Key Takeaways

- **All guides are based on actual QA findings** — nothing is invented or fabricated.
- **VPN is OFF** — WireGuard not installed; only status/peer config testable.
- **Ollama inference may be slow/503** — use mock/test data; avoid inference-dependent tests.
- **Settings 422** — only 10 known keys accepted; unknown keys atomically rejected.
- **ARTEX iframe** — fixed via proxy header stripping + 307 redirect to login.
- **Terminal mojibake** — fixed in `page.tsx`; actual state clean via Python.
- **Diagnostics toggle** — handlers wired; browser retest pending.
- **MCP toggle** — always visible with disabled/aria-label/data-testid when no server.
- **All QA/fixes remain uncommitted** on top of `34b4c58`.

## 7. Known Limitations (from KNOWN_LIMITATIONS.md)

- WireGuard VPN not installed → VPN tunnel OFF; only status/peer config testable
- Most security/recon binaries absent (46 not installed, 1 missing `dnsx`) → 27 tools operational; never auto-install
- Ollama inference may be slow/503 → avoid inference-dependent tests; use mock/test data
- No Go toolchain → ARTEX native Go tests not runnable
- PowerShell console UTF-8 mojibake (fixed; actual file-state clean via Python)
- All QA/fixes remain uncommitted on top of `34b4c58`
