# ELEVYN.LOG - Master Known Limitations

**Date:** 2026-12-28  
**Status:** Active

## Critical Limitations

### 1. No OS-Level Sandbox
Terminal processes run with the current user token. The command guard is textual defence-in-depth, NOT an OS sandbox. Terminal processes have the same permissions as the user running elevyn.log.

**Mitigation:** All commands require explicit human approval. Workspace roots are restricted. Child environment is stripped.

### 2. No Agent Orchestration Engine
Agents exist as configuration records only. No orchestration engine to assign tasks, track execution, or coordinate multi-agent workflows.

**Mitigation:** Manual terminal commands and manual approval workflow.

### 3. No Real Vulnerability Scanning
No vulnerability scanning tools are integrated. The cybersecurity schema exists but no actual scanning tools (Nmap, Nuclei, etc.) are wired up.

**Mitigation:** Manual terminal commands can be used with approved tools.

### 4. No Knowledge Ingestion Pipeline
No document upload, text extraction, chunking, or embedding pipeline. Knowledge base is manually populated.

**Mitigation:** Manual knowledge document creation through UI.

### 5. No Memory Retrieval Integration
Memory entries exist but are not automatically retrieved as conversation context.

**Impact:** Memory is stored but not used contextually in chat.

### 6. Windows-Only PTY Sessions
Terminal sessions use Windows ConPTY (pywinpty). Non-Windows hosts cannot open real PTY sessions.

**Mitigation:** Reports 501 (unsupported) on non-Windows hosts.

### 7. No Real Vulnerability Scanning Tools
No Nmap, Nessus, OpenVAS, or similar vulnerability scanners integrated.

**Mitigation:** Manual terminal commands can use installed tools.

### 8. No Agent Orchestration Engine
No multi-agent orchestration. Agents are configuration records only.

**Mitigation:** Manual terminal commands and manual approval workflow.

### 9. Terminal Limitations
- PowerShell Start-Sleep may not respond immediately to CTRL_BREAK
- WebSocket streaming may have timing issues under high load
- PTY escape sequence tracking is heuristic-based

**Mitigation:** Ctrl+C fallback, timeout-based cancellation

### 10. No AI Model Training/Fine-Tuning
The local Ollama model is used for inference only. No fine-tuning or training capabilities.

**Mitigation:** Manual model selection and configuration.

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
