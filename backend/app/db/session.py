"""Database connection and session management for SQLite.

Provides a thread-safe, connection-managed SQLite interface with WAL mode,
foreign key enforcement, and transaction support.
"""

import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

from app.core.config import settings

_local = threading.local()


def _get_db_path() -> str:
    """Resolve the database path from settings."""
    return settings.DATABASE_PATH


def get_connection() -> sqlite3.Connection:
    """Get a thread-local SQLite connection.

    The connection is created once per thread and reused. WAL mode and
    foreign key enforcement are enabled on every connection.
    """
    if not hasattr(_local, "connection") or _local.connection is None:
        db_path = _get_db_path()
        # Ensure the data directory exists
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)

        conn = sqlite3.connect(db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA temp_store=MEMORY")
        _local.connection = conn

    return _local.connection


@contextmanager
def transaction():
    """Provide a transaction context manager.

    Commits on success, rolls back on exception.
    """
    conn = get_connection()
    try:
        conn.execute("BEGIN")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def close_connection() -> None:
    """Close the thread-local connection (for testing/shutdown)."""
    if hasattr(_local, "connection") and _local.connection is not None:
        _local.connection.close()
        _local.connection = None
