"""Database helpers for registered Git repositories."""

from datetime import datetime, timezone
from typing import List, Optional

from app.db.session import get_connection, transaction


def _utc_now() -> str:
    """Return the current UTC timestamp in ISO 8601 format."""
    return datetime.now(timezone.utc).isoformat()


def _row_to_dict(row) -> Optional[dict]:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def list_git_repositories() -> List[dict]:
    """List registered repositories, most recently updated first."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM git_repositories ORDER BY updated_at DESC, id DESC"
    ).fetchall()
    return [_row_to_dict(row) for row in rows]


def get_git_repository(repo_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM git_repositories WHERE id = ?", (repo_id,)
    ).fetchone()
    return _row_to_dict(row)


def get_git_repository_by_path(path: str) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM git_repositories WHERE path = ?", (path,)
    ).fetchone()
    return _row_to_dict(row)


def get_git_repository_by_slug(slug: str) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM git_repositories WHERE slug = ?", (slug,)
    ).fetchone()
    return _row_to_dict(row)


def list_git_repository_slugs() -> set:
    conn = get_connection()
    rows = conn.execute("SELECT slug FROM git_repositories").fetchall()
    return {row["slug"] for row in rows}


def list_git_repository_paths() -> set:
    conn = get_connection()
    rows = conn.execute("SELECT path FROM git_repositories").fetchall()
    return {row["path"] for row in rows}


def create_git_repository(
    name: str,
    slug: str,
    path: str,
    remote_url: str = "",
    provider: str = "github",
    default_branch: str = "",
) -> dict:
    """Insert a repository record and return it."""
    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO git_repositories
                (name, slug, path, remote_url, provider, default_branch,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (name, slug, path, remote_url, provider, default_branch, now, now),
        )
        repo_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM git_repositories WHERE id = ?", (repo_id,)
        ).fetchone()
        return _row_to_dict(row)


def update_git_repository(repo_id: int, **fields) -> Optional[dict]:
    """Update selected fields of a repository record."""
    allowed = {"name", "remote_url", "provider", "default_branch", "last_synced_at"}
    updates = []
    params = []
    for key, value in fields.items():
        if key not in allowed:
            continue
        updates.append(f"{key} = ?")
        params.append(value)
    if not updates:
        return get_git_repository(repo_id)

    updates.append("updated_at = ?")
    params.append(_utc_now())
    params.append(repo_id)
    with transaction() as conn:
        conn.execute(
            f"UPDATE git_repositories SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_git_repository(repo_id)


def delete_git_repository(repo_id: int) -> bool:
    with transaction() as conn:
        cur = conn.execute(
            "DELETE FROM git_repositories WHERE id = ?", (repo_id,)
        )
        return cur.rowcount > 0
