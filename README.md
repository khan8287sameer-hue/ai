# elevyn.log

A local-first AI + Cybersecurity OS that runs entirely on your own machine.
Chat with local models through [Ollama](https://ollama.com), plan and execute
development tasks through a human approval gateway, manage local projects and
files, and run authorized local security assessments with real tool detection.

No telemetry, no cloud dependency, no external CDNs — your data stays in the
project directory.

## Features

- **Local AI workspace** — conversations, streaming chat, model management and
  runtime status via local Ollama (`qwen3.5:4b` by default).
- **AI Providers + Secrets Vault** — hosted providers (OpenAI, Anthropic,
  Google, OpenRouter, Groq, Mistral, DeepSeek, xAI, custom) alongside local
  Ollama. API keys are encrypted at rest in a local secrets vault (Windows
  DPAPI; honest base64 fallback if DPAPI unavailable). Provider selection is
  available in the AI Workspace chat. Keys never leave your machine unless you
  send a message to the provider endpoint you configured.
- **AI task orchestration** — natural-language requests become ordered subtasks;
  any shell command requires explicit human approval before execution.
- **Multi-Agent Orchestration + Learning Lab** — planner → bounded workers with
  guard/approval, proposed file artifacts, and real model×dataset evaluations
  with honest metrics (no fabricated outputs).
- **Knowledge Ingestion + Hybrid RAG** — document upload (txt/md/code/json/csv/html/pdf/docx),
  chunking, local embeddings via Ollama (`nomic-embed-text`), and hybrid
  keyword+vector search injected as chat context. Honest "unavailable" states
  when Ollama or the embedding model is down.
- **Code Security Audit** — real SAST/dependency scanning using only installed
  tools (bandit, semgrep, gitleaks, pip-audit, npm audit, trivy). Approval-gated
  scans; no auto-install; no fabricated findings. Results promoted to the
  Security Center evidence vault.
- **Code Editor** — file tree, CodeMirror 6 syntax-highlighted editing, save
  with conflict detection, create/rename/delete, audit revisions. Restricted to
  registered local project roots.
- **MCP Servers + Playbooks** — local stdio MCP servers with discovered tools
  and approval-gated calls; reusable safety runbooks rendered to markdown.
- **Security Center** — guard policies/budgeted tasks, evidence-backed findings
  (SHA-256), asset inventory, exploration graph, and markdown/JSON reports.
- **Integrated terminal** — real Windows ConPTY sessions (PowerShell / CMD) with
  command classification, secret redaction, workspace-root containment and a
  one-shot approval gateway. The browser never executes shell commands.
- **Cybersecurity workspace** — real tool detection on the host, skills library,
  assessments, findings, asset inventory, threat intel, and loopback-only
  diagnostic scans (`whoami`, `ipconfig`, `netstat`, `nmap -sn`, `curl -I`)
  gated by the same approval queue.
- **Local project management** — register local folders with a native Windows
  folder picker, inspect files, and use detected stacks/commands.
- **Git integration** — repository status, history, diffs and managed clones.
- **Dashboards & intelligence** — live system telemetry and visualizations built
  from real local data with honest empty/error states.
- **Persistent local storage** — SQLite database, backup and restore, activity
  log, memory, knowledge and settings.
- **Diagnostics** — environment checks, onboarding checklist, and real probes
  for Ollama, tools, workspace, vault encryption, and API guard.

## Architecture

One repository, one local product, two local runtimes:

| Folder | Stack | Role | Address |
|---|---|---|---|
| `frontend/` | Next.js 16, React 19, TypeScript, Tailwind CSS | User interface | `http://localhost:3000` |
| `backend/` | Python 3.12, FastAPI, SQLite, Uvicorn | Local API, database, Ollama client, PTY/approval gateway, local tools | `http://127.0.0.1:8000` |

Both services bind to loopback only. The backend must run on your machine
because it uses local SQLite, local Ollama, native Windows dialogs, ConPTY
terminals and locally installed tools. **Vercel / cloud hosting is not
supported for the backend**; run everything locally with the launcher below.

## Requirements

- **Windows 10/11** (full functionality; terminal sessions use Windows ConPTY)
- **Python 3.11+** — 3.12 recommended
- **Node.js 20+** with npm
- **Git**
- **Ollama** (optional for startup; required for AI chat/models) —
  install from <https://ollama.com>

> Linux/macOS: the frontend and parts of the API may run, but Windows-only
> terminal sessions, native folder picker fallback and Windows cyber tools are
> not supported. Treat non-Windows as experimental/unsupported for now.

## Quick start

### Option A — clone and run (one command)

```powershell
git clone https://github.com/khan8287sameer-hue/ai.git elevyn.log
cd elevyn.log
.\start-elevyn.ps1
```

On a fresh clone, `start-elevyn.ps1` automatically runs
`setup-elevyn.ps1`, which checks prerequisites, creates `backend\.venv`,
installs Python and npm dependencies, and creates `.env` from `.env.example`.
It then starts the backend and frontend, waits until both are ready, and opens
`http://localhost:3000`.

If PowerShell blocks the script, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-elevyn.ps1
```

or use `start-elevyn.cmd` (double-click friendly).

### Option B — explicit setup, then start

```powershell
.\setup-elevyn.ps1
.\start-elevyn.ps1
```

`setup-elevyn.ps1` supports `-CheckOnly` to only verify prerequisites, and
`-PullModel` to pull the Ollama model if Ollama is running:

```powershell
.\setup-elevyn.ps1 -CheckOnly
.\setup-elevyn.ps1 -PullModel
```

### Enable AI features (Ollama)

```powershell
ollama serve
ollama pull qwen3.5:4b
```

Ollama is optional at startup: without it, AI chat and model endpoints report
unavailable while the rest of the app still works. The backend does not
auto-download models.

### Launcher options

```powershell
.\start-elevyn.ps1 -Prod -NoBrowser
.\start-elevyn.ps1 -BackendPort 8000 -FrontendPort 3000
```

| Option | Meaning |
|---|---|
| `-Prod` | Build the frontend and run `next start` instead of `next dev` |
| `-NoBrowser` | Do not open the browser automatically |
| `-BackendPort`, `-FrontendPort` | Override loopback ports |
| `-SkipSetup` | Fail instead of auto-running setup when dependencies are missing |

Logs are written to `logs/` (`backend.out.log`, `backend.err.log`,
`frontend.out.log`, `frontend.err.log`). Press `Ctrl+C` to stop both processes.
See [docs/SINGLE_COMMAND_STARTUP.md](docs/SINGLE_COMMAND_STARTUP.md) for details
and troubleshooting.

## Local URLs

- App: <http://localhost:3000>
- Backend health: <http://127.0.0.1:8000/api/health>
- API docs (Swagger): <http://127.0.0.1:8000/docs>

## Your data & privacy

- Runtime data lives in `data/`, `workspace/`, and `logs/` inside the project
  directory; these are git-ignored.
- `.env` is git-ignored; only `.env.example` (no secrets) is committed.
- No analytics, no telemetry, no phone-home, no external CDNs or fonts.
- Backend and frontend communicate only over localhost.

## AI Provider Network Behavior

elevyn.log can route chat to hosted AI providers (OpenAI, Anthropic, Google,
OpenRouter, Groq, Mistral, DeepSeek, xAI, custom) in addition to local Ollama.
This is strictly opt-in:

- **No automatic external calls.** The backend never phones home and never
  contacts a provider unless you explicitly add an API key in the AI Providers
  page and send a message to that provider from the chat UI.
- **Keys stay local.** API keys are encrypted at rest in the local secrets
  vault (Windows DPAPI, honest base64 fallback) and are never logged or
  returned in plaintext. They are sent only to the provider endpoint you
  configured, from your backend — never from the browser.
- **Loopback guard.** The backend rejects non-loopback Host headers and
  cross-site browser origins regardless of provider configuration.
- **Network vulnerability lookups are opt-in.** Code audit network tools
  (pip-audit, npm audit, trivy) require an explicit "Allow network" checkbox
  per scan.

Local Ollama remains fully private: all requests stay on `127.0.0.1:11434`.

## Security

elevyn.log provides real local terminal and security tooling. By using it you
agree to use it only on systems and networks you own or are explicitly
authorized to test. Key controls:

- Every shell command from AI/tasks/scans passes through the human approval
  gateway; nothing executes automatically.
- Commands are restricted to approved workspace roots, with a stripped child
  environment, bounded output/timeouts and secret redaction.
- Cyber scans are restricted to loopback targets and read-only diagnostic
  commands; no exploitation, credential theft, persistence or exfiltration.
- There is **no OS-level sandbox**: terminal processes run with your user
  token. Textual policy checks are defence-in-depth only.

Read [docs/SECURITY.md](docs/SECURITY.md) for the security model and
[SECURITY.md](SECURITY.md) for vulnerability reporting. Never expose the
backend to a network or the public internet.

## Development

Backend tests (from `backend\`, using the virtual environment):

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

Frontend checks (from `frontend\`):

```powershell
cd frontend
npm run lint
node --max-old-space-size=4096 node_modules/typescript/bin/tsc --noEmit
npm run build
```

Manual three-terminal startup and troubleshooting are documented in
[docs/SINGLE_COMMAND_STARTUP.md](docs/SINGLE_COMMAND_STARTUP.md). Architecture
and phase documentation lives in [`docs/`](docs/), including
[MASTER_ARCHITECTURE.md](docs/MASTER_ARCHITECTURE.md),
[MASTER_SECURITY_MODEL.md](docs/MASTER_SECURITY_MODEL.md) and
[MASTER_IMPLEMENTATION_STATUS.md](docs/MASTER_IMPLEMENTATION_STATUS.md).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. Security-sensitive changes must
preserve the local-first, approval-gated design.

## License

MIT — see [LICENSE](LICENSE).
