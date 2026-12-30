"""Database migration system for SQLite.

Tracks schema versions in the schema_migrations table and provides
safe, idempotent migration execution.
"""

import sqlite3
from typing import List, Tuple

from app.db.schema import (
    CREATE_TABLES,
    CREATE_INDEXES,
    FTS_REBUILD,
    FTS_TABLES,
    FTS_TRIGGERS,
    INSERT_DEFAULT_SETTINGS,
    INSERT_SCHEMA_VERSION,
    SCHEMA_COLUMN_MIGRATIONS,
    SCHEMA_MIGRATIONS,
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

    All schema statements are idempotent (CREATE ... IF NOT EXISTS), so the
    full schema is re-applied and any missing version rows are recorded. This
    keeps upgrades from older databases (e.g. version 3 -> 4) safe.

    Returns a list of (version, name) tuples that were newly recorded.
    """
    current_version = get_current_version()

    if current_version >= SCHEMA_VERSION:
        return []

    with transaction() as conn:
        # Create all tables
        for stmt in CREATE_TABLES:
            conn.execute(stmt)

        # Apply additive column migrations (ALTER TABLE ADD COLUMN) that are
        # still missing on databases created before that schema version.
        for version, table, column, definition in SCHEMA_COLUMN_MIGRATIONS:
            if version > SCHEMA_VERSION:
                continue
            columns = {
                row[1]
                for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
            }
            if columns and column not in columns:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")

        # Create all indexes
        for stmt in CREATE_INDEXES:
            conn.execute(stmt)

        # Create FTS virtual tables and triggers
        for stmt in FTS_TABLES:
            conn.execute(stmt)
        for stmt in FTS_TRIGGERS:
            conn.execute(stmt)

        # Rebuild FTS indexes so pre-existing rows are searchable with the
        # current triggers (FTS5 external-content tables do not backfill).
        for stmt in FTS_REBUILD:
            conn.execute(stmt)

        # Insert default settings
        for stmt in INSERT_DEFAULT_SETTINGS:
            conn.execute(stmt)

        # Record every schema version up to SCHEMA_VERSION
        for stmt in INSERT_SCHEMA_VERSION:
            conn.execute(stmt)

    applied = [
        (version, name)
        for version, name in SCHEMA_MIGRATIONS
        if version > current_version
    ]
    return applied


def needs_migration() -> bool:
    """Check if the database needs migration."""
    return get_current_version() < SCHEMA_VERSION


def initialize_database() -> None:
    """Initialize the database: run migrations and recover stale state."""
    if needs_migration():
        run_migrations()
    from app.db.repositories import recover_stale_streams

    recover_stale_streams()
