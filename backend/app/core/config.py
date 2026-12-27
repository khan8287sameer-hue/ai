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

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


settings = Settings()
