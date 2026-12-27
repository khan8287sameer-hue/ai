# Architecture — elevyn.log (Phase 3)

## Overview

elevyn.log is a local-first AI platform split into a Next.js frontend and a
FastAPI backend, communicating over HTTP on localhost only. Phase 3 integrates
a persistent SQLite database for conversations, projects, files, memory, and
settings. AI model execution happens entirely on the user's machine via Ollama
— no external AI APIs or cloud dependencies.

## Frontend architecture

- **Framework:** Next.js with App Router (`app/`), React, TypeScript (strict).
- **Styling:** Tailwind CSS.
- **Linting:** ESLint with Next.js config.
- **Structure:** `frontend/src/app/` contains route handlers;
  `frontend/src/components/` contains reusable UI.
- **External resources:** None. No CDNs, external scripts, or external fonts.
- **Backend communication:** Configured via `NEXT_PUBLIC_BACKEND_URL` (defaults
  to `http://127.0.0.1:8000`). All API calls go through
  `frontend/src/lib/api.ts`.
- **State management:** React hooks (`useConversation`, `useConversations`,
  `useProjects`, `useMemory`, `useSettings`, `useBackup`, `useSidebar`).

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
  - `GET /api/conversations` — list conversations
  - `POST /api/conversations` — create conversation
  - `GET /api/conversations/{id}` — get conversation
  - `PATCH /api/conversations/{id}` — update conversation
  - `DELETE /api/conversations/{id}` — delete conversation
  - `GET /api/conversations/{id}/messages` — list messages
  - `POST /api/conversations/{id}/messages` — send message
  - `POST /api/conversations/{id}/messages/stream` — stream response
  - `POST /api/conversations/{id}/messages/stop` — stop generation
  - `GET /api/projects` — list projects
  - `POST /api/projects` — create project
  - `GET /api/projects/{id}` — get project
  - `PATCH /api/projects/{id}` — update project
  - `DELETE /api/projects/{id}` — delete project
  - `GET /api/projects/{id}/conversations` — list project conversations
  - `POST /api/projects/{id}/conversations` — create conversation in project
  - `GET /api/projects/{id}/files` — list project files
  - `POST /api/projects/{id}/files` — upload file
  - `GET /api/projects/{id}/files/{file_id}/content` — read file content
  - `DELETE /api/projects/{id}/files/{file_id}` — delete file
  - `GET /api/settings` — get application settings
  - `PATCH /api/settings` — update application settings
  - `POST /api/settings/reset` — reset settings to defaults
  - `GET /api/memory` — list memory entries
  - `POST /api/memory` — create memory entry
  - `GET /api/memory/{id}` — get memory entry
  - `PATCH /api/memory/{id}` — update memory entry
  - `DELETE /api/memory/{id}` — delete memory entry
  - `DELETE /api/memory` — clear memory entries
  - `GET /api/memory/retrieve` — retrieve memories for AI context
  - `POST /api/memory/search` — search memory entries
  - `GET /api/search` — global search across entities
  - `GET /api/backup` — list backups
  - `POST /api/backup` — create backup
  - `POST /api/backup/restore` — restore from backup
- **Models:** `backend/app/models/` — Pydantic models for AI/chat and database
  entities.
- **Services:** `backend/app/services/ai/ollama_service.py` — HTTPX-based async
  client for the Ollama API (fixed to `http://127.0.0.1:11434`).
- **Database:** `backend/app/db/` — SQLite database layer with session
  management, schema migrations, and data repositories.
- **Error handling:** Global exception handler returning JSON error responses
  (no stack traces leaked to clients).
- **Host:** Bound to `127.0.0.1` only (loopback), configured via
  `BACKEND_HOST` / `BACKEND_PORT`.
- **CORS:** Only the local frontend origin (`http://localhost:3000`) is
  allowed. No wildcard origins.

## AI runtime separation

- Ollama is integrated and runs locally on the user's machine.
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
- Clients can cancel generation via `POST /api/chat/stop`, which closes only
  the affected stream without interrupting unrelated requests.
- Client disconnect is detected and streams are stopped early.

## Database

- **Engine:** SQLite (file-based, zero-config, local-only).
- **Path:** `DATABASE_PATH` (defaults to `data/elevyn.db`), inside the project
  directory; never synchronized outside the machine.
- **Migrations:** Schema versioning via `schema_migrations` table. Initial
  schema version is 1.
- **Foreign keys:** Enforced via `PRAGMA foreign_keys=ON`.
- **WAL mode:** Enabled for concurrent read/write access.
- **Tables:** conversations, messages, projects, project_files, memory_entries,
  application_settings, schema_migrations.
- **FTS5:** Full-text search virtual tables for conversations, messages,
  projects, and memory_entries.
- **Backup:** SQLite online backup API for transaction-safe copies.

## Directory layout

```
elevyn.log/
├── frontend/           # Next.js app (App Router, TS, Tailwind)
│   ├── src/
│   │   ├── app/        # Route handlers (dashboard, chat, settings, etc.)
│   │   ├── components/ # Reusable UI components
│   │   ├── hooks/      # React hooks (useConversation, useProjects, etc.)
│   │   ├── lib/        # API client, utilities
│   │   └── types/      # TypeScript type definitions
├── backend/            # FastAPI app
│   ├── app/
│   │   ├── api/        # API routes (health, runtime, models, chat,
│   │   │               conversations, projects, files, settings, memory,
│   │   │               search, backup)
│   │   ├── core/       # config, settings
│   │   ├── db/         # database session, schema, migrations, repositories
│   │   ├── models/     # Pydantic models
│   │   └── services/
│   │       └── ai/     # Ollama service layer
│   └── tests/          # automated tests (mocked Ollama)
├── data/               # local SQLite database (gitignored)
├── workspace/          # user files (gitignored)
├── workspace/backups/  # database backups (gitignored)
├── logs/               # application logs (gitignored)
├── docs/               # ARCHITECTURE.md, SECURITY.md
├── .gitignore
├── .env.example
└── README.md
```
