# ELEVYN.LOG - Master Security Model

**Date:** 2026-12-28  
**Status:** Active

## Security Principles

1. **Loopback only** - Backend binds to 127.0.0.1 only
2. **No browser shell execution** - Browser never executes shell commands
3. **Approval gateway** - All commands require explicit human approval
4. **No auto-elevation** - No runas/sudo/-Verb RunAs
5. **Secret redaction** - All secrets redacted from logs and output
6. **Policy classifier** - Commands classified by risk level
7. **Workspace confinement** - Terminals confined to approved workspace roots
8. **Audit trail** - All actions logged and auditable

## Approval States

| Status | Description |
|--------|-------------|
| pending | Awaiting human decision |
| approved | Approved, awaiting execution |
| executed | Successfully executed |
| rejected | Rejected by user |
| failed | Execution failed |
| cancelled | Cancelled before/during execution |
| expired | Expired before decision |

## Policy Classifier Levels

| Level | Description | Action |
|-------|-------------|--------|
| low | Read-only inspection commands | Allowed in manual terminal |
| medium | File overwrite, copy, redirect | Requires approval |
| high | Process kill/spawn, dynamic eval | Requires approval |
| critical | Disk operations, shutdown, registry | Requires approval |

## Forbidden Commands (Never Allowed)

- Privilege elevation (runas, sudo, -Verb RunAs)
- elevyn.log self-tampering (.env, databases, approval files)
- Disk formatting/boot configuration
- Network access without explicit approval

## Session Security

- WinPTY/PTY sessions run with current user token
- No OS-level sandbox (documented limitation)
- Stripped child environment (allowlist only)
- Ctrl+C console interrupt for cancellation
- Session timeout (idle/lifetime limits)

## Approval Workflow

1. User submits command via terminal or AI assist
2. Policy classifier evaluates risk level
3. If low risk: submit to PTY session directly
4. If medium/high/critical: create approval request
5. Human reviews and approves/rejects
6. If approved: execute via one-shot gateway
7. Output captured and redacted
8. Audit event recorded
