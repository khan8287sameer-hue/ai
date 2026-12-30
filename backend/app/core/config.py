"""Application configuration loaded from environment variables.

Values are populated from `.env` (gitignored) with `.env.example` defaults.
All defaults are local-only and safe for development.
"""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_ENV: str = "development"
    APP_VERSION: str = "0.1.0"

    BACKEND_HOST: str = "127.0.0.1"
    BACKEND_PORT: int = 8000

    # Frontend origin for CORS. Supports both localhost and 127.0.0.1.
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    FRONTEND_BACKEND_URL: str = "http://127.0.0.1:8000"

    DATABASE_PATH: str = "data/elevyn.db"

    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"
    DEFAULT_MODEL: str = "qwen3.5:4b"

    # Local API protection: reject non-loopback Host headers (DNS rebinding)
    # and cross-origin browser requests from non-local origins. Loopback
    # origins on any port are allowed so custom launcher ports work.
    LOCAL_ORIGIN_GUARD: bool = True
    AI_REQUEST_TIMEOUT_SECONDS: float = 180.0

    # Git workspace. Managed clones are created under GIT_REPOS_ROOT and
    # local-only Git data (credential store, empty hooks folder) lives under
    # GIT_DATA_DIR. Both are relative to the backend working directory and
    # are ignored by Git (workspace/*).
    GIT_REPOS_ROOT: str = "workspace/repos"
    GIT_DATA_DIR: str = "workspace/git"

    # Integrated Terminal safety boundaries. Workspace roots are semicolon
    # separated and resolved relative to the backend working directory. Every
    # session and AI-approved command must run inside one of these roots.
    TERMINAL_WORKSPACE_ROOTS: str = "workspace"
    TERMINAL_MAX_SESSIONS: int = 6
    TERMINAL_IDLE_TIMEOUT_SECONDS: int = 1800
    TERMINAL_MAX_LIFETIME_SECONDS: int = 14400
    TERMINAL_COMMAND_TIMEOUT_SECONDS: int = 30
    TERMINAL_MAX_OUTPUT_BYTES: int = 262144
    TERMINAL_INPUT_MAX_BYTES: int = 16384
    TERMINAL_RING_BYTES: int = 262144
    TERMINAL_MAX_PENDING_APPROVALS: int = 100

    model_config = {
        # Read backend/.env (when running from the backend folder) and the
        # repository-root .env created by setup-elevyn.ps1. Later files take
        # precedence, so root .env overrides backend/.env if both exist.
        "env_file": (".env", "../.env"),
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


settings = Settings()
