# Contributing to elevyn.log

Thanks for your interest in improving elevyn.log! This guide covers local
development, testing, and the rules that keep the project local-first and safe.

## Getting started

1. Fork and clone the repository (or clone upstream for read-only testing):

   ```powershell
   git clone https://github.com/<your-fork>/ai.git elevyn.log
   cd elevyn.log
   ```

2. Run first-time setup:

   ```powershell
   .\setup-elevyn.ps1
   ```

3. Start the app:

   ```powershell
   .\start-elevyn.ps1
   ```

4. Optional: for AI features, install [Ollama](https://ollama.com), run
   `ollama serve`, and pull the default model (`ollama pull qwen3.5:4b`).

Platform note: full functionality targets **Windows 10/11** (Python 3.11+ /
3.12 recommended, Node.js 20+). The terminal uses Windows ConPTY. Non-Windows
changes are welcome if they keep honest platform reporting and tests.

## Project layout

- `backend/` — FastAPI app (`app/api`, `app/db`, `app/services`, `app/models`),
  SQLite schema/migrations, tests in `backend/tests`.
- `frontend/` — Next.js App Router UI (`src/app`, `src/components`, `src/lib`,
  `src/hooks`).
- `docs/` — architecture, security, roadmap and phase reports.
- `start-elevyn.ps1` / `setup-elevyn.ps1` — local launcher and first-time setup.

## Tests and quality gates

Before opening a pull request:

```powershell
# Backend
cd backend
.\.venv\Scripts\python.exe -m pytest -q

# Frontend
cd ..\frontend
npm run lint
node --max-old-space-size=4096 node_modules/typescript/bin/tsc --noEmit
npm run build
```

All backend tests must pass; frontend must have no lint errors, no TypeScript
errors, and a successful production build. Do not weaken tests or mock away
real behavior to make them pass; tests must not require a running Ollama
instance or network access.

## Coding guidelines

- Match the existing structure, naming, and UI design system
  (`PageShell`, `PageHeader`, `SectionCard`, `EmptyState`, `DataTable`,
  `Dialog`).
- Use real local data only. Never fabricate findings, agents, scans, or
  metrics; show honest empty/error/unavailable states and make every control
  work or be clearly disabled.
- Keep responses typed in `frontend/src/lib/api.ts`; avoid `any`.
- Do not add external network calls, CDNs, telemetry, or third-party fonts.
- Keep the backend bound to `127.0.0.1` and Ollama fixed to
  `http://127.0.0.1:11434`.

## Security rules (mandatory)

- Never execute a shell command without explicit human approval through the
  terminal approval gateway.
- Do not add exploitation, credential theft, persistence, evasion,
  exfiltration, or auto-elevation capabilities. Cybersecurity tooling is
  authorized-scope, passive/active-separated, and loopback-first.
- Preserve workspace-root containment, stripped environments, output bounds,
  timeouts, and secret redaction.
- Never commit secrets, `.env`, databases, private evidence, or personal file
  paths. Keep `.env.example` free of real credentials.
- Report vulnerabilities privately per [SECURITY.md](SECURITY.md), not in public
  issues.

## Pull request process

1. Keep changes focused and describe the motivation and behavior changes.
2. Include or update tests and documentation for new behavior.
3. List the commands you ran and their results.
4. Update `docs/MASTER_IMPLEMENTATION_STATUS.md` and related docs when you
   complete or change a feature area.
5. Confirm the working tree contains no secrets or runtime data.

By contributing, you agree that your contributions are licensed under the
project's [MIT License](LICENSE) and that you will follow the
[Code of Conduct](CODE_OF_CONDUCT.md).
