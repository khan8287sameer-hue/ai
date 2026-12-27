# Architecture — elevyn.log (Phase 0)

## Overview

elevyn.log is a local-first AI platform split into a Next.js frontend and a
FastAPI backend, communicating over HTTP on localhost only. Phase 0 establishes
the foundation: project structure, configuration, security baseline, and a
health endpoint. AI runtime integration (Ollama) is deferred to Phase 2.

## Frontend architecture

- **Framework:** Next.js with App Router (`app/`), React, TypeScript (strict).
- **Styling:** Tailwind CSS.
- **Linting:** ESLint with Next.js config.
- **Structure:** `frontend/` contains a standard Next.js application
  (`app/`, `components/`, `public/`, etc.). No dashboard, chat UI, or product
  screens exist in Phase 0.
- **External resources:** None. No CDNs, external scripts, or external fonts.
- **Backend communication:** Configured via `FRONTEND_BACKEND_URL` (defaults to
  `http://127.0.0.1:8000`).

## Backend architecture

- **Framework:** FastAPI (Python 3.12).
- **Entry point:** `backend/main.py` creates the `FastAPI` application.
- **Configuration:** `backend/app/core/config.py` — Pydantic Settings-backed
  `Settings` object loaded from `.env` with `.env.example` defaults.
- **Routes:** `backend/app/api/` — versioned API routers. Phase 0 exposes
  `GET /api/health` only.
- **Models:** `backend/app/models/` — Pydantic domain/response models.
- **Services:** `backend/app/services/` — business logic layer (empty in Phase 0).
- **Error handling:** Global exception handler returning JSON error responses
  (no stack traces leaked to clients).
- **Host:** Bound to `127.0.0.1` only (loopback), configured via
  `BACKEND_HOST` / `BACKEND_PORT`.

## AI runtime separation

- Ollama integration is **deferred to Phase 2**.
- No model calls, embeddings, or inference code exists in Phase 0.
- When introduced, the AI runtime will live behind a dedicated service layer
  in `backend/app/services/ai/`, configured via `OLLAMA_BASE_URL` and
  `DEFAULT_MODEL`, and subject to the security rules in docs/SECURITY.md.
- The backend will not ship or bundle models; it only talks to a locally-run
  Ollama instance if the user opts in.

## Database

- **Engine:** SQLite (file-based, zero-config, local-only).
- **Path:** `DATABASE_PATH` (defaults to `data/elevyn.db`), inside the project
  directory; never synchronized outside the machine.
- **Phase 0:** Initial configuration only — no tables, migrations, or ORM
  models yet. SQLAlchemy/alembic may be introduced in Phase 1 when needed.

## Future controlled execution engine

A controlled execution engine (tool use, terminal access, file operations) is
planned for post-Phase 0 and will be built as:

- A backend service with an explicit tool registry (name + JSON Schema args).
- A permission boundary: every call validated against the registry and denied
  by default.
- User approval step before execution; results and denials written to
  `logs/`.
- No shell passthrough; no arbitrary `os.system` / `subprocess` with user
  input.

## Directory layout

```
elevyn.log/
├── frontend/           # Next.js app (App Router, TS, Tailwind)
├── backend/            # FastAPI app
│   ├── app/
│   │   ├── api/        # API routes
│   │   ├── core/       # config, settings
│   │   ├── models/     # Pydantic models
│   │   └── services/   # business logic
│   └── tests/          # automated tests
├── data/               # local SQLite database (gitignored)
├── workspace/          # user files (gitignored)
├── logs/               # application logs (gitignored)
├── docs/               # ARCHITECTURE.md, SECURITY.md
├── .gitignore
├── .env.example
└── README.md
```
