# ELEVYN.LOG - Master Architecture

**Status:** Active Development  
**Version:** 1.0  
**Platform:** Windows 11, Ryzen 5 5500U, 16GB RAM

## System Overview

ELEVYN.LOG is a local-first AI + cybersecurity operating system. All processing occurs on localhost. No external network calls except those explicitly authorized by the user.

### Core Components

| Component | Technology | Responsibility |
|-----------|-----------|---------------|
| Backend | FastAPI + Python 3.12 | API server, business logic |
| Database | SQLite | Persistent storage |
| Frontend | Next.js 16 + React 19 | User interface |
| Terminal | pywinpty WinPTY | Real terminal sessions |
| AI | Ollama (qwen3.5:4b) | Local language model |
| Streaming | WebSocket + SSE | Real-time output |

### Data Flow

1. User submits request via frontend
2. Backend receives request via FastAPI route
3. Request is validated against security policy
4. If destructive, approval queue is created
5. Upon approval, command executes via PTY session
6. Output streams back via WebSocket
7. Result is stored in database and audit log

---

## 8. Data Flow Diagram (Text)

```
[User] --> [Frontend React] --> [FastAPI Backend] --> [PTY Session] --> [Shell]
   ^                                                            |
   |                                                            |
   +---------- [WebSocket Stream] <-----------------------------+
   |                                                            |
   +---------- [REST API Response] <----------------------------+
```

---

## 9. Security Boundaries

- Browser never executes shell commands
- All shell execution happens in backend PTY sessions
- All commands must pass policy classifier before execution
- Destructive commands require explicit human approval
- Secrets are redacted from audit logs and output
- No auto-elevation, no runas/sudo
- Terminals cannot modify approval/security policies
