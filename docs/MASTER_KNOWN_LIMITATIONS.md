# ELEVYN.LOG - Master Known Limitations

**Date:** 2026-12-28  
**Status:** Active

## Critical Limitations

### 1. No OS-Level Sandbox
Terminal processes run with the current user token. The command guard is textual defence-in-depth, NOT an OS sandbox. Terminal processes have the same permissions as the user running elevyn.log.

**Mitigation:** All commands require explicit human approval. Workspace roots are restricted. Child environment is stripped.

### 2. Agent Orchestration (powered by provider availability)
Multi-agent orchestration (planner → workers → guard/approval → artifacts) is implemented, but job execution requires a reachable AI provider (local Ollama or a configured hosted provider with API key). If no provider/model is reachable, jobs and eval runs fail with clear errors — never fabricated outputs.

**Mitigation:** Configure Ollama (`ollama pull qwen3.5:4b`) or add an API key in AI Providers.

### 3. Code Security Analysis (tool-dependent)
Code audit scans real local projects using only installed tools (bandit, semgrep, gitleaks, pip-audit, npm audit, trivy detected via `shutil.which`). Nothing is auto-installed. Network tools (pip-audit/npm/trivy) require explicit "Allow network" consent. Honest errors when no tools are installed — no fabricated findings.

**Mitigation:** Install tools manually (e.g. `pip install bandit semgrep gitleaks`) and refresh the tools list.

### 4. Windows-Only PTY Sessions
Terminal sessions use Windows ConPTY (pywinpty). Non-Windows hosts cannot open real PTY sessions.

**Mitigation:** Reports 501 (unsupported) on non-Windows hosts.

### 5. Terminal Limitations
- PowerShell Start-Sleep may not respond immediately to CTRL_BREAK
- WebSocket streaming may have timing issues under high load
- PTY escape sequence tracking is heuristic-based

**Mitigation:** Ctrl+C fallback, timeout-based cancellation

### 6. No AI Model Training/Fine-Tuning
The local Ollama model is used for inference only. No fine-tuning or training capabilities.

**Mitigation:** Manual model selection and configuration.

### 7. Local-only network
Hosted provider calls go to the provider endpoint you configure (OpenAI/Anthropic/Google/etc.). No automatic external calls without explicit user approval. Loopback-only CORS and Origin/Host guard protect the local API.

**Mitigation:** Add keys in AI Providers; network vulnerability lookups are opt-in.

### 8. No accessibility compliance
No WCAG/ARIA accessibility audit yet.

**Mitigation:** Keyboard navigation works; use browser zoom.

## Known Bugs

| Bug | Severity | Workaround |
|-----|----------|------------|
| PTY cancellation timing | Medium | Wait for timeout |
| WebSocket streaming under load | Medium | Reduce polling frequency |
| No mobile responsiveness | Medium | Use desktop |
| No accessibility compliance | Medium | Use keyboard navigation |

## Security Limitations

| Limitation | Mitigation |
|------------|------------|
| No OS-level sandbox | Approval gateway + workspace roots |
| No privilege elevation | Forbidden by policy |
| No external network access | Loopback only |
| No secret management | Secrets stripped from environment |
| No audit log encryption | Local filesystem only |
