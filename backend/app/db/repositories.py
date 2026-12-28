"""Data access layer (repositories) for SQLite entities.

All repository methods use parameterized queries and operate within
transactions where appropriate. Foreign key constraints are enforced
by SQLite.
"""

import hashlib
import json
import os
import shutil
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings
from app.db.session import get_connection, transaction


def _utc_now() -> str:
    """Return current UTC timestamp in ISO 8601 format."""
    return datetime.now(timezone.utc).isoformat()


def _row_to_dict(row: Optional[sqlite3.Row]) -> Optional[dict]:
    """Convert a sqlite3.Row to a dict."""
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _parse_json_field(result: dict, field: str, default: Any) -> dict:
    """Decode a JSON-encoded TEXT column in place, tolerating NULL/bad data."""
    raw = result.get(field)
    if isinstance(raw, str):
        try:
            result[field] = json.loads(raw)
            return result
        except (TypeError, ValueError):
            pass
    if raw is None or not isinstance(raw, (dict, list)):
        result[field] = default
    return result


def _fts_query(query: str) -> str:
    """Build a safe FTS5 MATCH expression from arbitrary user input.

    Each whitespace-separated term is wrapped as an FTS5 phrase so operators
    such as ``-``, ``:``, ``*`` or ``OR`` in user text are matched literally
    instead of raising ``sqlite3.OperationalError``.
    """
    terms = [t for t in query.strip().split() if t.replace('"', "")]
    if not terms:
        return ""
    return " ".join('"' + t.replace('"', '""') + '"' for t in terms)


# ---------------------------------------------------------------------------
# Application Settings
# ---------------------------------------------------------------------------

def get_setting(key: str, default: Optional[str] = None) -> Optional[str]:
    """Get a single application setting value."""
    conn = get_connection()
    row = conn.execute(
        "SELECT setting_value FROM application_settings WHERE setting_key = ?",
        (key,),
    ).fetchone()
    return row["setting_value"] if row else default


def set_setting(key: str, value: str) -> None:
    """Set or update an application setting."""
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO application_settings (setting_key, setting_value, updated_at)
            VALUES (?, ?, datetime('now'))
            ON CONFLICT(setting_key) DO UPDATE SET
                setting_value = excluded.setting_value,
                updated_at = excluded.updated_at
            """,
            (key, value),
        )


def get_all_settings() -> dict:
    """Return all application settings as a dict."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT setting_key, setting_value FROM application_settings"
    ).fetchall()
    return {row["setting_key"]: row["setting_value"] for row in rows}


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------

def create_project(
    name: str,
    description: str = "",
    instructions: str = "",
    default_model: str = "qwen3.5:4b",
    generation_settings: Optional[dict] = None,
) -> dict:
    """Create a new project."""
    if generation_settings is None:
        generation_settings = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO projects (name, description, instructions, default_model, generation_settings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (name, description, instructions, default_model, json.dumps(generation_settings)),
        )
        project_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM projects WHERE id = ?", (project_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "generation_settings", {})
        return result


def get_project(project_id: int) -> Optional[dict]:
    """Get a project by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row:
        result = _row_to_dict(row)
        result["generation_settings"] = json.loads(result.get("generation_settings", "{}"))
        return result
    return None


def list_projects() -> List[dict]:
    """List all projects ordered by updated_at DESC."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT p.*,
               (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id) AS conversation_count
        FROM projects p
        ORDER BY p.updated_at DESC
        """
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        result["generation_settings"] = json.loads(result.get("generation_settings", "{}"))
        results.append(result)
    return results


def update_project(
    project_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    instructions: Optional[str] = None,
    default_model: Optional[str] = None,
    generation_settings: Optional[dict] = None,
) -> Optional[dict]:
    """Update a project. Only provided fields are updated."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if instructions is not None:
        updates.append("instructions = ?")
        params.append(instructions)
    if default_model is not None:
        updates.append("default_model = ?")
        params.append(default_model)
    if generation_settings is not None:
        updates.append("generation_settings = ?")
        params.append(json.dumps(generation_settings))
    if not updates:
        return get_project(project_id)
    updates.append("updated_at = datetime('now')")
    params.append(project_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE projects SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_project(project_id)


def delete_project(project_id: int) -> bool:
    """Delete a project. Conversations are set to project_id=NULL (orphaned).

    This follows the safe deletion policy: conversations, files, and memories
    are NOT silently deleted. Conversations are orphaned (project_id set to NULL),
    files and memories belonging to the project are deleted since they are
    meaningless without the project.
    """
    # Verify project exists
    conn = get_connection()
    row = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
    if not row:
        return False

    with transaction() as conn:
        # Delete project files (filesystem + DB)
        files = conn.execute(
            "SELECT stored_filename FROM project_files WHERE project_id = ?",
            (project_id,),
        ).fetchall()
        workspace_dir = Path("workspace")
        for f in rows_to_list(files):
            try:
                (workspace_dir / f["stored_filename"]).unlink(missing_ok=True)
            except Exception:
                pass
        conn.execute("DELETE FROM project_files WHERE project_id = ?", (project_id,))

        # Delete project memories
        conn.execute("DELETE FROM memory_entries WHERE project_id = ?", (project_id,))

        # Orphan conversations (set project_id to NULL)
        conn.execute(
            "UPDATE conversations SET project_id = NULL WHERE project_id = ?",
            (project_id,),
        )

        # Delete the project
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))

    return True


def rows_to_list(rows) -> List[dict]:
    """Convert sqlite3.Row objects to list of dicts."""
    return [_row_to_dict(r) for r in rows]


# ---------------------------------------------------------------------------
# Conversations
# ---------------------------------------------------------------------------

def create_conversation(
    title: str,
    model: str = "qwen3.5:4b",
    project_id: Optional[int] = None,
) -> dict:
    """Create a new conversation."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO conversations (title, model, project_id, created_at, updated_at, message_count)
            VALUES (?, ?, ?, datetime('now'), datetime('now'), 0)
            """,
            (title, model, project_id),
        )
        conv_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM conversations WHERE id = ?", (conv_id,)
        ).fetchone()
        return _row_to_dict(row)


def get_conversation(conversation_id: int) -> Optional[dict]:
    """Get a conversation by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM conversations WHERE id = ?", (conversation_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def list_conversations(
    project_id: Optional[int] = None,
    include_archived: bool = False,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List conversations, newest first."""
    if project_id is not None:
        if include_archived:
            rows = conn_execute_with_params(
                """
                SELECT * FROM conversations
                WHERE project_id = ?
                ORDER BY updated_at DESC
                LIMIT ? OFFSET ?
                """,
                (project_id, limit, offset),
            )
        else:
            rows = conn_execute_with_params(
                """
                SELECT * FROM conversations
                WHERE project_id = ? AND archived_at IS NULL
                ORDER BY updated_at DESC
                LIMIT ? OFFSET ?
                """,
                (project_id, limit, offset),
            )
    else:
        if include_archived:
            rows = conn_execute_with_params(
                """
                SELECT * FROM conversations
                ORDER BY updated_at DESC
                LIMIT ? OFFSET ?
                """,
                (limit, offset),
            )
        else:
            rows = conn_execute_with_params(
                """
                SELECT * FROM conversations
                WHERE archived_at IS NULL
                ORDER BY updated_at DESC
                LIMIT ? OFFSET ?
                """,
                (limit, offset),
            )
    return [_row_to_dict(r) for r in rows]


def update_conversation(
    conversation_id: int,
    title: Optional[str] = None,
    model: Optional[str] = None,
    archived: Optional[bool] = None,
) -> Optional[dict]:
    """Update a conversation's title, model, or archive status."""
    updates = []
    params: List[Any] = []
    if title is not None:
        updates.append("title = ?")
        params.append(title)
    if model is not None:
        updates.append("model = ?")
        params.append(model)
    if archived is not None:
        if archived:
            updates.append("archived_at = datetime('now')")
        else:
            updates.append("archived_at = NULL")
    if not updates:
        return get_conversation(conversation_id)
    updates.append("updated_at = datetime('now')")
    params.append(conversation_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE conversations SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_conversation(conversation_id)


def delete_conversation(conversation_id: int) -> bool:
    """Delete a conversation and all its messages."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM conversations WHERE id = ?", (conversation_id,)
    ).fetchone()
    if not row:
        return False

    with transaction() as conn:
        conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
        conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
    return True


def increment_message_count(conversation_id: int) -> None:
    """Increment the message count for a conversation."""
    with transaction() as conn:
        conn.execute(
            """
            UPDATE conversations
            SET message_count = message_count + 1, updated_at = datetime('now')
            WHERE id = ?
            """,
            (conversation_id,),
        )


def refresh_message_count(conversation_id: int) -> None:
    """Recompute message_count from the messages table and bump updated_at.

    The count is derived from persisted rows (user + assistant messages,
    including stopped/errored assistant placeholders) so it stays accurate
    after stream errors, stops, and retries.
    """
    with transaction() as conn:
        conn.execute(
            """
            UPDATE conversations
            SET message_count = (
                    SELECT COUNT(*) FROM messages WHERE conversation_id = ?
                ),
                updated_at = datetime('now')
            WHERE id = ?
            """,
            (conversation_id, conversation_id),
        )


# ---------------------------------------------------------------------------
# Messages
# ---------------------------------------------------------------------------

def create_message(
    conversation_id: int,
    role: str,
    content: str,
    model: Optional[str] = None,
    request_id: Optional[str] = None,
    status: str = "completed",
    generation_metadata: Optional[dict] = None,
) -> dict:
    """Create a new message in a conversation."""
    if generation_metadata is None:
        generation_metadata = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO messages
            (conversation_id, role, content, model, request_id, status, generation_metadata, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (
                conversation_id,
                role,
                content,
                model,
                request_id,
                status,
                json.dumps(generation_metadata),
            ),
        )
        msg_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM messages WHERE id = ?", (msg_id,)
        ).fetchone()
        result = _row_to_dict(row)
        result["generation_metadata"] = json.loads(result.get("generation_metadata", "{}"))
        return result


def get_message(message_id: int) -> Optional[dict]:
    """Get a message by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM messages WHERE id = ?", (message_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        result["generation_metadata"] = json.loads(result.get("generation_metadata", "{}"))
        return result
    return None


def list_messages(
    conversation_id: int,
    limit: int = 100,
    offset: int = 0,
) -> List[dict]:
    """List messages for a conversation, oldest first."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM messages
        WHERE conversation_id = ?
        ORDER BY created_at ASC, id ASC
        LIMIT ? OFFSET ?
        """,
        (conversation_id, limit, offset),
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        result["generation_metadata"] = json.loads(result.get("generation_metadata", "{}"))
        results.append(result)
    return results


def update_message(
    message_id: int,
    content: Optional[str] = None,
    status: Optional[str] = None,
    generation_metadata: Optional[dict] = None,
) -> Optional[dict]:
    """Update a message (used during streaming to append content)."""
    updates = []
    params: List[Any] = []
    if content is not None:
        updates.append("content = ?")
        params.append(content)
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if generation_metadata is not None:
        updates.append("generation_metadata = ?")
        params.append(json.dumps(generation_metadata))
    if not updates:
        return get_message(message_id)
    updates.append("updated_at = datetime('now')")
    params.append(message_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE messages SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_message(message_id)


def get_message_by_request_id(request_id: str) -> Optional[dict]:
    """Get a message by its request ID (for idempotency/checking)."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM messages WHERE request_id = ?", (request_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def mark_message_stopped(message_id: int) -> None:
    """Mark an assistant message as stopped."""
    with transaction() as conn:
        conn.execute(
            "UPDATE messages SET status = 'stopped', updated_at = datetime('now') WHERE id = ?",
            (message_id,),
        )


def mark_message_error(message_id: int) -> None:
    """Mark an assistant message as errored."""
    with transaction() as conn:
        conn.execute(
            "UPDATE messages SET status = 'error', updated_at = datetime('now') WHERE id = ?",
            (message_id,),
        )


def recover_stale_streams() -> dict:
    """Repair assistant messages left in 'streaming' by a previous process.

    Called on backend startup, when no generation can still be active. Empty
    placeholders (no tokens were ever shown) are removed; partial replies are
    marked 'stopped' so they are never presented as finished answers. The
    message_count of every affected conversation is recomputed.
    """
    with transaction() as conn:
        rows = conn.execute(
            "SELECT id, conversation_id, content FROM messages WHERE status = 'streaming'"
        ).fetchall()
        removed = 0
        stopped = 0
        conversation_ids = set()
        for row in rows:
            conversation_ids.add(row["conversation_id"])
            if (row["content"] or "").strip():
                conn.execute(
                    "UPDATE messages SET status = 'stopped', updated_at = datetime('now') WHERE id = ?",
                    (row["id"],),
                )
                stopped += 1
            else:
                conn.execute("DELETE FROM messages WHERE id = ?", (row["id"],))
                removed += 1
        for conversation_id in conversation_ids:
            conn.execute(
                """
                UPDATE conversations
                SET message_count = (
                        SELECT COUNT(*) FROM messages WHERE conversation_id = ?
                    )
                WHERE id = ?
                """,
                (conversation_id, conversation_id),
            )
    return {"stopped": stopped, "removed": removed}


# ---------------------------------------------------------------------------
# Project Files
# ---------------------------------------------------------------------------

def save_project_file(
    project_id: int,
    original_filename: str,
    stored_filename: str,
    mime_type: str,
    file_size: int,
    checksum: str,
) -> dict:
    """Save project file metadata to the database."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO project_files
            (project_id, original_filename, stored_filename, mime_type, file_size, checksum, created_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
            """,
            (project_id, original_filename, stored_filename, mime_type, file_size, checksum),
        )
        file_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM project_files WHERE id = ?", (file_id,)
        ).fetchone()
        return _row_to_dict(row)


def list_project_files(project_id: int) -> List[dict]:
    """List all files for a project."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM project_files
        WHERE project_id = ?
        ORDER BY created_at DESC
        """,
        (project_id,),
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def get_project_file(file_id: int) -> Optional[dict]:
    """Get a project file by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM project_files WHERE id = ?", (file_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def delete_project_file(file_id: int) -> bool:
    """Delete a project file (DB record + filesystem)."""
    row = get_project_file(file_id)
    if not row:
        return False

    workspace_dir = Path("workspace")
    try:
        (workspace_dir / row["stored_filename"]).unlink(missing_ok=True)
    except Exception:
        pass

    with transaction() as conn:
        conn.execute("DELETE FROM project_files WHERE id = ?", (file_id,))
    return True


# ---------------------------------------------------------------------------
# Memory Entries
# ---------------------------------------------------------------------------

def create_memory_entry(
    content: str,
    category: str = "fact",
    source: str = "manual",
    importance: int = 5,
    project_id: Optional[int] = None,
) -> dict:
    """Create a new memory entry."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO memory_entries
            (project_id, category, content, source, importance, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (project_id, category, content, source, importance),
        )
        entry_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM memory_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        return _row_to_dict(row)


def get_memory_entry(entry_id: int) -> Optional[dict]:
    """Get a memory entry by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM memory_entries WHERE id = ?", (entry_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def list_memory_entries(
    project_id: Optional[int] = None,
    category: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List memory entries with optional filtering.

    Without a project filter only global (project_id IS NULL) entries are
    returned. With a project filter, global entries plus entries scoped to
    that project are returned.
    """
    conditions: List[str] = []
    params: List[Any] = []
    if project_id is not None:
        conditions.append("(project_id IS NULL OR project_id = ?)")
        params.append(project_id)
    else:
        conditions.append("project_id IS NULL")
    if category is not None:
        conditions.append("category = ?")
        params.append(category)

    where_clause = " AND ".join(conditions)
    params.extend([limit, offset])

    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM memory_entries
        WHERE {where_clause}
        ORDER BY importance DESC, created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def update_memory_entry(
    entry_id: int,
    content: Optional[str] = None,
    category: Optional[str] = None,
    source: Optional[str] = None,
    importance: Optional[int] = None,
) -> Optional[dict]:
    """Update a memory entry."""
    updates = []
    params: List[Any] = []
    if content is not None:
        updates.append("content = ?")
        params.append(content)
    if category is not None:
        updates.append("category = ?")
        params.append(category)
    if source is not None:
        updates.append("source = ?")
        params.append(source)
    if importance is not None:
        updates.append("importance = ?")
        params.append(importance)
    if not updates:
        return get_memory_entry(entry_id)
    updates.append("updated_at = datetime('now')")
    params.append(entry_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE memory_entries SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_memory_entry(entry_id)


def delete_memory_entry(entry_id: int) -> bool:
    """Delete a memory entry."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM memory_entries WHERE id = ?", (entry_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM memory_entries WHERE id = ?", (entry_id,))
    return True


def clear_memory_entries(project_id: Optional[int] = None) -> int:
    """Clear memory entries. Returns count deleted."""
    with transaction() as conn:
        if project_id is not None:
            result = conn.execute(
                "DELETE FROM memory_entries WHERE project_id = ? OR project_id IS NULL",
                (project_id,),
            )
        else:
            result = conn.execute("DELETE FROM memory_entries")
        return result.rowcount


# ---------------------------------------------------------------------------
# Search (FTS5)
# ---------------------------------------------------------------------------

def search_conversations(query: str, limit: int = 20) -> List[dict]:
    """Search conversation titles using FTS5."""
    match = _fts_query(query)
    if not match:
        return []
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT c.* FROM conversations c
        INNER JOIN conversations_fts fts ON c.id = fts.rowid
        WHERE conversations_fts MATCH ?
        ORDER BY c.updated_at DESC
        LIMIT ?
        """,
        (match, limit),
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def search_messages(query: str, limit: int = 20) -> List[dict]:
    """Search message content using FTS5."""
    match = _fts_query(query)
    if not match:
        return []
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT m.* FROM messages m
        INNER JOIN messages_fts fts ON m.id = fts.rowid
        WHERE messages_fts MATCH ?
        ORDER BY m.created_at DESC
        LIMIT ?
        """,
        (match, limit),
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "generation_metadata", {})
        results.append(result)
    return results


def search_projects(query: str, limit: int = 20) -> List[dict]:
    """Search project names and descriptions using FTS5."""
    match = _fts_query(query)
    if not match:
        return []
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT p.* FROM projects p
        INNER JOIN projects_fts fts ON p.id = fts.rowid
        WHERE projects_fts MATCH ?
        ORDER BY p.updated_at DESC
        LIMIT ?
        """,
        (match, limit),
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "generation_settings", {})
        results.append(result)
    return results


def search_memory(query: str, limit: int = 20) -> List[dict]:
    """Search memory content using FTS5."""
    match = _fts_query(query)
    if not match:
        return []
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT m.* FROM memory_entries m
        INNER JOIN memory_fts fts ON m.id = fts.rowid
        WHERE memory_fts MATCH ?
        ORDER BY m.importance DESC, m.created_at DESC
        LIMIT ?
        """,
        (match, limit),
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


# ---------------------------------------------------------------------------
# Backup / Recovery
# ---------------------------------------------------------------------------

def create_backup(backup_dir: str = "workspace/backups") -> dict:
    """Create a transaction-safe backup of the SQLite database using the
    SQLite backup API.

    Returns a dict with backup metadata.
    """
    import time

    db_path = settings.DATABASE_PATH
    if not os.path.exists(db_path):
        raise FileNotFoundError(f"Database file not found: {db_path}")

    backup_dir_path = Path(backup_dir)
    backup_dir_path.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_filename = f"elevyn_backup_{timestamp}.db"
    backup_path = backup_dir_path / backup_filename

    # Use SQLite's online backup API for transaction-safe copy
    source = sqlite3.connect(db_path)
    dest = sqlite3.connect(str(backup_path))
    try:
        source.backup(dest)
    finally:
        dest.close()
        source.close()

    # Verify backup by opening and running a simple query
    verify = sqlite3.connect(str(backup_path))
    try:
        verify.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()
    finally:
        verify.close()

    size = backup_path.stat().st_size
    checksum = _file_checksum(str(backup_path))

    return {
        "filename": backup_filename,
        "path": str(backup_path),
        "size_bytes": size,
        "checksum": checksum,
        "created_at": _utc_now(),
    }


def list_backups(backup_dir: str = "workspace/backups") -> List[dict]:
    """List available backup files."""
    backup_dir_path = Path(backup_dir)
    if not backup_dir_path.exists():
        return []
    backups = []
    for f in sorted(backup_dir_path.glob("elevyn_backup_*.db"), key=lambda p: p.stat().st_mtime, reverse=True):
        backups.append({
            "filename": f.name,
            "path": str(f),
            "size_bytes": f.stat().st_size,
            "checksum": _file_checksum(str(f)),
            "created_at": datetime.fromtimestamp(f.stat().st_mtime, tz=timezone.utc).isoformat(),
        })
    return backups


def restore_backup(backup_path: str) -> dict:
    """Restore the database from a backup file.

    Validates the backup before replacing the active database.
    """
    backup_file = Path(backup_path)
    if not backup_file.exists():
        raise FileNotFoundError(f"Backup file not found: {backup_path}")

    # Validate backup file
    test_conn = sqlite3.connect(str(backup_file))
    try:
        test_conn.execute("PRAGMA integrity_check").fetchone()
        test_conn.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()
    except sqlite3.DatabaseError as exc:
        raise ValueError(f"Invalid backup file: {exc}") from exc
    finally:
        test_conn.close()

    db_path = settings.DATABASE_PATH

    # Close current connection
    close_connection()

    # Replace the database file
    shutil.copy2(str(backup_file), db_path)

    # Re-initialize connection
    get_connection()

    return {
        "restored_from": backup_file.name,
        "restored_at": _utc_now(),
    }


def _file_checksum(file_path: str) -> str:
    """Compute SHA-256 checksum of a file."""
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(8192), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Utility
# ---------------------------------------------------------------------------

def conn_execute_with_params(sql: str, params: tuple = ()) -> List[sqlite3.Row]:
    """Execute a query and return rows."""
    conn = get_connection()
    return conn.execute(sql, params).fetchall()


# ---------------------------------------------------------------------------
# Tool management
# ---------------------------------------------------------------------------

def create_tool(
    name: str,
    description: str = "",
    tool_type: str = "file",
    command_template: str = "",
    allowed_paths: Optional[List[str]] = None,
    allowed_args: Optional[List[str]] = None,
    is_enabled: bool = False,
    requires_approval: bool = True,
    timeout_seconds: int = 30,
    max_output_size: int = 1048576,
) -> dict:
    """Create a new tool definition."""
    if allowed_paths is None:
        allowed_paths = []
    if allowed_args is None:
        allowed_args = []
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO tools
            (name, description, tool_type, command_template, allowed_paths, allowed_args,
             is_enabled, requires_approval, timeout_seconds, max_output_size, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (
                name,
                description,
                tool_type,
                command_template,
                json.dumps(allowed_paths),
                json.dumps(allowed_args),
                1 if is_enabled else 0,
                1 if requires_approval else 0,
                timeout_seconds,
                max_output_size,
            ),
        )
        tool_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM tools WHERE id = ?", (tool_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "allowed_paths", [])
        _parse_json_field(result, "allowed_args", [])
        return result


def get_tool(tool_id: int) -> Optional[dict]:
    """Get a tool by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM tools WHERE id = ?", (tool_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        result["allowed_paths"] = json.loads(result.get("allowed_paths", "[]"))
        result["allowed_args"] = json.loads(result.get("allowed_args", "[]"))
        return result
    return None


def list_tools() -> List[dict]:
    """List all tools ordered by name."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM tools ORDER BY name"
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        result["allowed_paths"] = json.loads(result.get("allowed_paths", "[]"))
        result["allowed_args"] = json.loads(result.get("allowed_args", "[]"))
        results.append(result)
    return results


def update_tool(
    tool_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    tool_type: Optional[str] = None,
    command_template: Optional[str] = None,
    allowed_paths: Optional[List[str]] = None,
    allowed_args: Optional[List[str]] = None,
    is_enabled: Optional[bool] = None,
    requires_approval: Optional[bool] = None,
    timeout_seconds: Optional[int] = None,
    max_output_size: Optional[int] = None,
) -> Optional[dict]:
    """Update a tool definition."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if tool_type is not None:
        updates.append("tool_type = ?")
        params.append(tool_type)
    if command_template is not None:
        updates.append("command_template = ?")
        params.append(command_template)
    if allowed_paths is not None:
        updates.append("allowed_paths = ?")
        params.append(json.dumps(allowed_paths))
    if allowed_args is not None:
        updates.append("allowed_args = ?")
        params.append(json.dumps(allowed_args))
    if is_enabled is not None:
        updates.append("is_enabled = ?")
        params.append(1 if is_enabled else 0)
    if requires_approval is not None:
        updates.append("requires_approval = ?")
        params.append(1 if requires_approval else 0)
    if timeout_seconds is not None:
        updates.append("timeout_seconds = ?")
        params.append(timeout_seconds)
    if max_output_size is not None:
        updates.append("max_output_size = ?")
        params.append(max_output_size)
    if not updates:
        return get_tool(tool_id)
    updates.append("updated_at = datetime('now')")
    params.append(tool_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE tools SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_tool(tool_id)


def delete_tool(tool_id: int) -> bool:
    """Delete a tool definition."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM tools WHERE id = ?", (tool_id,)
    ).fetchone()
    if not row:
        return False

    with transaction() as conn:
        conn.execute(
            "DELETE FROM tool_executions WHERE tool_id = ?", (tool_id,)
        )
        conn.execute("DELETE FROM tools WHERE id = ?", (tool_id,))
    return True


def log_tool_execution(
    tool_id: int,
    command_executed: str,
    agent_id: Optional[int] = None,
    status: str = "pending",
    exit_code: Optional[int] = None,
    output: Optional[str] = None,
    error_output: Optional[str] = None,
    execution_time_ms: Optional[int] = None,
) -> dict:
    """Log a tool execution."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO tool_executions
            (tool_id, agent_id, command_executed, status, exit_code, output,
             error_output, execution_time_ms, started_at, completed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'),
                    CASE WHEN ? != 'pending' THEN datetime('now') ELSE NULL END)
            """,
            (
                tool_id,
                agent_id,
                command_executed,
                status,
                exit_code,
                output,
                error_output,
                execution_time_ms,
                status,
            ),
        )
        exec_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM tool_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        return _row_to_dict(row)


def complete_tool_execution(
    exec_id: int,
    status: str = "completed",
    exit_code: Optional[int] = None,
    output: Optional[str] = None,
    error_output: Optional[str] = None,
    execution_time_ms: Optional[int] = None,
) -> Optional[dict]:
    """Complete a tool execution with results."""
    with transaction() as conn:
        conn.execute(
            """
            UPDATE tool_executions
            SET status = ?, exit_code = ?, output = ?,
                error_output = ?, execution_time_ms = ?,
                completed_at = datetime('now')
            WHERE id = ?
            """,
            (status, exit_code, output, error_output,
             execution_time_ms, exec_id),
        )
        row = conn.execute(
            "SELECT * FROM tool_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        return _row_to_dict(row) if row else None


def list_tool_executions(
    tool_id: Optional[int] = None,
    agent_id: Optional[int] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List tool execution logs."""
    conditions = []
    params: List[Any] = []
    if tool_id is not None:
        conditions.append("tool_id = ?")
        params.append(tool_id)
    if agent_id is not None:
        conditions.append("agent_id = ?")
        params.append(agent_id)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM tool_executions
        WHERE {where_clause}
        ORDER BY started_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


# ---------------------------------------------------------------------------
# Agents
# ---------------------------------------------------------------------------

def create_agent(
    name: str,
    description: str = "",
    instructions: str = "",
    model: str = "qwen3.5:4b",
    system_prompt: str = "",
    allowed_tools: Optional[List[str]] = None,
    permission_profile: str = "restricted",
) -> dict:
    """Create a new agent."""
    if allowed_tools is None:
        allowed_tools = []
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO agents
            (name, description, instructions, model, system_prompt, allowed_tools, permission_profile, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (
                name,
                description,
                instructions,
                model,
                system_prompt,
                json.dumps(allowed_tools),
                permission_profile,
            ),
        )
        agent_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM agents WHERE id = ?", (agent_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "allowed_tools", [])
        return result


def get_agent(agent_id: int) -> Optional[dict]:
    """Get an agent by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM agents WHERE id = ?", (agent_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        result["allowed_tools"] = json.loads(result.get("allowed_tools", "[]"))
        return result
    return None


def list_agents() -> List[dict]:
    """List all agents ordered by updated_at DESC."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM agents ORDER BY updated_at DESC"
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        result["allowed_tools"] = json.loads(result.get("allowed_tools", "[]"))
        results.append(result)
    return results


def update_agent(
    agent_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    instructions: Optional[str] = None,
    model: Optional[str] = None,
    system_prompt: Optional[str] = None,
    allowed_tools: Optional[List[str]] = None,
    is_enabled: Optional[bool] = None,
    is_active: Optional[bool] = None,
    permission_profile: Optional[str] = None,
) -> Optional[dict]:
    """Update an agent."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if instructions is not None:
        updates.append("instructions = ?")
        params.append(instructions)
    if model is not None:
        updates.append("model = ?")
        params.append(model)
    if system_prompt is not None:
        updates.append("system_prompt = ?")
        params.append(system_prompt)
    if allowed_tools is not None:
        updates.append("allowed_tools = ?")
        params.append(json.dumps(allowed_tools))
    if is_enabled is not None:
        updates.append("is_enabled = ?")
        params.append(1 if is_enabled else 0)
    if is_active is not None:
        updates.append("is_active = ?")
        params.append(1 if is_active else 0)
    if permission_profile is not None:
        updates.append("permission_profile = ?")
        params.append(permission_profile)
    if not updates:
        return get_agent(agent_id)
    updates.append("updated_at = datetime('now')")
    params.append(agent_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE agents SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_agent(agent_id)


def delete_agent(agent_id: int) -> bool:
    """Delete an agent."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM agents WHERE id = ?", (agent_id,)
    ).fetchone()
    if not row:
        return False

    with transaction() as conn:
        conn.execute(
            "DELETE FROM agent_activity WHERE agent_id = ?", (agent_id,)
        )
        conn.execute("DELETE FROM agents WHERE id = ?", (agent_id,))
    return True


def log_agent_activity(
    agent_id: int,
    action: str,
    input_data: Optional[Dict[str, Any]] = None,
    output_data: Optional[Dict[str, Any]] = None,
    status: str = "pending",
) -> dict:
    """Log an agent activity."""
    if input_data is None:
        input_data = {}
    if output_data is None:
        output_data = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO agent_activity
            (agent_id, action, input_data, output_data, status, created_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'))
            """,
            (agent_id, action, json.dumps(input_data), json.dumps(output_data), status),
        )
        activity_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM agent_activity WHERE id = ?", (activity_id,)
        ).fetchone()
        result = _row_to_dict(row)
        result["input_data"] = json.loads(result.get("input_data", "{}"))
        result["output_data"] = json.loads(result.get("output_data", "{}"))
        return result


def complete_agent_activity(
    activity_id: int,
    output_data: Optional[Dict[str, Any]] = None,
    status: str = "completed",
) -> Optional[dict]:
    """Complete an agent activity with results."""
    if output_data is None:
        output_data = {}
    with transaction() as conn:
        conn.execute(
            """
            UPDATE agent_activity
            SET output_data = ?, status = ?, completed_at = datetime('now')
            WHERE id = ?
            """,
            (json.dumps(output_data), status, activity_id),
        )
        row = conn.execute(
            "SELECT * FROM agent_activity WHERE id = ?", (activity_id,)
        ).fetchone()
        if row:
            result = _row_to_dict(row)
            result["input_data"] = json.loads(result.get("input_data", "{}"))
            result["output_data"] = json.loads(result.get("output_data", "{}"))
            return result
        return None


def list_agent_activity(
    agent_id: Optional[int] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List agent activity logs."""
    conditions = []
    params: List[Any] = []
    if agent_id is not None:
        conditions.append("agent_id = ?")
        params.append(agent_id)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM agent_activity
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        result["input_data"] = json.loads(result.get("input_data", "{}"))
        result["output_data"] = json.loads(result.get("output_data", "{}"))
        results.append(result)
    return results


# ---------------------------------------------------------------------------
# Skills
# ---------------------------------------------------------------------------

def create_skill(
    name: str,
    description: str = "",
    instructions: str = "",
    is_enabled: bool = True,
) -> dict:
    """Create a new skill."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO skills
            (name, description, instructions, is_enabled, created_at, updated_at)
            VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (name, description, instructions, 1 if is_enabled else 0),
        )
        skill_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM skills WHERE id = ?", (skill_id,)
        ).fetchone()
        return _row_to_dict(row)


def get_skill(skill_id: int) -> Optional[dict]:
    """Get a skill by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM skills WHERE id = ?", (skill_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def list_skills() -> List[dict]:
    """List all skills ordered by created_at DESC."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM skills ORDER BY created_at DESC"
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def update_skill(
    skill_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    instructions: Optional[str] = None,
    is_enabled: Optional[bool] = None,
) -> Optional[dict]:
    """Update a skill."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if instructions is not None:
        updates.append("instructions = ?")
        params.append(instructions)
    if is_enabled is not None:
        updates.append("is_enabled = ?")
        params.append(1 if is_enabled else 0)
    if not updates:
        return get_skill(skill_id)
    updates.append("updated_at = datetime('now')")
    params.append(skill_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE skills SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_skill(skill_id)


def delete_skill(skill_id: int) -> bool:
    """Delete a skill."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM skills WHERE id = ?", (skill_id,)
    ).fetchone()
    if not row:
        return False

    with transaction() as conn:
        conn.execute("DELETE FROM skills WHERE id = ?", (skill_id,))
    return True


# ---------------------------------------------------------------------------
# Knowledge Base
# ---------------------------------------------------------------------------

def _knowledge_row(row: Optional[sqlite3.Row]) -> Optional[dict]:
    """Convert a knowledge_documents row, decoding the tags JSON column."""
    if row is None:
        return None
    result = _row_to_dict(row)
    _parse_json_field(result, "tags", [])
    return result


def create_knowledge_document(
    title: str,
    content: str,
    category: str = "general",
    tags: Optional[List[str]] = None,
    source: str = "manual",
) -> dict:
    """Create a new knowledge base document."""
    if tags is None:
        tags = []
    clean_tags = [str(t).strip() for t in tags if str(t).strip()]
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO knowledge_documents
            (title, content, category, tags, source, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (title, content, category, json.dumps(clean_tags), source),
        )
        doc_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM knowledge_documents WHERE id = ?", (doc_id,)
        ).fetchone()
        return _knowledge_row(row)


def get_knowledge_document(doc_id: int) -> Optional[dict]:
    """Get a knowledge document by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM knowledge_documents WHERE id = ?", (doc_id,)
    ).fetchone()
    return _knowledge_row(row)


def list_knowledge_documents(
    category: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> List[dict]:
    """List knowledge documents, most recently updated first."""
    conditions = []
    params: List[Any] = []
    if category is not None:
        conditions.append("category = ?")
        params.append(category)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM knowledge_documents
        WHERE {where_clause}
        ORDER BY updated_at DESC, id DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    return [_knowledge_row(r) for r in rows]


def search_knowledge_documents(
    query: str,
    category: Optional[str] = None,
    limit: int = 50,
) -> List[dict]:
    """Full-text search knowledge documents (title + content)."""
    match = _fts_query(query)
    if not match:
        return []
    params: List[Any] = [match]
    category_clause = ""
    if category is not None:
        category_clause = "AND k.category = ?"
        params.append(category)
    params.append(limit)
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT k.* FROM knowledge_documents k
        INNER JOIN knowledge_fts fts ON k.id = fts.rowid
        WHERE knowledge_fts MATCH ?
        {category_clause}
        ORDER BY k.updated_at DESC, k.id DESC
        LIMIT ?
        """,
        params,
    ).fetchall()
    return [_knowledge_row(r) for r in rows]


def update_knowledge_document(
    doc_id: int,
    title: Optional[str] = None,
    content: Optional[str] = None,
    category: Optional[str] = None,
    tags: Optional[List[str]] = None,
    source: Optional[str] = None,
) -> Optional[dict]:
    """Update a knowledge document. Only provided fields are changed."""
    updates = []
    params: List[Any] = []
    if title is not None:
        updates.append("title = ?")
        params.append(title)
    if content is not None:
        updates.append("content = ?")
        params.append(content)
    if category is not None:
        updates.append("category = ?")
        params.append(category)
    if tags is not None:
        clean_tags = [str(t).strip() for t in tags if str(t).strip()]
        updates.append("tags = ?")
        params.append(json.dumps(clean_tags))
    if source is not None:
        updates.append("source = ?")
        params.append(source)
    if not updates:
        return get_knowledge_document(doc_id)
    updates.append("updated_at = datetime('now')")
    params.append(doc_id)
    with transaction() as conn:
        conn.execute(
            f"UPDATE knowledge_documents SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_knowledge_document(doc_id)


def delete_knowledge_document(doc_id: int) -> bool:
    """Delete a knowledge document."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM knowledge_documents WHERE id = ?", (doc_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM knowledge_documents WHERE id = ?", (doc_id,))
    return True


def close_connection() -> None:
    """Close thread-local connection."""
    from app.db.session import close_connection as _cc
    _cc()
