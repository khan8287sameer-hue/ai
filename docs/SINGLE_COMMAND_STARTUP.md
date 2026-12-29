# elevyn.log — Single-Command Local Startup

## Architecture: one repository, one product, two local runtimes

`elevyn.log` is a single local-first application stored in one repository with
two runtime folders:

| Folder | Stack | Role | Default address |
|---|---|---|---|
| `backend/` | Python / FastAPI / SQLite | Local engine: API, database, Ollama client, PTY terminal gateway, local folder picker, cybersecurity tool registry and scans | `http://127.0.0.1:8000` |
| `frontend/` | Next.js / React / TypeScript | User interface that calls the local backend API | `http://localhost:3000` |

Both bind to loopback only. The backend must stay on the local machine because
it reads and writes local SQLite data, talks to local Ollama
(`127.0.0.1:11434`), opens native Windows folder dialogs, streams PTY terminal
sessions, and detects/executes locally installed security tools through the
human approval gateway.

## Why Vercel is not used

Vercel hosts the Next.js frontend only. It cannot run the FastAPI backend or
provide local SQLite, Ollama, native folder picker, PTY terminal, or local
security tools. Even a frontend-only preview would call
`http://127.0.0.1:8000`, which in a visitor's browser points to the visitor's
own machine where no backend is running. Deploying the backend publicly would
expose terminal and file-system capabilities and break the local-first security
model. Run everything locally with the launcher below.

## Quick start

```powershell
cd C:\Users\Lenovo\elevyn.log
.\start-elevyn.ps1
```

Equivalent launchers:

- `.\start-elevyn.cmd` (double-click or from a terminal)
- `npm start` (from the repository root)
- `npm run start:prod` (production frontend build, then `next start`)

The launcher:

1. If `backend\.venv` or `frontend\node_modules` is missing (fresh clone), it
   automatically runs `setup-elevyn.ps1` to check prerequisites and install
   dependencies (unless `-SkipSetup` is passed).
2. Warns if Ollama is not reachable on `127.0.0.1:11434` (AI endpoints will
   report unavailable; the rest of the app still works).
3. Starts the FastAPI backend and waits for `GET /api/health`.
4. Starts the Next.js frontend and waits for the port to accept connections.
5. Opens `http://localhost:3000` in the default browser.
6. Streams process state; press `Ctrl+C` to stop both spawned processes.

### First-time setup script

```powershell
.\setup-elevyn.ps1
```

`setup-elevyn.ps1` checks for Python 3.11+ (3.12 recommended) and Node.js
20+, creates `backend\.venv`, installs `backend\requirements.txt`, installs
frontend dependencies with `npm install`, and creates `.env` from
`.env.example` if missing. It is safe to re-run.

| Setup option | Meaning |
|---|---|
| `-CheckOnly` | Verify prerequisites and print planned actions without installing |
| `-PullModel` | Pull the Ollama model if Ollama is reachable |
| `-Model <name>` | Override the model pulled by `-PullModel` (default `qwen3.5:4b`) |

## Options

```powershell
.\start-elevyn.ps1 `
    -BackendPort 8000 `
    -FrontendPort 3000 `
    -Prod `
    -NoBrowser
```

| Parameter | Default | Meaning |
|---|---|---|
| `-BackendPort` | `8000` | Loopback port for FastAPI (`NEXT_PUBLIC_BACKEND_URL` is set for the spawned frontend tree). |
| `-FrontendPort` | `3000` | Port for Next.js (`npm run dev -- -p <port>`). |
| `-Prod` | off | Run `npm run build`, then `npm run start` instead of `next dev`. |
| `-NoBrowser` | off | Do not open the browser automatically. |

If a service is already running on the target port, the launcher reuses it and
only starts the missing service. If both are already running, it prints the
URLs and exits without stopping them.

## Prerequisites (one-time)

You can run `.\setup-elevyn.ps1` instead of the manual steps below. The manual
equivalent is:

Backend virtual environment and dependencies:

```powershell
cd C:\Users\Lenovo\elevyn.log\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Frontend dependencies:

```powershell
cd C:\Users\Lenovo\elevyn.log\frontend
npm install
```

Ollama (optional, required for AI chat/models):

```powershell
ollama serve
```

## Logs

The launcher redirects child output to:

- `logs/backend.out.log`, `logs/backend.err.log`
- `logs/frontend.out.log`, `logs/frontend.err.log`

These are git-ignored runtime files.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Python 3.11+ ... was not found` | Install Python from <https://www.python.org/downloads/> and re-run `.\setup-elevyn.ps1`. |
| `Node.js 20+ and npm were not found` | Install Node.js from <https://nodejs.org/> and re-run `.\setup-elevyn.ps1`. |
| Auto-setup failed on first start | Run `.\setup-elevyn.ps1` directly and fix the reported error (usually internet access or missing prerequisite). |
| Backend did not become ready | Check `logs\backend.err.log`; ensure port `8000` is free. |
| Frontend did not start | Check `logs\frontend.err.log`; ensure port `3000` is free. |
| AI chat shows unavailable / 503 | Start `ollama serve` and ensure model `qwen3.5:4b` is pulled. |
| Ctrl+C left a process running | Check Task Manager for `python`/`node` started from this repo, or rerun the launcher after stopping them manually. |

## Verification endpoints

- `http://127.0.0.1:8000/api/health`
- `http://127.0.0.1:8000/docs`
- `http://localhost:3000`
