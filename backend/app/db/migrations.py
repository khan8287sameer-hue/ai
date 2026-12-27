"""Database migration system for SQLite.

Tracks schema versions in the schema_migrations table and provides
safe, idempotent migration execution.
"""

import sqlite3
from typing import List, Tuple

from app.db.schema import (
    CREATE_TABLES,
    CREATE_INDEXES,
    FTS_TABLES,
    FTS_TRIGGERS,
    INSERT_DEFAULT_SETTINGS,
    INSERT_SCHEMA_VERSION,
    SCHEMA_VERSION,
)
from app.db.session import get_connection, transaction


def get_current_version() -> int:
    """Return the current schema version from the database."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT MAX(version) FROM schema_migrations"
        ).fetchone()
        if row and row[0] is not None:
            return row[0]
    except sqlite3.OperationalError:
        # schema_migrations table doesn't exist yet
        pass
    return 0


def is_migrated(version: int) -> bool:
    """Check if a specific migration version has been applied."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT 1 FROM schema_migrations WHERE version = ?",
            (version,),
        ).fetchone()
        return row is not None
    except sqlite3.OperationalError:
        return False


def run_migrations() -> List[Tuple[int, str]]:
    """Apply all pending migrations up to SCHEMA_VERSION.

    Returns a list of (version, name) tuples that were applied.
    """
    applied: List[Tuple[int, str]] = []
    current_version = get_current_version()

    if current_version >= SCHEMA_VERSION:
        return applied

    with transaction() as conn:
        # Create all tables
        for stmt in CREATE_TABLES:
            conn.execute(stmt)

        # Create all indexes
        for stmt in CREATE_INDEXES:
            conn.execute(stmt)

        # Create FTS virtual tables and triggers
        for stmt in FTS_TABLES:
            conn.execute(stmt)
        for stmt in FTS_TRIGGERS:
            conn.execute(stmt)

        # Insert default settings
        for stmt in INSERT_DEFAULT_SETTINGS:
            conn.execute(stmt)

        # Record schema version
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (1, 'initial_schema')"
        )
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (2, 'agents_schema')"
        )
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (3, 'tools_schema')"
        )

        applied.append((SCHEMA_VERSION, "tools_schema"))

    return applied


def needs_migration() -> bool:
    """Check if the database needs migration."""
    return get_current_version() < SCHEMA_VERSION


def initialize_database() -> None:
    """Initialize the database: run migrations if needed."""
    if needs_migration():
        run_migrations()
