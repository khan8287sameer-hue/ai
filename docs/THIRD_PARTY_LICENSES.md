# Third-Party Licenses

elevyn.log itself is MIT-licensed (see `LICENSE`). Third-party components:

| Component | Location | License | Notes |
|---|---|---|---|
| **ARTEX** (complete vendored source) | `third_party/artex/` | **AGPL-3.0** | Full license text in `third_party/artex/LICENSE`; see `ARTEX_LICENSE_COMPLIANCE.md` |
| Next.js / React | `frontend/node_modules` (not vendored) | MIT | Installed from npm lockfile |
| CodeMirror 6 (`@uiw/react-codemirror`, `@codemirror/*`) | npm | MIT | Editor integration |
| FastAPI / Starlette / Uvicorn | Python venv (not vendored) | BSD-3-Clause | — |
| pypdf / python-docx | Python venv | BSD-3-Clause / MIT | RAG extraction |
| PostgreSQL 16 (ARTEX runtime) | Docker image `postgres:16-alpine` (digest-pinned in vendored compose) | PostgreSQL License | ARTEX's own database; not part of elevyn SQLite |
| Docker base images (node:22, golang:1.26.12, debian, python:3.12-slim) | ARTEX Dockerfiles (digest-pinned) | Respective upstream licenses | Pulled at first build; images then run locally |
| Go modules (ARTEX) | `third_party/artex/go.sum` | Respective upstream licenses (mostly BSD/MIT/Apache-2.0; see go.sum) | Fetched by Docker build from the Go module proxy; vendoring modules for fully-offline builds is future work (see independence audit) |
| Ollama models (optional) | User machine (`ollama pull`) | Model-specific | Never auto-downloaded by elevyn.log |

No other third-party source is copied into this repository. Python/Node
dependencies are installed from lockfiles (`requirements.txt`,
`frontend/package-lock.json`, ARTEX `go.sum` / `web/package-lock.json`)
at setup/build time.
