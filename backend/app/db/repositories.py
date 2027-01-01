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


# ============================================================================
# Cybersecurity Ecosystem - Security Scopes
# ============================================================================

def create_security_scope(
    name: str,
    description: str = "",
    default_policy: str = "local_lab_only",
    allow_passive_recon: bool = True,
    allow_active_testing: bool = False,
    allow_destructive_testing: bool = False,
    allow_external_targets: bool = False,
    max_assessment_duration_seconds: int = 3600,
    rate_limit_requests_per_minute: int = 60,
) -> dict:
    """Create a new security scope policy."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_security_scopes
            (name, description, default_policy, allow_passive_recon,
             allow_active_testing, allow_destructive_testing,
             allow_external_targets, max_assessment_duration_seconds,
             rate_limit_requests_per_minute, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (
                name, description, default_policy,
                1 if allow_passive_recon else 0,
                1 if allow_active_testing else 0,
                1 if allow_destructive_testing else 0,
                1 if allow_external_targets else 0,
                max_assessment_duration_seconds,
                rate_limit_requests_per_minute,
            ),
        )
        scope_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_security_scopes WHERE id = ?", (scope_id,)
        ).fetchone()
        return _row_to_dict(row)


def get_security_scope(scope_id: int) -> Optional[dict]:
    """Get a security scope by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_security_scopes WHERE id = ?", (scope_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def list_security_scopes() -> List[dict]:
    """List all security scopes ordered by created_at DESC."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM cyber_security_scopes ORDER BY created_at DESC"
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def update_security_scope(
    scope_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    default_policy: Optional[str] = None,
    allow_passive_recon: Optional[bool] = None,
    allow_active_testing: Optional[bool] = None,
    allow_destructive_testing: Optional[bool] = None,
    allow_external_targets: Optional[bool] = None,
    max_assessment_duration_seconds: Optional[int] = None,
    rate_limit_requests_per_minute: Optional[int] = None,
) -> Optional[dict]:
    """Update a security scope."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if default_policy is not None:
        updates.append("default_policy = ?")
        params.append(default_policy)
    if allow_passive_recon is not None:
        updates.append("allow_passive_recon = ?")
        params.append(1 if allow_passive_recon else 0)
    if allow_active_testing is not None:
        updates.append("allow_active_testing = ?")
        params.append(1 if allow_active_testing else 0)
    if allow_destructive_testing is not None:
        updates.append("allow_destructive_testing = ?")
        params.append(1 if allow_destructive_testing else 0)
    if allow_external_targets is not None:
        updates.append("allow_external_targets = ?")
        params.append(1 if allow_external_targets else 0)
    if max_assessment_duration_seconds is not None:
        updates.append("max_assessment_duration_seconds = ?")
        params.append(max_assessment_duration_seconds)
    if rate_limit_requests_per_minute is not None:
        updates.append("rate_limit_requests_per_minute = ?")
        params.append(rate_limit_requests_per_minute)
    if not updates:
        return get_security_scope(scope_id)
    updates.append("updated_at = datetime('now')")
    params.append(scope_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_security_scopes SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_security_scope(scope_id)


def delete_security_scope(scope_id: int) -> bool:
    """Delete a security scope."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM cyber_security_scopes WHERE id = ?", (scope_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM cyber_security_scopes WHERE id = ?", (scope_id,))
    return True


# ============================================================================
# Cybersecurity Assessments
# ============================================================================

def create_assessment(
    name: str,
    domain: str,
    target: str,
    description: str = "",
    authorized_scope: str = "local_lab",
    excluded_targets: Optional[List[str]] = None,
    permitted_operations: Optional[List[str]] = None,
    rate_limit_per_minute: int = 60,
    max_duration_seconds: int = 3600,
    network_permission: bool = False,
    created_by: str = "user",
) -> dict:
    """Create a new security assessment."""
    import uuid
    if excluded_targets is None:
        excluded_targets = []
    if permitted_operations is None:
        permitted_operations = []
    assessment_id = "asmt-" + uuid.uuid4().hex[:12]
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_assessments
            (id, name, description, domain, target, authorized_scope,
             excluded_targets, permitted_operations, rate_limit_per_minute,
             max_duration_seconds, network_permission, created_by,
             status, approval_state, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', 'pending',
                    datetime('now'), datetime('now'))
            """,
            (
                assessment_id, name, description, domain, target,
                authorized_scope, json.dumps(excluded_targets),
                json.dumps(permitted_operations), rate_limit_per_minute,
                max_duration_seconds, 1 if network_permission else 0,
                created_by,
            ),
        )
        row = conn.execute(
            "SELECT * FROM cyber_assessments WHERE id = ?", (assessment_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "excluded_targets", [])
        _parse_json_field(result, "permitted_operations", [])
        return result


def get_assessment(assessment_id: str) -> Optional[dict]:
    """Get an assessment by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_assessments WHERE id = ?", (assessment_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "excluded_targets", [])
        _parse_json_field(result, "permitted_operations", [])
        return result
    return None


def list_assessments(
    domain: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List assessments with optional filtering."""
    conditions = []
    params: List[Any] = []
    if domain is not None:
        conditions.append("domain = ?")
        params.append(domain)
    if status is not None:
        conditions.append("status = ?")
        params.append(status)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_assessments
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "excluded_targets", [])
        _parse_json_field(result, "permitted_operations", [])
        results.append(result)
    return results


def update_assessment(
    assessment_id: str,
    name: Optional[str] = None,
    description: Optional[str] = None,
    domain: Optional[str] = None,
    target: Optional[str] = None,
    authorized_scope: Optional[str] = None,
    excluded_targets: Optional[List[str]] = None,
    permitted_operations: Optional[List[str]] = None,
    rate_limit_per_minute: Optional[int] = None,
    max_duration_seconds: Optional[int] = None,
    network_permission: Optional[bool] = None,
    status: Optional[str] = None,
    approval_state: Optional[str] = None,
    started_at: Optional[str] = None,
    completed_at: Optional[str] = None,
) -> Optional[dict]:
    """Update an assessment."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if domain is not None:
        updates.append("domain = ?")
        params.append(domain)
    if target is not None:
        updates.append("target = ?")
        params.append(target)
    if authorized_scope is not None:
        updates.append("authorized_scope = ?")
        params.append(authorized_scope)
    if excluded_targets is not None:
        updates.append("excluded_targets = ?")
        params.append(json.dumps(excluded_targets))
    if permitted_operations is not None:
        updates.append("permitted_operations = ?")
        params.append(json.dumps(permitted_operations))
    if rate_limit_per_minute is not None:
        updates.append("rate_limit_per_minute = ?")
        params.append(rate_limit_per_minute)
    if max_duration_seconds is not None:
        updates.append("max_duration_seconds = ?")
        params.append(max_duration_seconds)
    if network_permission is not None:
        updates.append("network_permission = ?")
        params.append(1 if network_permission else 0)
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if approval_state is not None:
        updates.append("approval_state = ?")
        params.append(approval_state)
    if started_at is not None:
        updates.append("started_at = ?")
        params.append(started_at)
    if completed_at is not None:
        updates.append("completed_at = ?")
        params.append(completed_at)
    if not updates:
        return get_assessment(assessment_id)
    updates.append("updated_at = datetime('now')")
    params.append(assessment_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_assessments SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_assessment(assessment_id)


def delete_assessment(assessment_id: str) -> bool:
    """Delete an assessment."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM cyber_assessments WHERE id = ?", (assessment_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM cyber_assessment_scopes WHERE assessment_id = ?",
            (assessment_id,),
        )
        conn.execute(
            "DELETE FROM cyber_findings WHERE assessment_id = ?",
            (assessment_id,),
        )
        conn.execute(
            "DELETE FROM cyber_skill_executions WHERE assessment_id = ?",
            (assessment_id,),
        )
        conn.execute(
            "DELETE FROM cyber_tool_executions WHERE assessment_id = ?",
            (assessment_id,),
        )
        conn.execute(
            "DELETE FROM cyber_asset_inventory WHERE assessment_id = ?",
            (assessment_id,),
        )
        conn.execute(
            "DELETE FROM cyber_assessments WHERE id = ?", (assessment_id,)
        )
    return True


# ============================================================================
# Assessment Scopes
# ============================================================================

def create_assessment_scope(
    assessment_id: str,
    target_pattern: str,
    is_excluded: bool = False,
    permitted_operations: Optional[List[str]] = None,
    requires_approval: bool = True,
    network_access: bool = False,
) -> dict:
    """Create an assessment scope rule."""
    if permitted_operations is None:
        permitted_operations = []
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_assessment_scopes
            (assessment_id, target_pattern, is_excluded,
             permitted_operations, requires_approval, network_access,
             created_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
            """,
            (
                assessment_id, target_pattern, 1 if is_excluded else 0,
                json.dumps(permitted_operations),
                1 if requires_approval else 0,
                1 if network_access else 0,
            ),
        )
        scope_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_assessment_scopes WHERE id = ?", (scope_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "permitted_operations", [])
        return result


def list_assessment_scopes(assessment_id: str) -> List[dict]:
    """List scope rules for an assessment."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM cyber_assessment_scopes
        WHERE assessment_id = ?
        ORDER BY created_at DESC
        """,
        (assessment_id,),
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "permitted_operations", [])
        results.append(result)
    return results


# ============================================================================
# Cybersecurity Findings
# ============================================================================

def create_finding(
    title: str,
    description: str,
    domain: str,
    deduplication_key: str,
    assessment_id: Optional[str] = None,
    tool_id: Optional[int] = None,
    skill_id: Optional[int] = None,
    risk_level: str = "medium",
    cvss_score: Optional[float] = None,
    cvss_vector: Optional[str] = None,
    evidence: Optional[List[str]] = None,
    remediation: Optional[str] = "",
    source_tool: Optional[str] = "",
    source_skill: Optional[str] = "",
    status: str = "open",
) -> dict:
    """Create a new security finding."""
    import uuid
    if evidence is None:
        evidence = []
    finding_id = "finding-" + uuid.uuid4().hex[:12]
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_findings
            (id, assessment_id, tool_id, skill_id, domain, title, description,
             risk_level, cvss_score, cvss_vector, deduplication_key,
             evidence, remediation, source_tool, source_skill, status,
             created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    datetime('now'), datetime('now'))
            """,
            (
                finding_id, assessment_id, tool_id, skill_id, domain,
                title, description, risk_level, cvss_score, cvss_vector,
                deduplication_key, json.dumps(evidence), remediation,
                source_tool or "", source_skill or "", status,
            ),
        )
        row = conn.execute(
            "SELECT * FROM cyber_findings WHERE id = ?", (finding_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "evidence", [])
        return result


def get_finding(finding_id: str) -> Optional[dict]:
    """Get a finding by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "evidence", [])
        return result
    return None


def list_findings(
    assessment_id: Optional[str] = None,
    domain: Optional[str] = None,
    risk_level: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List findings with optional filtering."""
    conditions = []
    params: List[Any] = []
    if assessment_id is not None:
        conditions.append("assessment_id = ?")
        params.append(assessment_id)
    if domain is not None:
        conditions.append("domain = ?")
        params.append(domain)
    if risk_level is not None:
        conditions.append("risk_level = ?")
        params.append(risk_level)
    if status is not None:
        conditions.append("status = ?")
        params.append(status)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_findings
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "evidence", [])
        results.append(result)
    return results


def update_finding(
    finding_id: str,
    title: Optional[str] = None,
    description: Optional[str] = None,
    risk_level: Optional[str] = None,
    cvss_score: Optional[float] = None,
    cvss_vector: Optional[str] = None,
    evidence: Optional[List[str]] = None,
    remediation: Optional[str] = None,
    status: Optional[str] = None,
) -> Optional[dict]:
    """Update a finding."""
    updates = []
    params: List[Any] = []
    if title is not None:
        updates.append("title = ?")
        params.append(title)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if risk_level is not None:
        updates.append("risk_level = ?")
        params.append(risk_level)
    if cvss_score is not None:
        updates.append("cvss_score = ?")
        params.append(cvss_score)
    if cvss_vector is not None:
        updates.append("cvss_vector = ?")
        params.append(cvss_vector)
    if evidence is not None:
        updates.append("evidence = ?")
        params.append(json.dumps(evidence))
    if remediation is not None:
        updates.append("remediation = ?")
        params.append(remediation)
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if not updates:
        return get_finding(finding_id)
    updates.append("updated_at = datetime('now')")
    params.append(finding_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_findings SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_finding(finding_id)


# ============================================================================
# Cybersecurity Tools (Registry)
# ============================================================================

def register_cyber_tool(
    tool_id: str,
    name: str,
    category: str,
    description: str = "",
    version: str = "",
    os_compatibility: Optional[List[str]] = None,
    required_permissions: Optional[List[str]] = None,
    input_schema: Optional[Dict[str, Any]] = None,
    output_schema: Optional[Dict[str, Any]] = None,
    risk_classification: str = "medium",
    network_requirements: Optional[List[str]] = None,
    execution_method: str = "powershell",
    documentation: str = "",
) -> dict:
    """Register a new cybersecurity tool."""
    if os_compatibility is None:
        os_compatibility = []
    if required_permissions is None:
        required_permissions = []
    if input_schema is None:
        input_schema = {}
    if output_schema is None:
        output_schema = {}
    if network_requirements is None:
        network_requirements = []
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_tools
            (tool_id, name, category, description, version, os_compatibility,
             required_permissions, input_schema, output_schema,
             risk_classification, network_requirements, execution_method,
             documentation, installation_status, availability_status,
             test_status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown',
                    'unknown', 'untested', datetime('now'), datetime('now'))
            """,
            (
                tool_id, name, category, description, version,
                json.dumps(os_compatibility), json.dumps(required_permissions),
                json.dumps(input_schema), json.dumps(output_schema),
                risk_classification, json.dumps(network_requirements),
                execution_method, documentation,
            ),
        )
        tool_row_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_tools WHERE id = ?", (tool_row_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "os_compatibility", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_schema", {})
        _parse_json_field(result, "output_schema", {})
        _parse_json_field(result, "network_requirements", [])
        return result


def get_cyber_tool(tool_row_id: int) -> Optional[dict]:
    """Get a cyber tool by row ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_tools WHERE id = ?", (tool_row_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "os_compatibility", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_schema", {})
        _parse_json_field(result, "output_schema", {})
        _parse_json_field(result, "network_requirements", [])
        return result
    return None


def get_cyber_tool_by_tool_id(tool_id: str) -> Optional[dict]:
    """Get a cyber tool by its tool_id string."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_tools WHERE tool_id = ?", (tool_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "os_compatibility", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_schema", {})
        _parse_json_field(result, "output_schema", {})
        _parse_json_field(result, "network_requirements", [])
        return result
    return None


def list_cyber_tools(
    category: Optional[str] = None,
    installation_status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List cyber tools with optional filtering."""
    conditions = []
    params: List[Any] = []
    if category is not None:
        conditions.append("category = ?")
        params.append(category)
    if installation_status is not None:
        conditions.append("installation_status = ?")
        params.append(installation_status)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_tools
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "os_compatibility", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_schema", {})
        _parse_json_field(result, "output_schema", {})
        _parse_json_field(result, "network_requirements", [])
        results.append(result)
    return results


def update_cyber_tool(
    tool_row_id: int,
    name: Optional[str] = None,
    category: Optional[str] = None,
    description: Optional[str] = None,
    version: Optional[str] = None,
    installation_status: Optional[str] = None,
    availability_status: Optional[str] = None,
    os_compatibility: Optional[List[str]] = None,
    required_permissions: Optional[List[str]] = None,
    input_schema: Optional[Dict[str, Any]] = None,
    output_schema: Optional[Dict[str, Any]] = None,
    risk_classification: Optional[str] = None,
    network_requirements: Optional[List[str]] = None,
    execution_method: Optional[str] = None,
    documentation: Optional[str] = None,
    test_status: Optional[str] = None,
) -> Optional[dict]:
    """Update a cyber tool."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if category is not None:
        updates.append("category = ?")
        params.append(category)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if version is not None:
        updates.append("version = ?")
        params.append(version)
    if installation_status is not None:
        updates.append("installation_status = ?")
        params.append(installation_status)
    if availability_status is not None:
        updates.append("availability_status = ?")
        params.append(availability_status)
    if os_compatibility is not None:
        updates.append("os_compatibility = ?")
        params.append(json.dumps(os_compatibility))
    if required_permissions is not None:
        updates.append("required_permissions = ?")
        params.append(json.dumps(required_permissions))
    if input_schema is not None:
        updates.append("input_schema = ?")
        params.append(json.dumps(input_schema))
    if output_schema is not None:
        updates.append("output_schema = ?")
        params.append(json.dumps(output_schema))
    if risk_classification is not None:
        updates.append("risk_classification = ?")
        params.append(risk_classification)
    if network_requirements is not None:
        updates.append("network_requirements = ?")
        params.append(json.dumps(network_requirements))
    if execution_method is not None:
        updates.append("execution_method = ?")
        params.append(execution_method)
    if documentation is not None:
        updates.append("documentation = ?")
        params.append(documentation)
    if test_status is not None:
        updates.append("test_status = ?")
        params.append(test_status)
    if not updates:
        return get_cyber_tool(tool_row_id)
    updates.append("updated_at = datetime('now')")
    params.append(tool_row_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_tools SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_cyber_tool(tool_row_id)


def delete_cyber_tool(tool_row_id: int) -> bool:
    """Delete a cyber tool."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM cyber_tools WHERE id = ?", (tool_row_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM cyber_tool_executions WHERE tool_id = ?",
            (tool_row_id,),
        )
        conn.execute("DELETE FROM cyber_tools WHERE id = ?", (tool_row_id,))
    return True


# ============================================================================
# Cybersecurity Tool Executions
# ============================================================================

def log_cyber_tool_execution(
    tool_row_id: int,
    command: str,
    assessment_id: Optional[str] = None,
    adapter_used: str = "powershell",
    status: str = "pending",
    exit_code: Optional[int] = None,
    output: Optional[str] = None,
    error_output: Optional[str] = None,
    execution_time_ms: Optional[int] = None,
    isolation_level: str = "application",
    approved: bool = False,
    approval_id: Optional[int] = None,
) -> dict:
    """Log a cybersecurity tool execution."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_tool_executions
            (tool_id, assessment_id, command, adapter_used, status,
             exit_code, output, error_output, execution_time_ms,
             isolation_level, approved, approval_id, started_at, completed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    datetime('now'),
                    CASE WHEN ? != 'pending' THEN datetime('now') ELSE NULL END)
            """,
            (
                tool_row_id, assessment_id, command, adapter_used, status,
                exit_code, output, error_output, execution_time_ms,
                isolation_level, 1 if approved else 0, approval_id, status,
            ),
        )
        exec_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_tool_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        return _row_to_dict(row)


def complete_cyber_tool_execution(
    exec_id: int,
    status: str = "completed",
    exit_code: Optional[int] = None,
    output: Optional[str] = None,
    error_output: Optional[str] = None,
    execution_time_ms: Optional[int] = None,
) -> Optional[dict]:
    """Complete a cyber tool execution."""
    with transaction() as conn:
        conn.execute(
            """
            UPDATE cyber_tool_executions
            SET status = ?, exit_code = ?, output = ?,
                error_output = ?, execution_time_ms = ?,
                completed_at = datetime('now')
            WHERE id = ?
            """,
            (status, exit_code, output, error_output,
             execution_time_ms, exec_id),
        )
        row = conn.execute(
            "SELECT * FROM cyber_tool_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        return _row_to_dict(row) if row else None


def list_cyber_tool_executions(
    tool_row_id: Optional[int] = None,
    assessment_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List cyber tool executions."""
    conditions = []
    params: List[Any] = []
    if tool_row_id is not None:
        conditions.append("tool_id = ?")
        params.append(tool_row_id)
    if assessment_id is not None:
        conditions.append("assessment_id = ?")
        params.append(assessment_id)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_tool_executions
        WHERE {where_clause}
        ORDER BY started_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


# ============================================================================
# Cybersecurity Skills
# ============================================================================

def create_cyber_skill(
    skill_id: str,
    name: str,
    category: str,
    objective: str,
    description: str = "",
    required_tools: Optional[List[str]] = None,
    required_permissions: Optional[List[str]] = None,
    input_parameters: Optional[List[str]] = None,
    execution_workflow: Optional[List[str]] = None,
    expected_outputs: Optional[List[str]] = None,
    safety_boundaries: Optional[List[str]] = None,
    validation_criteria: Optional[List[str]] = None,
    references: Optional[List[str]] = None,
    version: str = "1.0.0",
) -> dict:
    """Create a new cybersecurity skill."""
    if required_tools is None:
        required_tools = []
    if required_permissions is None:
        required_permissions = []
    if input_parameters is None:
        input_parameters = []
    if execution_workflow is None:
        execution_workflow = []
    if expected_outputs is None:
        expected_outputs = []
    if safety_boundaries is None:
        safety_boundaries = []
    if validation_criteria is None:
        validation_criteria = []
    if references is None:
        references = []
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_skills
            (skill_id, name, category, objective, description,
             required_tools, required_permissions, input_parameters,
             execution_workflow, expected_outputs, safety_boundaries,
             validation_criteria, skill_references, version, is_enabled,
             created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1,
                    datetime('now'), datetime('now'))
            """,
            (
                skill_id, name, category, objective, description,
                json.dumps(required_tools), json.dumps(required_permissions),
                json.dumps(input_parameters), json.dumps(execution_workflow),
                json.dumps(expected_outputs), json.dumps(safety_boundaries),
                json.dumps(validation_criteria), json.dumps(references),
                version,
            ),
        )
        skill_row_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_skills WHERE id = ?", (skill_row_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "required_tools", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_parameters", [])
        _parse_json_field(result, "execution_workflow", [])
        _parse_json_field(result, "expected_outputs", [])
        _parse_json_field(result, "safety_boundaries", [])
        _parse_json_field(result, "validation_criteria", [])
        _parse_json_field(result, "skill_references", [])
        return result


def get_cyber_skill(skill_row_id: int) -> Optional[dict]:
    """Get a cyber skill by row ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_skills WHERE id = ?", (skill_row_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "required_tools", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_parameters", [])
        _parse_json_field(result, "execution_workflow", [])
        _parse_json_field(result, "expected_outputs", [])
        _parse_json_field(result, "safety_boundaries", [])
        _parse_json_field(result, "validation_criteria", [])
        _parse_json_field(result, "skill_references", [])
        return result
    return None


def get_cyber_skill_by_skill_id(skill_id: str) -> Optional[dict]:
    """Get a cyber skill by its skill_id string."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_skills WHERE skill_id = ?", (skill_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "required_tools", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_parameters", [])
        _parse_json_field(result, "execution_workflow", [])
        _parse_json_field(result, "expected_outputs", [])
        _parse_json_field(result, "safety_boundaries", [])
        _parse_json_field(result, "validation_criteria", [])
        _parse_json_field(result, "skill_references", [])
        return result
    return None


def list_cyber_skills(
    category: Optional[str] = None,
    is_enabled: Optional[bool] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List cyber skills with optional filtering."""
    conditions = []
    params: List[Any] = []
    if category is not None:
        conditions.append("category = ?")
        params.append(category)
    if is_enabled is not None:
        conditions.append("is_enabled = ?")
        params.append(1 if is_enabled else 0)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_skills
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "required_tools", [])
        _parse_json_field(result, "required_permissions", [])
        _parse_json_field(result, "input_parameters", [])
        _parse_json_field(result, "execution_workflow", [])
        _parse_json_field(result, "expected_outputs", [])
        _parse_json_field(result, "safety_boundaries", [])
        _parse_json_field(result, "validation_criteria", [])
        _parse_json_field(result, "references", [])
        results.append(result)
    return results


def update_cyber_skill(
    skill_row_id: int,
    name: Optional[str] = None,
    category: Optional[str] = None,
    objective: Optional[str] = None,
    description: Optional[str] = None,
    required_tools: Optional[List[str]] = None,
    required_permissions: Optional[List[str]] = None,
    input_parameters: Optional[List[str]] = None,
    execution_workflow: Optional[List[str]] = None,
    expected_outputs: Optional[List[str]] = None,
    safety_boundaries: Optional[List[str]] = None,
    validation_criteria: Optional[List[str]] = None,
    references: Optional[List[str]] = None,
    version: Optional[str] = None,
    is_enabled: Optional[bool] = None,
) -> Optional[dict]:
    """Update a cyber skill."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if category is not None:
        updates.append("category = ?")
        params.append(category)
    if objective is not None:
        updates.append("objective = ?")
        params.append(objective)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if required_tools is not None:
        updates.append("required_tools = ?")
        params.append(json.dumps(required_tools))
    if required_permissions is not None:
        updates.append("required_permissions = ?")
        params.append(json.dumps(required_permissions))
    if input_parameters is not None:
        updates.append("input_parameters = ?")
        params.append(json.dumps(input_parameters))
    if execution_workflow is not None:
        updates.append("execution_workflow = ?")
        params.append(json.dumps(execution_workflow))
    if expected_outputs is not None:
        updates.append("expected_outputs = ?")
        params.append(json.dumps(expected_outputs))
    if safety_boundaries is not None:
        updates.append("safety_boundaries = ?")
        params.append(json.dumps(safety_boundaries))
    if validation_criteria is not None:
        updates.append("validation_criteria = ?")
        params.append(json.dumps(validation_criteria))
    if references is not None:
        updates.append("references = ?")
        params.append(json.dumps(references))
    if version is not None:
        updates.append("version = ?")
        params.append(version)
    if is_enabled is not None:
        updates.append("is_enabled = ?")
        params.append(1 if is_enabled else 0)
    if not updates:
        return get_cyber_skill(skill_row_id)
    updates.append("updated_at = datetime('now')")
    params.append(skill_row_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_skills SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_cyber_skill(skill_row_id)


def delete_cyber_skill(skill_row_id: int) -> bool:
    """Delete a cyber skill."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM cyber_skills WHERE id = ?", (skill_row_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM cyber_skill_executions WHERE skill_id = ?",
            (skill_row_id,),
        )
        conn.execute("DELETE FROM cyber_skills WHERE id = ?", (skill_row_id,))
    return True


# ============================================================================
# Cybersecurity Skill Executions
# ============================================================================

def log_cyber_skill_execution(
    skill_row_id: int,
    input_data: Optional[Dict[str, Any]] = None,
    assessment_id: Optional[str] = None,
    status: str = "pending",
) -> dict:
    """Log a cyber skill execution."""
    if input_data is None:
        input_data = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_skill_executions
            (skill_id, assessment_id, input_data, status, started_at)
            VALUES (?, ?, ?, ?, datetime('now'))
            """,
            (
                skill_row_id, assessment_id, json.dumps(input_data), status,
            ),
        )
        exec_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_skill_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "input_data", {})
        _parse_json_field(result, "output_data", {})
        return result


def complete_cyber_skill_execution(
    exec_id: int,
    status: str = "completed",
    output_data: Optional[Dict[str, Any]] = None,
    findings_generated: int = 0,
) -> Optional[dict]:
    """Complete a cyber skill execution."""
    if output_data is None:
        output_data = {}
    with transaction() as conn:
        conn.execute(
            """
            UPDATE cyber_skill_executions
            SET status = ?, output_data = ?, findings_generated = ?,
                completed_at = datetime('now')
            WHERE id = ?
            """,
            (status, json.dumps(output_data), findings_generated, exec_id),
        )
        row = conn.execute(
            "SELECT * FROM cyber_skill_executions WHERE id = ?", (exec_id,)
        ).fetchone()
        if not row:
            return None
        result = _row_to_dict(row)
        _parse_json_field(result, "input_data", {})
        _parse_json_field(result, "output_data", {})
        return result


def list_cyber_skill_executions(
    skill_row_id: Optional[int] = None,
    assessment_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List cyber skill executions."""
    conditions = []
    params: List[Any] = []
    if skill_row_id is not None:
        conditions.append("skill_id = ?")
        params.append(skill_row_id)
    if assessment_id is not None:
        conditions.append("assessment_id = ?")
        params.append(assessment_id)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_skill_executions
        WHERE {where_clause}
        ORDER BY started_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "input_data", {})
        _parse_json_field(result, "output_data", {})
        results.append(result)
    return results


# ============================================================================
# Threat Intelligence
# ============================================================================

def create_threat_intel(
    ioc_type: str,
    ioc_value: str,
    source: str,
    reputation_score: Optional[float] = None,
    reputation_label: Optional[str] = "unknown",
    confidence: Optional[float] = 0.0,
    tags: Optional[List[str]] = None,
    evidence: Optional[Dict[str, Any]] = None,
    expires_at: Optional[str] = None,
) -> dict:
    """Create a threat intelligence record."""
    if tags is None:
        tags = []
    if evidence is None:
        evidence = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_threat_intel
            (ioc_type, ioc_value, reputation_score, reputation_label,
             source, confidence, tags, evidence, retrieved_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
            """,
            (
                ioc_type, ioc_value, reputation_score, reputation_label,
                source, confidence, json.dumps(tags), json.dumps(evidence),
                expires_at,
            ),
        )
        intel_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_threat_intel WHERE id = ?", (intel_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "tags", [])
        _parse_json_field(result, "evidence", {})
        return result


def list_threat_intel(
    ioc_type: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List threat intelligence records."""
    conditions = []
    params: List[Any] = []
    if ioc_type is not None:
        conditions.append("ioc_type = ?")
        params.append(ioc_type)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_threat_intel
        WHERE {where_clause}
        ORDER BY retrieved_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "tags", [])
        _parse_json_field(result, "evidence", {})
        results.append(result)
    return results


# ============================================================================
# Asset Inventory
# ============================================================================

def create_asset(
    asset_type: str,
    asset_value: str,
    assessment_id: Optional[str] = None,
    parent_asset_id: Optional[int] = None,
    ports: Optional[List[str]] = None,
    services: Optional[List[str]] = None,
    technologies: Optional[List[str]] = None,
    certificate_info: Optional[Dict[str, Any]] = None,
    geolocation: Optional[Dict[str, Any]] = None,
) -> dict:
    """Create or update a discovered asset."""
    if ports is None:
        ports = []
    if services is None:
        services = []
    if technologies is None:
        technologies = []
    if certificate_info is None:
        certificate_info = {}
    if geolocation is None:
        geolocation = {}
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_asset_inventory
            (assessment_id, asset_type, asset_value, parent_asset_id,
             ports, services, technologies, certificate_info, geolocation,
             first_discovered, last_seen, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,
                    datetime('now'), datetime('now'), 1)
            """,
            (
                assessment_id, asset_type, asset_value, parent_asset_id,
                json.dumps(ports), json.dumps(services),
                json.dumps(technologies), json.dumps(certificate_info),
                json.dumps(geolocation),
            ),
        )
        asset_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_asset_inventory WHERE id = ?", (asset_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "ports", [])
        _parse_json_field(result, "services", [])
        _parse_json_field(result, "technologies", [])
        _parse_json_field(result, "certificate_info", {})
        _parse_json_field(result, "geolocation", {})
        return result


def list_assets(
    assessment_id: Optional[str] = None,
    asset_type: Optional[str] = None,
    is_active: Optional[bool] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List discovered assets."""
    conditions = []
    params: List[Any] = []
    if assessment_id is not None:
        conditions.append("assessment_id = ?")
        params.append(assessment_id)
    if asset_type is not None:
        conditions.append("asset_type = ?")
        params.append(asset_type)
    if is_active is not None:
        conditions.append("is_active = ?")
        params.append(1 if is_active else 0)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_asset_inventory
        WHERE {where_clause}
        ORDER BY first_discovered DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "ports", [])
        _parse_json_field(result, "services", [])
        _parse_json_field(result, "technologies", [])
        _parse_json_field(result, "certificate_info", {})
        _parse_json_field(result, "geolocation", {})
        results.append(result)
    return results


def update_asset(
    asset_id: int,
    ports: Optional[List[str]] = None,
    services: Optional[List[str]] = None,
    technologies: Optional[List[str]] = None,
    certificate_info: Optional[Dict[str, Any]] = None,
    geolocation: Optional[Dict[str, Any]] = None,
    last_seen: Optional[str] = None,
    is_active: Optional[bool] = None,
) -> Optional[dict]:
    """Update an asset record."""
    updates = []
    params: List[Any] = []
    if ports is not None:
        updates.append("ports = ?")
        params.append(json.dumps(ports))
    if services is not None:
        updates.append("services = ?")
        params.append(json.dumps(services))
    if technologies is not None:
        updates.append("technologies = ?")
        params.append(json.dumps(technologies))
    if certificate_info is not None:
        updates.append("certificate_info = ?")
        params.append(json.dumps(certificate_info))
    if geolocation is not None:
        updates.append("geolocation = ?")
        params.append(json.dumps(geolocation))
    if last_seen is not None:
        updates.append("last_seen = ?")
        params.append(last_seen)
    if is_active is not None:
        updates.append("is_active = ?")
        params.append(1 if is_active else 0)
    if not updates:
        return get_asset(asset_id)
    updates.append("updated_at = datetime('now')")
    params.append(asset_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_asset_inventory SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_asset(asset_id)


def get_asset(asset_id: int) -> Optional[dict]:
    """Get an asset by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_asset_inventory WHERE id = ?", (asset_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "ports", [])
        _parse_json_field(result, "services", [])
        _parse_json_field(result, "technologies", [])
        _parse_json_field(result, "certificate_info", {})
        _parse_json_field(result, "geolocation", {})
        return result
    return None


# ============================================================================
# Cybersecurity Scans
# ============================================================================

def create_cyber_scan(
    name: str,
    target: str,
    description: str = "",
    tools: Optional[List[str]] = None,
    assessment_id: Optional[str] = None,
    created_by: str = "user",
) -> dict:
    """Create a new security scan record.

    The scan itself does not execute anything: each requested tool becomes a
    scan step linked to a terminal approval request created by the scanner
    service. Commands run only after a human approves the corresponding
    approval through the terminal approval gateway.
    """
    import uuid

    if tools is None:
        tools = []
    scan_id = "scan-" + uuid.uuid4().hex[:12]
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO cyber_scans
            (id, name, target, description, tools, assessment_id,
             status, created_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, datetime('now'), datetime('now'))
            """,
            (
                scan_id, name, target, description,
                json.dumps(tools), assessment_id, created_by,
            ),
        )
        row = conn.execute(
            "SELECT * FROM cyber_scans WHERE id = ?", (scan_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "tools", [])
        return result


def get_cyber_scan(scan_id: str) -> Optional[dict]:
    """Get a scan by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_scans WHERE id = ?", (scan_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "tools", [])
        return result
    return None


def list_cyber_scans(
    assessment_id: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List scans with optional filtering."""
    conditions = []
    params: List[Any] = []
    if assessment_id is not None:
        conditions.append("assessment_id = ?")
        params.append(assessment_id)
    if status is not None:
        conditions.append("status = ?")
        params.append(status)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM cyber_scans
        WHERE {where_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "tools", [])
        results.append(result)
    return results


def update_cyber_scan(
    scan_id: str,
    name: Optional[str] = None,
    target: Optional[str] = None,
    description: Optional[str] = None,
    tools: Optional[List[str]] = None,
    assessment_id: Optional[str] = None,
    status: Optional[str] = None,
    started_at: Optional[str] = None,
    completed_at: Optional[str] = None,
) -> Optional[dict]:
    """Update a scan record."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if target is not None:
        updates.append("target = ?")
        params.append(target)
    if description is not None:
        updates.append("description = ?")
        params.append(description)
    if tools is not None:
        updates.append("tools = ?")
        params.append(json.dumps(tools))
    if assessment_id is not None:
        updates.append("assessment_id = ?")
        params.append(assessment_id)
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if started_at is not None:
        updates.append("started_at = ?")
        params.append(started_at)
    if completed_at is not None:
        updates.append("completed_at = ?")
        params.append(completed_at)
    if not updates:
        return get_cyber_scan(scan_id)
    updates.append("updated_at = datetime('now')")
    params.append(scan_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_scans SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_cyber_scan(scan_id)


def delete_cyber_scan(scan_id: str) -> bool:
    """Delete a scan and its steps."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM cyber_scans WHERE id = ?", (scan_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM cyber_scan_steps WHERE scan_id = ?", (scan_id,)
        )
        conn.execute(
            "DELETE FROM cyber_scans WHERE id = ?", (scan_id,)
        )
    return True


def create_cyber_scan_step(
    scan_id: str,
    tool: str,
    command: str,
    approval_id: Optional[int] = None,
    status: str = "pending",
    tool_available: bool = True,
) -> dict:
    """Create a scan step linked to a terminal approval."""
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cyber_scan_steps
            (scan_id, tool, command, approval_id, status, tool_available,
             created_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
            """,
            (scan_id, tool, command, approval_id, status,
             1 if tool_available else 0),
        )
        step_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM cyber_scan_steps WHERE id = ?", (step_id,)
        ).fetchone()
        return _row_to_dict(row)


def get_cyber_scan_step(step_id: int) -> Optional[dict]:
    """Get a scan step by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM cyber_scan_steps WHERE id = ?", (step_id,)
    ).fetchone()
    return _row_to_dict(row) if row else None


def list_cyber_scan_steps(scan_id: str) -> List[dict]:
    """List all steps of a scan, oldest first."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM cyber_scan_steps
        WHERE scan_id = ?
        ORDER BY id ASC
        """,
        (scan_id,),
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def update_cyber_scan_step(
    step_id: int,
    status: Optional[str] = None,
    exit_code: Optional[int] = None,
    output: Optional[str] = None,
    error_output: Optional[str] = None,
    execution_time_ms: Optional[int] = None,
) -> Optional[dict]:
    """Update a scan step after its approval is executed."""
    updates = []
    params: List[Any] = []
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if exit_code is not None:
        updates.append("exit_code = ?")
        params.append(exit_code)
    if output is not None:
        updates.append("output = ?")
        params.append(output)
    if error_output is not None:
        updates.append("error_output = ?")
        params.append(error_output)
    if execution_time_ms is not None:
        updates.append("execution_time_ms = ?")
        params.append(execution_time_ms)
    if status is not None and status in ("executed", "failed", "cancelled", "rejected"):
        updates.append("completed_at = datetime('now')")
        if status == "executed" and not any(
            u.startswith("executed_at") for u in updates
        ):
            updates.append("executed_at = datetime('now')")
    if not updates:
        return get_cyber_scan_step(step_id)
    params.append(step_id)
    with transaction() as conn:
        conn.execute(
            f"UPDATE cyber_scan_steps SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_cyber_scan_step(step_id)

def validate_local_path(path_str: str) -> Dict[str, Any]:
    """Validate a local path for project registration.

    Performs canonical path resolution, symlink/junction escape detection,
    readability checks, and tech stack detection.
    """
    import json as _json
    import subprocess as _subprocess
    warnings = []
    errors = []

    if not path_str or not path_str.strip():
        return {
            "valid": False,
            "canonical_path": "",
            "exists": False,
            "is_directory": False,
            "is_readable": False,
            "warnings": ["Path is empty"],
            "errors": ["Path is required"],
            "detected_tech": [],
            "git_info": {},
            "package_manager": "",
            "source_dirs": [],
            "build_commands": [],
            "test_commands": [],
        }

    try:
        raw_path = Path(path_str.strip())
        canonical = raw_path.resolve(strict=False)
    except (OSError, ValueError) as exc:
        return {
            "valid": False,
            "canonical_path": path_str.strip(),
            "exists": False,
            "is_directory": False,
            "is_readable": False,
            "warnings": [],
            "errors": [f"Invalid path: {exc}"],
            "detected_tech": [],
            "git_info": {},
            "package_manager": "",
            "source_dirs": [],
            "build_commands": [],
            "test_commands": [],
        }

    if not canonical.exists():
        return {
            "valid": False,
            "canonical_path": str(canonical),
            "exists": False,
            "is_directory": False,
            "is_readable": False,
            "warnings": warnings,
            "errors": [f"Path does not exist: {canonical}"],
            "detected_tech": [],
            "git_info": {},
            "package_manager": "",
            "source_dirs": [],
            "build_commands": [],
            "test_commands": [],
        }

    if not canonical.is_dir():
        return {
            "valid": False,
            "canonical_path": str(canonical),
            "exists": True,
            "is_directory": False,
            "is_readable": False,
            "warnings": warnings,
            "errors": [f"Path is not a directory: {canonical}"],
            "detected_tech": [],
            "git_info": {},
            "package_manager": "",
            "source_dirs": [],
            "build_commands": [],
            "test_commands": [],
        }

    try:
        list(canonical.iterdir())
        is_readable = True
    except (OSError, PermissionError):
        is_readable = False
        warnings.append(f"Directory may not be fully readable: {canonical}")

    symlink_warnings = _check_symlink_escape(canonical)
    warnings.extend(symlink_warnings)

    detection = _detect_tech_stack(canonical)

    return {
        "valid": True and is_readable,
        "canonical_path": str(canonical),
        "exists": True,
        "is_directory": True,
        "is_readable": is_readable,
        "warnings": warnings,
        "errors": [] if is_readable else ["Directory is not readable"],
        "detected_tech": detection["tech"],
        "git_info": detection.get("git_info", {}),
        "package_manager": detection.get("package_manager", ""),
        "source_dirs": detection.get("source_dirs", []),
        "build_commands": detection.get("build_commands", []),
        "test_commands": detection.get("test_commands", []),
    }


def _detect_tech_stack(path: Path) -> Dict[str, Any]:
    """Detect technology stack of a local project directory."""
    tech = []
    package_manager = ""
    source_dirs = []
    build_commands = []
    test_commands = []
    git_info = {}

    try:
        entries = list(path.iterdir())
    except OSError:
        return {
            "tech": tech,
            "package_manager": package_manager,
            "source_dirs": source_dirs,
            "build_commands": build_commands,
            "test_commands": test_commands,
            "git_info": git_info,
        }

    entry_names = {e.name for e in entries}

    if "package.json" in entry_names:
        tech.append("javascript")
        tech.append("nodejs")
        package_manager = "npm"
        try:
            pkg_json = json.loads((path / "package.json").read_text(encoding="utf-8"))
            deps = {**pkg_json.get("dependencies", {}), **pkg_json.get("devDependencies", {})}
            if "react" in deps or "react-dom" in deps:
                tech.append("react")
            if "next" in deps:
                tech.append("nextjs")
            if "typescript" in deps:
                tech.append("typescript")
            scripts = pkg_json.get("scripts", {})
            if "build" in scripts:
                build_commands.append("npm run build")
            if "test" in scripts:
                test_commands.append("npm test")
        except (json.JSONDecodeError, OSError):
            pass

    if "requirements.txt" in entry_names or "setup.py" in entry_names or "pyproject.toml" in entry_names:
        tech.append("python")
        package_manager = "pip"
        if "pyproject.toml" in entry_names:
            package_manager = "poetry/pip"

    if any(f.endswith((".java",)) for f in entry_names) or "pom.xml" in entry_names or "build.gradle" in entry_names:
        tech.append("java")
        if "pom.xml" in entry_names:
            package_manager = "maven"
        if "build.gradle" in entry_names:
            package_manager = "gradle"

    if any(f.endswith((".cpp", ".c", ".h", ".hpp")) for f in entry_names) or "CMakeLists.txt" in entry_names or "Makefile" in entry_names:
        tech.append("cpp")

    if any(f.endswith((".html", ".css")) for f in entry_names):
        tech.append("html/css")

    for src_name in ("src", "lib", "app", "source"):
        if (path / src_name).is_dir():
            source_dirs.append(src_name)

    git_dir = path / ".git"
    if git_dir.is_dir():
        try:
            branch_result = _subprocess.run(
                ["git", "branch", "--show-current"],
                cwd=str(path),
                capture_output=True,
                text=True,
                timeout=5.0,
                creationflags=int(getattr(_subprocess, "CREATE_NO_WINDOW", 0)),
            )
            if branch_result.returncode == 0:
                git_info["branch"] = branch_result.stdout.strip()

            status_result = _subprocess.run(
                ["git", "status", "--porcelain"],
                cwd=str(path),
                capture_output=True,
                text=True,
                timeout=5.0,
                creationflags=int(getattr(_subprocess, "CREATE_NO_WINDOW", 0)),
            )
            if status_result.returncode == 0:
                lines = [l for l in status_result.stdout.strip().splitlines() if l.strip()]
                git_info["status"] = "dirty" if lines else "clean"
                git_info["changed_files"] = len(lines)
            else:
                git_info["status"] = "unknown"
        except (_subprocess.TimeoutExpired, OSError, _subprocess.SubprocessError):
            git_info["status"] = "unknown"
        git_info["is_repo"] = True
    else:
        git_info["is_repo"] = False
        git_info["status"] = "not_a_repo"

    return {
        "tech": list(set(tech)),
        "package_manager": package_manager,
        "source_dirs": source_dirs,
        "build_commands": build_commands,
        "test_commands": test_commands,
        "git_info": git_info,
    }


def _check_symlink_escape(path: Path) -> List[str]:
    """Check if path or any parent is a symlink/junction that escapes."""
    warnings = []
    try:
        current = path
        while current != current.parent:
            if current.is_symlink():
                try:
                    target = current.resolve(strict=False)
                    try:
                        target.relative_to(current.parent)
                    except ValueError:
                        warnings.append(f"Symlink escape detected: {current} -> {target}")
                except Exception:
                    warnings.append(f"Unable to resolve symlink: {current}")
            current = current.parent
    except Exception:
        pass
    return warnings


def create_local_project(
    name: str,
    absolute_path: str,
    detected_tech: Optional[List[str]] = None,
    package_manager: Optional[str] = "",
    git_repository: bool = False,
    git_branch: Optional[str] = "",
    git_status: Optional[str] = "unknown",
    source_directories: Optional[List[str]] = None,
    build_commands: Optional[List[str]] = None,
    test_commands: Optional[List[str]] = None,
) -> dict:
    """Register a new local project."""
    if detected_tech is None:
        detected_tech = []
    if source_directories is None:
        source_directories = []
    if build_commands is None:
        build_commands = []
    if test_commands is None:
        test_commands = []

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO local_projects
            (name, absolute_path, detected_tech, package_manager,
             git_repository, git_branch, git_status,
             source_directories, build_commands, test_commands,
             created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            """,
            (
                name,
                absolute_path,
                json.dumps(detected_tech),
                package_manager,
                1 if git_repository else 0,
                git_branch or "",
                git_status or "unknown",
                json.dumps(source_directories),
                json.dumps(build_commands),
                json.dumps(test_commands),
            ),
        )
        project_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM local_projects WHERE id = ?", (project_id,)
        ).fetchone()
        result = _row_to_dict(row)
        _parse_json_field(result, "detected_tech", [])
        _parse_json_field(result, "source_directories", [])
        _parse_json_field(result, "build_commands", [])
        _parse_json_field(result, "test_commands", [])
        return result


def get_local_project(project_id: int) -> Optional[dict]:
    """Get a local project by ID."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM local_projects WHERE id = ?", (project_id,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "detected_tech", [])
        _parse_json_field(result, "source_directories", [])
        _parse_json_field(result, "build_commands", [])
        _parse_json_field(result, "test_commands", [])
        return result
    return None


def get_local_project_by_path(absolute_path: str) -> Optional[dict]:
    """Get a local project by its registered absolute path."""
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM local_projects WHERE absolute_path = ?", (absolute_path,)
    ).fetchone()
    if row:
        result = _row_to_dict(row)
        _parse_json_field(result, "detected_tech", [])
        _parse_json_field(result, "source_directories", [])
        _parse_json_field(result, "build_commands", [])
        _parse_json_field(result, "test_commands", [])
        return result
    return None


def list_local_projects(
    status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[dict]:
    """List local projects with optional filtering."""
    conditions = []
    params: List[Any] = []
    if status is not None:
        conditions.append("status = ?")
        params.append(status)
    where_clause = " AND ".join(conditions) if conditions else "1=1"
    params.extend([limit, offset])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM local_projects
        WHERE {where_clause}
        ORDER BY updated_at DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results = []
    for row in rows:
        result = _row_to_dict(row)
        _parse_json_field(result, "detected_tech", [])
        _parse_json_field(result, "source_directories", [])
        _parse_json_field(result, "build_commands", [])
        _parse_json_field(result, "test_commands", [])
        results.append(result)
    return results


def update_local_project(
    project_id: int,
    name: Optional[str] = None,
    detected_tech: Optional[List[str]] = None,
    package_manager: Optional[str] = None,
    git_repository: Optional[bool] = None,
    git_branch: Optional[str] = None,
    git_status: Optional[str] = None,
    source_directories: Optional[List[str]] = None,
    build_commands: Optional[List[str]] = None,
    test_commands: Optional[List[str]] = None,
    last_opened_timestamp: Optional[str] = None,
    indexing_status: Optional[str] = None,
    project_health: Optional[str] = None,
    status: Optional[str] = None,
) -> Optional[dict]:
    """Update a local project."""
    updates = []
    params: List[Any] = []
    if name is not None:
        updates.append("name = ?")
        params.append(name)
    if detected_tech is not None:
        updates.append("detected_tech = ?")
        params.append(json.dumps(detected_tech))
    if package_manager is not None:
        updates.append("package_manager = ?")
        params.append(package_manager)
    if git_repository is not None:
        updates.append("git_repository = ?")
        params.append(1 if git_repository else 0)
    if git_branch is not None:
        updates.append("git_branch = ?")
        params.append(git_branch)
    if git_status is not None:
        updates.append("git_status = ?")
        params.append(git_status)
    if source_directories is not None:
        updates.append("source_directories = ?")
        params.append(json.dumps(source_directories))
    if build_commands is not None:
        updates.append("build_commands = ?")
        params.append(json.dumps(build_commands))
    if test_commands is not None:
        updates.append("test_commands = ?")
        params.append(json.dumps(test_commands))
    if last_opened_timestamp is not None:
        updates.append("last_opened_timestamp = ?")
        params.append(last_opened_timestamp)
    if indexing_status is not None:
        updates.append("indexing_status = ?")
        params.append(indexing_status)
    if project_health is not None:
        updates.append("project_health = ?")
        params.append(project_health)
    if status is not None:
        updates.append("status = ?")
        params.append(status)
    if not updates:
        return get_local_project(project_id)
    updates.append("updated_at = datetime('now')")
    params.append(project_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE local_projects SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_local_project(project_id)


def delete_local_project(project_id: int) -> bool:
    """Unregister a local project (does NOT delete the actual folder)."""
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM local_projects WHERE id = ?", (project_id,)
    ).fetchone()
    if not row:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM local_projects WHERE id = ?", (project_id,))
    return True


def verify_local_project(project_id: int) -> dict:
    """Verify that a registered project's directory still exists."""
    project = get_local_project(project_id)
    if project is None:
        return {"exists": False, "error": "Project not found"}

    path = Path(project["absolute_path"])
    exists = path.exists()
    is_dir = path.is_dir() if exists else False

    status = "active"
    if not exists:
        status = "unavailable"
    elif not is_dir:
        status = "unavailable"

    update_local_project(project_id, status=status)

    return {
        "exists": exists,
        "is_directory": is_dir,
        "path": str(path),
        "status": status,
    }


# ---------------------------------------------------------------------------
# ELEVYN Academy state (schema v24)
# ---------------------------------------------------------------------------

ACADEMY_PROFILE_ID = "local"


def _academy_progress_row(row: sqlite3.Row) -> dict:
    result = _row_to_dict(row) or {}
    result["completed"] = bool(result.get("completed"))
    return result


def list_academy_progress(module_id: Optional[str] = None) -> List[dict]:
    """List persisted lesson progress rows (optionally for one module)."""
    conn = get_connection()
    if module_id is None:
        rows = conn.execute(
            "SELECT * FROM academy_progress ORDER BY module_id, lesson_id"
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM academy_progress WHERE module_id = ? ORDER BY lesson_id",
            (module_id,),
        ).fetchall()
    return [_academy_progress_row(row) for row in rows]


def get_academy_lesson_progress(module_id: str, lesson_id: str) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM academy_progress WHERE module_id = ? AND lesson_id = ?",
        (module_id, lesson_id),
    ).fetchone()
    return _academy_progress_row(row) if row else None


def upsert_academy_progress(
    module_id: str,
    lesson_id: str,
    completed: bool,
    time_spent_seconds: int = 0,
) -> dict:
    """Create or update one lesson's completion state."""
    now = _utc_now()
    elapsed = max(0, int(time_spent_seconds or 0))
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_progress
                (module_id, lesson_id, completed, time_spent_seconds,
                 completed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(module_id, lesson_id) DO UPDATE SET
                completed = excluded.completed,
                time_spent_seconds = MAX(
                    academy_progress.time_spent_seconds,
                    excluded.time_spent_seconds
                ),
                completed_at = CASE
                    WHEN excluded.completed = 1
                        THEN COALESCE(academy_progress.completed_at, excluded.completed_at)
                    ELSE NULL
                END,
                updated_at = excluded.updated_at
            """,
            (
                module_id,
                lesson_id,
                1 if completed else 0,
                elapsed,
                now if completed else None,
                now,
            ),
        )
    result = get_academy_lesson_progress(module_id, lesson_id)
    assert result is not None
    return result


def delete_academy_progress(module_id: str, lesson_id: str) -> bool:
    conn = get_connection()
    existing = conn.execute(
        "SELECT 1 FROM academy_progress WHERE module_id = ? AND lesson_id = ?",
        (module_id, lesson_id),
    ).fetchone()
    if not existing:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM academy_progress WHERE module_id = ? AND lesson_id = ?",
            (module_id, lesson_id),
        )
    return True


def list_academy_bookmarks() -> List[dict]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT module_id, created_at FROM academy_bookmarks "
        "ORDER BY created_at DESC, module_id ASC"
    ).fetchall()
    return [_row_to_dict(row) for row in rows if row is not None]


def add_academy_bookmark(module_id: str) -> dict:
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO academy_bookmarks (module_id, created_at) "
            "VALUES (?, ?)",
            (module_id, now),
        )
    conn = get_connection()
    row = conn.execute(
        "SELECT module_id, created_at FROM academy_bookmarks WHERE module_id = ?",
        (module_id,),
    ).fetchone()
    result = _row_to_dict(row)
    assert result is not None
    return result


def remove_academy_bookmark(module_id: str) -> bool:
    conn = get_connection()
    existing = conn.execute(
        "SELECT 1 FROM academy_bookmarks WHERE module_id = ?", (module_id,)
    ).fetchone()
    if not existing:
        return False
    with transaction() as conn:
        conn.execute(
            "DELETE FROM academy_bookmarks WHERE module_id = ?", (module_id,)
        )
    return True


def list_academy_recently_viewed(limit: int = 5) -> List[dict]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT module_id, viewed_at FROM academy_recently_viewed "
        "ORDER BY viewed_at DESC, module_id ASC LIMIT ?",
        (max(1, int(limit)),),
    ).fetchall()
    return [_row_to_dict(row) for row in rows if row is not None]


def record_academy_recently_viewed(module_id: str, limit: int = 5) -> List[dict]:
    """Move a module to the front of the recently-viewed list and trim it."""
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_recently_viewed (module_id, viewed_at)
            VALUES (?, ?)
            ON CONFLICT(module_id) DO UPDATE SET viewed_at = excluded.viewed_at
            """,
            (module_id, now),
        )
        conn.execute(
            """
            DELETE FROM academy_recently_viewed
            WHERE module_id NOT IN (
                SELECT module_id FROM academy_recently_viewed
                ORDER BY viewed_at DESC, module_id ASC
                LIMIT ?
            )
            """,
            (max(1, int(limit)),),
        )
    return list_academy_recently_viewed(limit)


def _academy_onboarding_row(row: Optional[sqlite3.Row]) -> dict:
    if row is None:
        return {
            "profile_id": ACADEMY_PROFILE_ID,
            "dismissed": False,
            "dismissed_at": None,
            "dismissed_by": "",
            "last_opened_at": None,
            "updated_at": None,
        }
    result = _row_to_dict(row) or {}
    result["dismissed"] = bool(result.get("dismissed"))
    return result


def get_academy_onboarding(profile_id: str = ACADEMY_PROFILE_ID) -> dict:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM academy_onboarding WHERE profile_id = ?", (profile_id,)
    ).fetchone()
    return _academy_onboarding_row(row)


def dismiss_academy_onboarding(
    reason: str = "maybe_later", profile_id: str = ACADEMY_PROFILE_ID
) -> dict:
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_onboarding
                (profile_id, dismissed, dismissed_at, dismissed_by,
                 last_opened_at, updated_at)
            VALUES (?, 1, ?, ?, ?, ?)
            ON CONFLICT(profile_id) DO UPDATE SET
                dismissed = 1,
                dismissed_at = excluded.dismissed_at,
                dismissed_by = excluded.dismissed_by,
                last_opened_at = COALESCE(
                    academy_onboarding.last_opened_at, excluded.last_opened_at
                ),
                updated_at = excluded.updated_at
            """,
            (profile_id, now, reason[:64], now, now),
        )
    return get_academy_onboarding(profile_id)


def mark_academy_onboarding_opened(
    profile_id: str = ACADEMY_PROFILE_ID,
) -> dict:
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_onboarding
                (profile_id, dismissed, dismissed_at, dismissed_by,
                 last_opened_at, updated_at)
            VALUES (?, 0, NULL, '', ?, ?)
            ON CONFLICT(profile_id) DO UPDATE SET
                last_opened_at = excluded.last_opened_at,
                updated_at = excluded.updated_at
            """,
            (profile_id, now, now),
        )
    return get_academy_onboarding(profile_id)


def reset_academy_onboarding(
    profile_id: str = ACADEMY_PROFILE_ID,
) -> dict:
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_onboarding
                (profile_id, dismissed, dismissed_at, dismissed_by,
                 last_opened_at, updated_at)
            VALUES (?, 0, NULL, '', NULL, ?)
            ON CONFLICT(profile_id) DO UPDATE SET
                dismissed = 0,
                dismissed_at = NULL,
                dismissed_by = '',
                updated_at = excluded.updated_at
            """,
            (profile_id, now),
        )
    return get_academy_onboarding(profile_id)


def _academy_tour_row(row: sqlite3.Row) -> dict:
    return _row_to_dict(row) or {}


def list_academy_tours() -> List[dict]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM academy_tours ORDER BY tour_id ASC"
    ).fetchall()
    return [_academy_tour_row(row) for row in rows]


def get_academy_tour(tour_id: str) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM academy_tours WHERE tour_id = ?", (tour_id,)
    ).fetchone()
    return _academy_tour_row(row) if row else None


def reset_academy_tour(tour_id: str, total_steps: int = 0) -> dict:
    """Start (or restart) a guided tour at step 0."""
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_tours
                (tour_id, status, current_step, total_steps,
                 started_at, completed_at, updated_at)
            VALUES (?, 'in_progress', 0, ?, ?, NULL, ?)
            ON CONFLICT(tour_id) DO UPDATE SET
                status = 'in_progress',
                current_step = 0,
                total_steps = excluded.total_steps,
                started_at = excluded.started_at,
                completed_at = NULL,
                updated_at = excluded.updated_at
            """,
            (tour_id, max(0, int(total_steps or 0)), now, now),
        )
    result = get_academy_tour(tour_id)
    assert result is not None
    return result


def save_academy_tour(
    tour_id: str,
    status: str,
    current_step: int,
    total_steps: Optional[int] = None,
) -> dict:
    """Persist tour status/step while preserving the original start time."""
    now = _utc_now()
    existing = get_academy_tour(tour_id)
    steps = int(total_steps) if total_steps is not None else int(
        existing["total_steps"] if existing else 0
    )
    started_at = existing["started_at"] if existing and existing.get("started_at") else now
    completed_at = now if status in ("completed", "skipped") else None
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO academy_tours
                (tour_id, status, current_step, total_steps,
                 started_at, completed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(tour_id) DO UPDATE SET
                status = excluded.status,
                current_step = excluded.current_step,
                total_steps = excluded.total_steps,
                started_at = COALESCE(academy_tours.started_at, excluded.started_at),
                completed_at = excluded.completed_at,
                updated_at = excluded.updated_at
            """,
            (
                tour_id,
                status,
                max(0, int(current_step)),
                max(0, steps),
                started_at,
                completed_at,
                now,
            ),
        )
    result = get_academy_tour(tour_id)
    assert result is not None
    return result
