# elevyn.log

Local-first AI platform with Ollama runtime integration (Phase 3).

## Technology stack

**Frontend**
- Next.js (App Router), React, TypeScript, Tailwind CSS, ESLint

**Backend**
- Python 3.12, FastAPI, Pydantic, Uvicorn, HTTPX, python-dotenv, pydantic-settings

**Database**
- SQLite (persistent, file-based, local-only)

**AI runtime**
- Ollama (local, integrated)

## Prerequisites

- Node.js 20+ and npm
- Python 3.12 (for the backend)
- Git
- Ollama (for AI chat functionality)

## Installation

```bash
# 1. Clone / open the project root
cd C:\Users\Lenovo\elevyn.log

# 2. Frontend
cd frontend
npm install
cd ..

# 3. Backend (create virtual environment and install dependencies)
cd backend
python -m venv .venv
# Activate (Windows PowerShell):
.venv\Scripts\Activate.ps1
# Activate (Windows cmd):
.venv\Scripts\activate.bat
pip install -r requirements.txt
cd ..
```

## Ollama Setup

Install Ollama from https://ollama.com, then pull a model:

```bash
ollama pull qwen3.5:4b
```

Verify Ollama is running:

```bash
Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/tags" -UseBasicParsing | Select-Object -ExpandProperty Content
```

## Startup

Terminal A — Ollama (must be running before backend):

```bash
ollama serve
```

Terminal B — backend:

```bash
cd C:\Users\Lenovo\elevyn.log\backend
.venv\Scripts\Activate.ps1        # Windows PowerShell
# or: .venv\Scripts\activate.bat  # Windows cmd
uvicorn main:app --host 127.0.0.1 --port 8000
```

Terminal C — frontend:

```bash
cd C:\Users\Lenovo\elevyn.log\frontend
npm run dev
```

Then open http://localhost:3000 and verify:

- http://127.0.0.1:8000/api/health
- http://127.0.0.1:8000/api/runtime/status
- http://127.0.0.1:8000/api/models
- http://127.0.0.1:8000/api/conversations
- http://127.0.0.1:8000/api/projects

## Testing

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

Backend:

```bash
cd backend
.venv\Scripts\Activate.ps1
pip install pytest
pytest
```

## Roadmap

- Phase 0: project foundation, config, security baseline, health endpoint,
  local-only binding, CI-ready skeleton.
- Phase 1: frontend shell (dashboard, AI Workspace UI, navigation, placeholders).
- Phase 2: Ollama AI runtime integration — model discovery,
  streaming chat, runtime status, cancellation.
- Phase 3 (this release): persistent AI workspace — SQLite database,
  conversation persistence, project management, project files,
  generation settings, memory system, search, backup and recovery.
- Phase 4+: advanced AI workspace, model management, agents,
  controlled tool execution, skills and knowledge system,
  cybersecurity workspace, activity logs, settings center,
  UI/UX polish, security audit, final QA and release.

## Security

See docs/SECURITY.md. The backend binds to 127.0.0.1 only; no LAN or public
exposure, no arbitrary shell execution, no external CDNs/scripts/fonts. Ollama
base URL is fixed to localhost:11434 server-side — no SSRF vector. All user
data stays in the project directory under data/, workspace/, and logs/.
