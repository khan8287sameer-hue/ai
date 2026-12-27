# elevyn.log

Local-first AI platform. Phase 0 = project foundation only (infrastructure,
configuration, security baseline). No product UI, no AI integration yet.

## Technology stack

**Frontend**
- Next.js (App Router), React, TypeScript, Tailwind CSS, ESLint

**Backend**
- Python 3.12, FastAPI, Pydantic, Uvicorn, HTTPX, python-dotenv, pydantic-settings

**Database**
- SQLite (initial configuration only)

**AI runtime**
- Ollama (integration deferred to Phase 2)

## Prerequisites

- Node.js 20+ and npm
- Python 3.12 (for the backend)
- Git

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

## Startup

Terminal A — backend:

```bash
cd C:\Users\Lenovo\elevyn.log\backend
.venv\Scripts\Activate.ps1        # Windows PowerShell
# or: .venv\Scripts\activate.bat  # Windows cmd
uvicorn main:app --host 127.0.0.1 --port 8000
```

Terminal B — frontend:

```bash
cd C:\Users\Lenovo\elevyn.log\frontend
npm run dev
```

Then open http://localhost:3000 and verify http://127.0.0.1:8000/api/health.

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

- Phase 0 (this release): project foundation, config, security baseline, health
  endpoint, local-only binding, CI-ready skeleton.
- Phase 1: frontend shell, database wiring, core API routes.
- Phase 2: Ollama AI runtime integration.
- Phase 3+: controlled execution engine, tools, agents (opt-in, approval-gated).

## Security

See docs/SECURITY.md. The backend binds to 127.0.0.1 only; no LAN or public
exposure, no arbitrary shell execution, no external CDNs/scripts/fonts.
