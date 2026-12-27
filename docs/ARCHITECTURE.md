# Architecture — elevyn.log (Phase 2)

## Overview

elevyn.log is a local-first AI platform split into a Next.js frontend and a
FastAPI backend, communicating over HTTP on localhost only. Phase 2 integrates
the local Ollama AI runtime, enabling model discovery, streaming chat, and
runtime status monitoring. AI model execution happens entirely on the user's
machine via Ollama — no external AI APIs or cloud dependencies.

## Frontend architecture

- **Framework:** Next.js with App Router (`app/`), React, TypeScript (strict).
- **Styling:** Tailwind CSS.
- **Linting:** ESLint with Next.js config.
- **Structure:** `frontend/src/app/` contains route handlers; `frontend/src/components/` contains reusable UI.
- **External resources:** None. No CDNs, external scripts, or external fonts.
- **Backend communication:** Configured via `NEXT_PUBLIC_BACKEND_URL` (defaults to
  `http://127.0.0.1:8000`). All API calls go through `frontend/src/lib/api.ts`.

## Backend architecture

- **Framework:** FastAPI (Python 3.12).
- **Entry point:** `backend/main.py` creates the `FastAPI` application.
- **Configuration:** `backend/app/core/config.py` — Pydantic Settings-backed
  `Settings` object loaded from `.env` with `.env.example` defaults.
- **Routes:** `backend/app/api/` — versioned API routers:
  - `GET /api/health` — application health and version
  - `GET /api/runtime/status` — Ollama connection status and running models
  - `GET /api/models` — installed models from Ollama
  - `POST /api/chat` — streaming chat with Ollama (Server-Sent Events)
  - `POST /api/chat/stop` — stop active generation
- **Models:** `backend/app/models/ai.py` — Pydantic models for chat, models,
  runtime status, and errors.
- **Services:** `backend/app/services/ai/ollama_service.py` — HTTPX-based async
  client for the Ollama API (fixed to `http://127.0.0.1:11434`).
- **Error handling:** Global exception handler returning JSON error responses
  (no stack traces leaked to clients).
- **Host:** Bound to `127.0.0.1` only (loopback), configured via
  `BACKEND_HOST` / `BACKEND_PORT`.
- **CORS:** Only the local frontend origin (`http://127.0.0.1:8000`) is allowed.
  No wildcard origins.

## AI runtime separation

- Ollama is integrated in Phase 2 and runs locally on the user's machine.
- The backend talks to Ollama exclusively via `http://127.0.0.1:11434`.
- The Ollama base URL is fixed server-side — clients cannot override it,
  preventing SSRF and arbitrary external endpoint access.
- The backend will not ship or bundle models; it only talks to a locally-run
  Ollama instance.
- No external AI API (e.g., OpenAI, Anthropic) is used.
- No cloud dependencies.

## Streaming

- Chat responses stream from Ollama through FastAPI to the frontend using
  Server-Sent Events (`text/event-stream`).
- Tokens are forwarded as they arrive — no buffering of the complete response.
- Clients can cancel generation via `POST /api/chat/stop`, which closes and
  recreates the HTTP client, terminating the active SSE connection.

## Database

- **Engine:** SQLite (file-based, zero-config, local-only).
- **Path:** `DATABASE_PATH` (defaults to `data/elevyn.db`), inside the project
  directory; never synchronized outside the machine.
- **Phase 2:** No conversation persistence yet — conversations live in frontend
  memory only. Database wiring planned for a future phase.

## Directory layout

```
elevyn.log/
├── frontend/           # Next.js app (App Router, TS, Tailwind)
│   ├── src/
│   │   ├── app/        # Route handlers (dashboard, chat, settings, etc.)
│   │   ├── components/ # Reusable UI components
│   │   ├── hooks/      # React hooks (useConversation, useSidebar)
│   │   ├── lib/        # API client, utilities
│   │   └── types/      # TypeScript type definitions
├── backend/            # FastAPI app
│   ├── app/
│   │   ├── api/        # API routes (health, runtime, models, chat)
│   │   ├── core/       # config, settings
│   │   ├── models/     # Pydantic models
│   │   └── services/
│   │       └── ai/     # Ollama service layer
│   └── tests/          # automated tests (mocked Ollama)
├── data/               # local SQLite database (gitignored)
├── workspace/          # user files (gitignored)
├── logs/               # application logs (gitignored)
├── docs/               # ARCHITECTURE.md, SECURITY.md
├── .gitignore
├── .env.example
└── README.md
```
