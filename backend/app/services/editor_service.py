"""Code editor service for registered local projects.

Safety model
------------
- Every filesystem operation is scoped to the root of a registered local
  project fetched from the ``local_projects`` table.
- Relative paths are normalised and validated: absolute paths, drive letters,
  ``..`` segments, NUL bytes and symlink escapes outside the project root are
  rejected. New path segments are checked for invalid Windows filename
  characters, trailing dots/spaces and reserved device names.
- Files are written atomically (temp file in the same directory + replace).
- Saves, creates, renames and deletes are recorded in ``editor_revisions``
  (for files) and ``guard_decisions`` (audit trail).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.db import repositories
from app.db.session import transaction

# ---------------------------------------------------------------------------
# Limits and constants
# ---------------------------------------------------------------------------

MAX_FILE_SIZE = 1_000_000          # read limit (bytes)
MAX_WRITE_SIZE = 2_000_000         # write limit (UTF-8 encoded bytes)
MAX_REVISION_CONTENT = 200_000     # characters stored in editor_revisions
MAX_TREE_ENTRIES = 500
MAX_SEARCH_RESULTS = 50
MAX_SEARCH_ENTRIES = 5_000
MAX_SEARCH_CONTENT_FILES = 1_500
MAX_SEARCH_FILE_SIZE = 500_000
MAX_SEARCH_MATCHES_PER_FILE = 20
MAX_QUERY_LENGTH = 200
MAX_PAYLOAD_SUMMARY = 300

IGNORED_NAMES = frozenset({
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    "dist",
    "build",
    ".idea",
    ".vscode",
    "coverage",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
    ".cache",
})

LANGUAGE_BY_EXTENSION: Dict[str, str] = {
    ".py": "python",
    ".pyw": "python",
    ".pyi": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".json": "json",
    ".jsonc": "json",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "css",
    ".less": "css",
    ".md": "markdown",
    ".markdown": "markdown",
    ".sql": "sql",
    ".yaml": "yaml",
    ".yml": "yaml",
}

_INVALID_FILENAME_CHARS = frozenset('<>:"|?*')
_RESERVED_DEVICE_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{i}" for i in range(1, 10)}
    | {f"LPT{i}" for i in range(1, 10)}
)
_DRIVE_LETTER_RE = re.compile(r"^[A-Za-z]:")


class EditorError(Exception):
    """A code editor operation failed with a user-facing message and status."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        code: str = "editor_error",
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.extra: Dict[str, Any] = dict(extra or {})


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _mtime_iso(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat()


def detect_language(path: str) -> str:
    """Map a filename/extension to a CodeMirror language identifier."""
    suffix = Path(path).suffix.lower()
    return LANGUAGE_BY_EXTENSION.get(suffix, "text")


def _invalid_path(message: str = "Invalid path.") -> EditorError:
    return EditorError(message, 400, "invalid_path")


def _validate_new_segment(segment: str) -> None:
    if any(ord(ch) < 32 for ch in segment):
        raise _invalid_path("Path contains invalid characters.")
    if any(ch in _INVALID_FILENAME_CHARS for ch in segment):
        raise _invalid_path(
            "Name contains characters that are not allowed: < > : \" | ? *"
        )
    if segment.endswith(".") or segment.endswith(" "):
        raise _invalid_path("Names cannot end with a dot or a space.")
    stem = segment.split(".", 1)[0].strip().upper()
    if stem in _RESERVED_DEVICE_NAMES:
        raise _invalid_path("That name is reserved by the operating system.")


def resolve_safe_path(
    root: Path,
    relative_path: str,
    *,
    allow_root: bool = False,
    validate_new: bool = False,
) -> Path:
    """Resolve a project-relative path and enforce root containment.

    Raises ``EditorError`` (400, ``invalid_path``) for empty paths (unless
    ``allow_root``), absolute paths, drive letters, ``..`` segments, NUL bytes,
    invalid new-name segments and any path that escapes ``root`` after symlink
    resolution.
    """
    if not isinstance(relative_path, str):
        raise _invalid_path("Path must be a string.")
    if "\x00" in relative_path:
        raise _invalid_path("Path contains a null byte.")
    root = root.resolve()
    raw = relative_path.replace("\\", "/")
    if raw.startswith("/") or _DRIVE_LETTER_RE.match(raw):
        raise _invalid_path("Path must be relative to the project root.")
    parts: List[str] = []
    for segment in raw.split("/"):
        if segment == "" or segment == ".":
            continue
        if segment == "..":
            raise _invalid_path("Path traversal is not allowed.")
        if validate_new:
            _validate_new_segment(segment)
        else:
            if ":" in segment or any(ord(ch) < 32 for ch in segment):
                raise _invalid_path("Path contains invalid characters.")
        parts.append(segment)
    if not parts:
        if allow_root:
            return root
        raise _invalid_path("Path is required.")
    try:
        candidate = root.joinpath(*parts).resolve(strict=False)
    except (OSError, ValueError) as exc:
        raise _invalid_path("Invalid path.") from exc
    if candidate == root:
        if not allow_root:
            raise _invalid_path("Invalid path.")
        return root
    try:
        contained = candidate.is_relative_to(root)
    except (OSError, ValueError):
        contained = False
    if not contained:
        raise _invalid_path("Path is outside the project root.")
    return candidate


def _rel_posix(root: Path, path: Path) -> str:
    return path.relative_to(root).as_posix()


def _looks_binary(data: bytes) -> bool:
    """Heuristic binary detection for editor/search text handling."""
    if b"\x00" in data[:8192]:
        return True
    sample = data[:8192]
    if not sample:
        return False
    # A high ratio of control characters (outside the harmless whitespace/set
    # ones) marks the sample as binary even when it happens to decode as
    # UTF-8 (control codes are valid UTF-8 scalar values).
    allowed_controls = {9, 10, 12, 13, 27}
    suspicious = sum(
        1 for byte in sample if (byte < 32 and byte not in allowed_controls) or byte == 127
    )
    if suspicious / len(sample) > 0.10:
        return True
    try:
        sample.decode("utf-8")
        return False
    except UnicodeDecodeError:
        pass
    # Non-UTF-8: treat as binary when replacement characters dominate the
    # sample. Legacy single-byte text (cp1252 etc.) stays text.
    decoded = sample.decode("utf-8", errors="replace")
    replacements = decoded.count("\ufffd")
    return replacements / max(len(decoded), 1) > 0.30


def _atomic_write(target: Path, data: bytes) -> None:
    temp_path = target.parent / f".elevyn_tmp_{uuid.uuid4().hex}"
    try:
        with open(temp_path, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, target)
    except OSError as exc:
        try:
            temp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise EditorError("Unable to write file.", 500, "write_failed") from exc


def _read_excerpt_and_sha(
    path: Path, max_chars: int = MAX_REVISION_CONTENT
) -> Tuple[str, str]:
    """Stream a file to hash it while keeping a bounded text excerpt."""
    digest = hashlib.sha256()
    max_bytes = max_chars * 4
    excerpt = bytearray()
    try:
        with open(path, "rb") as handle:
            while True:
                chunk = handle.read(65536)
                if not chunk:
                    break
                digest.update(chunk)
                if len(excerpt) < max_bytes:
                    excerpt.extend(chunk[: max_bytes - len(excerpt)])
    except OSError as exc:
        raise EditorError("Unable to read file.", 400, "read_error") from exc
    text = bytes(excerpt).decode("utf-8", errors="replace")[:max_chars]
    return text, digest.hexdigest()


def _file_response(
    rel_path: str,
    content: str,
    size: int,
    sha256: str,
    mtime: str,
) -> dict:
    return {
        "path": rel_path,
        "content": content,
        "language": detect_language(rel_path),
        "size": size,
        "sha256": sha256,
        "mtime": mtime,
        "truncated": False,
    }


def _insert_revision(
    conn,
    project_id: int,
    rel_path: str,
    previous_content: str,
    previous_sha256: str,
    new_sha256: str,
    action: str,
) -> None:
    conn.execute(
        """
        INSERT INTO editor_revisions
            (project_id, path, previous_content, previous_sha256, new_sha256, action, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            project_id,
            rel_path,
            previous_content[:MAX_REVISION_CONTENT],
            previous_sha256,
            new_sha256,
            action,
            _utc_now(),
        ),
    )


def _insert_guard(
    conn,
    action_type: str,
    payload_summary: str,
    payload_hash: str,
    reasons: List[str],
) -> None:
    conn.execute(
        """
        INSERT INTO guard_decisions
            (actor, action_type, tool_name, payload_summary, payload_hash,
             decision, reasons, latency_ms, created_at)
        VALUES (?, ?, ?, ?, ?, 'allow', ?, 0, ?)
        """,
        (
            "editor",
            action_type,
            "editor",
            payload_summary[:MAX_PAYLOAD_SUMMARY],
            payload_hash,
            json.dumps(reasons),
            _utc_now(),
        ),
    )


# ---------------------------------------------------------------------------
# Project resolution
# ---------------------------------------------------------------------------

def get_project_root(project_id: int) -> Tuple[dict, Path]:
    """Load a registered local project and validate its root directory."""
    project = repositories.get_local_project(project_id)
    if project is None:
        raise EditorError("Project not found.", 404, "project_not_found")
    raw_path = project.get("absolute_path") or ""
    if not raw_path:
        raise EditorError("Project folder is unavailable", 400, "project_unavailable")
    try:
        root = Path(raw_path).resolve()
    except (OSError, ValueError) as exc:
        raise EditorError(
            "Project folder is unavailable", 400, "project_unavailable"
        ) from exc
    if not root.exists() or not root.is_dir():
        raise EditorError("Project folder is unavailable", 400, "project_unavailable")
    if root.parent == root:
        raise EditorError(
            "Project root cannot be a filesystem root.", 400, "invalid_project_root"
        )
    return project, root


def list_editor_projects() -> dict:
    """List registered local projects with an honest availability flag."""
    rows = repositories.list_local_projects(limit=200)
    projects: List[dict] = []
    for row in rows:
        absolute_path = row.get("absolute_path") or ""
        available = False
        if absolute_path:
            try:
                available = Path(absolute_path).is_dir()
            except OSError:
                available = False
        projects.append({
            "id": row["id"],
            "name": row["name"],
            "absolute_path": absolute_path,
            "detected_tech": row.get("detected_tech") or [],
            "git_repository": bool(row.get("git_repository")),
            "git_branch": row.get("git_branch") or "",
            "status": row.get("status") or "active",
            "available": available,
        })
    return {"projects": projects}


# ---------------------------------------------------------------------------
# Tree listing
# ---------------------------------------------------------------------------

def list_tree(project_id: int, path: str = "") -> dict:
    """List one directory level of a project (lazy tree loading)."""
    _project, root = get_project_root(project_id)
    directory = resolve_safe_path(root, path, allow_root=True)
    if not directory.exists() or not directory.is_dir():
        raise EditorError("Folder not found.", 404, "not_found")
    rel_dir = "" if directory == root else _rel_posix(root, directory)
    raw_entries: List[Tuple[int, str, str, str, int]] = []
    try:
        with os.scandir(directory) as iterator:
            for entry in iterator:
                name = entry.name
                if name in IGNORED_NAMES:
                    continue
                try:
                    if entry.is_symlink():
                        resolved = Path(entry.path).resolve(strict=False)
                        if not resolved.is_relative_to(root) or not resolved.exists():
                            continue
                    is_dir = entry.is_dir(follow_symlinks=True)
                    is_file = entry.is_file(follow_symlinks=True)
                except OSError:
                    continue
                if not is_dir and not is_file:
                    continue
                if is_dir:
                    raw_entries.append((0, name.lower(), name, "dir", 0))
                else:
                    try:
                        size = entry.stat(follow_symlinks=True).st_size
                    except OSError:
                        size = 0
                    raw_entries.append((1, name.lower(), name, "file", size))
    except OSError as exc:
        raise EditorError("Unable to read folder.", 400, "unreadable") from exc

    raw_entries.sort(key=lambda item: (item[0], item[1], item[2]))
    truncated = len(raw_entries) > MAX_TREE_ENTRIES
    entries: List[dict] = []
    for _order, _lower, name, entry_type, size in raw_entries[:MAX_TREE_ENTRIES]:
        entry_path = f"{rel_dir}/{name}" if rel_dir else name
        item: Dict[str, Any] = {
            "name": name,
            "path": entry_path,
            "type": entry_type,
        }
        if entry_type == "file":
            item["size"] = size
        entries.append(item)
    return {
        "project_id": project_id,
        "path": rel_dir,
        "entries": entries,
        "truncated": truncated,
    }


# ---------------------------------------------------------------------------
# Read file
# ---------------------------------------------------------------------------

def read_file(project_id: int, path: str) -> dict:
    """Read a UTF-8 text file from a registered project."""
    _project, root = get_project_root(project_id)
    target = resolve_safe_path(root, path)
    if not target.exists():
        # If an existing ancestor is a file, the path traverses through a file
        # rather than a directory, which is not a valid text-file reference.
        cursor = target.parent
        while cursor != root and cursor.exists():
            if cursor.is_file():
                raise EditorError("Path is not a file.", 400, "not_a_file")
            try:
                cursor = cursor.parent
            except ValueError:
                break
        raise EditorError("File not found.", 404, "not_found")
    if not target.is_file():
        raise EditorError("Path is not a file.", 400, "not_a_file")
    try:
        size = target.stat().st_size
    except OSError as exc:
        raise EditorError("Unable to read file.", 400, "read_error") from exc
    if size > MAX_FILE_SIZE:
        raise EditorError(
            "File is too large to open in the editor (limit 1 MB).",
            413,
            "file_too_large",
        )
    try:
        raw = target.read_bytes()
    except OSError as exc:
        raise EditorError("Unable to read file.", 400, "read_error") from exc
    if len(raw) > MAX_FILE_SIZE:
        raise EditorError(
            "File is too large to open in the editor (limit 1 MB).",
            413,
            "file_too_large",
        )
    if _looks_binary(raw):
        raise EditorError(
            "Binary files cannot be edited in the text editor.",
            415,
            "binary_file",
        )
    content = raw.decode("utf-8", errors="replace")
    rel_path = _rel_posix(root, target)
    return _file_response(
        rel_path,
        content,
        len(raw),
        hashlib.sha256(raw).hexdigest(),
        _mtime_iso(target),
    )


# ---------------------------------------------------------------------------
# Write / create file
# ---------------------------------------------------------------------------

def write_file(
    project_id: int,
    path: str,
    content: str,
    expected_sha256: Optional[str] = None,
) -> dict:
    """Atomically save a file with optional optimistic-concurrency check."""
    if not isinstance(content, str):
        raise EditorError("Content must be a string.", 400, "invalid_content")
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_WRITE_SIZE:
        raise EditorError(
            "File content is too large to save (limit 2 MB).",
            413,
            "file_too_large",
        )
    _project, root = get_project_root(project_id)
    target = resolve_safe_path(root, path, validate_new=True)
    rel_path = _rel_posix(root, target)
    if target.exists() and target.is_dir():
        raise EditorError(
            "Cannot save a file over an existing folder.", 409, "is_directory"
        )
    if not target.parent.exists() or not target.parent.is_dir():
        raise EditorError(
            "Parent folder does not exist.", 404, "parent_missing"
        )

    existed = target.exists()
    previous_content = ""
    previous_sha256 = ""
    current_sha256: Optional[str] = None
    if existed:
        if not target.is_file():
            raise EditorError("Path is not a file.", 400, "not_a_file")
        previous_content, previous_sha256 = _read_excerpt_and_sha(target)
        current_sha256 = previous_sha256
        if expected_sha256 and expected_sha256 != current_sha256:
            raise EditorError(
                "File changed on disk since it was opened. Reload from disk or overwrite.",
                409,
                "conflict",
                {"current_sha256": current_sha256},
            )
    else:
        if expected_sha256:
            raise EditorError(
                "File no longer exists. It may have been deleted or moved.",
                409,
                "conflict",
                {"current_sha256": None},
            )

    _atomic_write(target, encoded)
    new_sha256 = hashlib.sha256(encoded).hexdigest()
    with transaction() as conn:
        _insert_revision(
            conn,
            project_id,
            rel_path,
            previous_content if existed else "",
            previous_sha256 if existed else "",
            new_sha256,
            "save",
        )
        _insert_guard(
            conn,
            "file_write",
            f"Saved {rel_path}",
            new_sha256,
            ["user initiated editor save"],
        )
    return _file_response(
        rel_path,
        content,
        len(encoded),
        new_sha256,
        _mtime_iso(target),
    )


def create_file(project_id: int, path: str, content: str = "") -> dict:
    """Create a new file (fails if anything already exists at the path)."""
    if not isinstance(content, str):
        raise EditorError("Content must be a string.", 400, "invalid_content")
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_WRITE_SIZE:
        raise EditorError(
            "File content is too large to save (limit 2 MB).",
            413,
            "file_too_large",
        )
    _project, root = get_project_root(project_id)
    target = resolve_safe_path(root, path, validate_new=True)
    rel_path = _rel_posix(root, target)
    if target.exists():
        raise EditorError(
            "A file or folder with that name already exists.",
            409,
            "already_exists",
        )
    if not target.parent.exists() or not target.parent.is_dir():
        raise EditorError(
            "Parent folder does not exist.", 404, "parent_missing"
        )

    _atomic_write(target, encoded)
    new_sha256 = hashlib.sha256(encoded).hexdigest()
    with transaction() as conn:
        _insert_revision(
            conn,
            project_id,
            rel_path,
            "",
            "",
            new_sha256,
            "create",
        )
        _insert_guard(
            conn,
            "file_write",
            f"Created {rel_path}",
            new_sha256,
            ["user initiated editor create"],
        )
    return _file_response(
        rel_path,
        content,
        len(encoded),
        new_sha256,
        _mtime_iso(target),
    )


def create_folder(project_id: int, path: str) -> dict:
    """Create a new folder inside a registered project."""
    _project, root = get_project_root(project_id)
    target = resolve_safe_path(root, path, validate_new=True)
    rel_path = _rel_posix(root, target)
    if target.exists():
        raise EditorError(
            "A file or folder with that name already exists.",
            409,
            "already_exists",
        )
    if not target.parent.exists() or not target.parent.is_dir():
        raise EditorError(
            "Parent folder does not exist.", 404, "parent_missing"
        )
    try:
        target.mkdir()
    except FileExistsError as exc:
        raise EditorError(
            "A file or folder with that name already exists.",
            409,
            "already_exists",
        ) from exc
    except FileNotFoundError as exc:
        raise EditorError(
            "Parent folder does not exist.", 404, "parent_missing"
        ) from exc
    except OSError as exc:
        raise EditorError("Unable to create folder.", 500, "write_failed") from exc
    payload_hash = hashlib.sha256(rel_path.encode("utf-8")).hexdigest()
    with transaction() as conn:
        _insert_guard(
            conn,
            "file_write",
            f"Created folder {rel_path}",
            payload_hash,
            ["user initiated editor create folder"],
        )
    return {"path": rel_path, "type": "dir"}


# ---------------------------------------------------------------------------
# Rename / delete
# ---------------------------------------------------------------------------

def rename_path(project_id: int, from_path: str, to_path: str) -> dict:
    """Rename a file or folder inside the project root."""
    _project, root = get_project_root(project_id)
    source = resolve_safe_path(root, from_path)
    destination = resolve_safe_path(root, to_path, validate_new=True)
    rel_from = _rel_posix(root, source)
    rel_to = _rel_posix(root, destination)
    if not source.exists():
        raise EditorError("Source path not found.", 404, "not_found")
    is_dir = source.is_dir()
    same_path = destination == source
    case_only_rename = same_path and source.name != destination.name
    if same_path and not case_only_rename:
        raise EditorError(
            "Source and destination are the same.", 400, "invalid_path"
        )
    if is_dir and not case_only_rename and (
        destination == source or destination.is_relative_to(source)
    ):
        raise EditorError(
            "Cannot move a folder into itself.", 400, "invalid_path"
        )
    if not destination.parent.exists() or not destination.parent.is_dir():
        raise EditorError(
            "Parent folder does not exist.", 404, "parent_missing"
        )
    if not case_only_rename and destination.exists():
        raise EditorError(
            "A file or folder with that name already exists.",
            409,
            "already_exists",
        )

    file_excerpt = ""
    file_sha256 = ""
    if not is_dir:
        file_excerpt, file_sha256 = _read_excerpt_and_sha(source)
    try:
        source.rename(destination)
    except FileExistsError as exc:
        raise EditorError(
            "A file or folder with that name already exists.",
            409,
            "already_exists",
        ) from exc
    except OSError as exc:
        raise EditorError("Unable to rename path.", 400, "rename_failed") from exc

    payload_hash = file_sha256 or hashlib.sha256(
        f"{rel_from}->{rel_to}".encode("utf-8")
    ).hexdigest()
    with transaction() as conn:
        if not is_dir:
            _insert_revision(
                conn,
                project_id,
                rel_to,
                file_excerpt,
                file_sha256,
                file_sha256,
                "rename",
            )
        _insert_guard(
            conn,
            "file_write",
            f"Renamed {rel_from} to {rel_to}",
            payload_hash,
            ["user initiated editor rename"],
        )
    return {"from": rel_from, "to": rel_to, "type": "dir" if is_dir else "file"}


def delete_path(project_id: int, path: str) -> dict:
    """Delete a file or an empty folder inside the project root."""
    _project, root = get_project_root(project_id)
    target = resolve_safe_path(root, path)
    if target == root:
        raise EditorError(
            "The project root cannot be deleted.", 400, "invalid_path"
        )
    if not target.exists():
        raise EditorError("Path not found.", 404, "not_found")
    rel_path = _rel_posix(root, target)
    if target.is_dir():
        try:
            next(target.iterdir())
        except StopIteration:
            empty = True
        except OSError as exc:
            raise EditorError("Unable to read folder.", 400, "read_error") from exc
        else:
            empty = False
        if not empty:
            raise EditorError(
                "Only empty folders can be deleted.", 409, "directory_not_empty"
            )
        try:
            target.rmdir()
        except OSError as exc:
            raise EditorError("Unable to delete folder.", 400, "delete_failed") from exc
        payload_hash = hashlib.sha256(rel_path.encode("utf-8")).hexdigest()
        with transaction() as conn:
            _insert_guard(
                conn,
                "file_delete",
                f"Deleted folder {rel_path}",
                payload_hash,
                ["user initiated editor delete"],
            )
        return {"deleted": True, "path": rel_path, "type": "dir"}

    if not target.is_file():
        raise EditorError("Path is not a file.", 400, "not_a_file")
    excerpt, previous_sha256 = _read_excerpt_and_sha(target)
    try:
        target.unlink()
    except OSError as exc:
        raise EditorError("Unable to delete file.", 400, "delete_failed") from exc
    with transaction() as conn:
        _insert_revision(
            conn,
            project_id,
            rel_path,
            excerpt,
            previous_sha256,
            "",
            "delete",
        )
        _insert_guard(
            conn,
            "file_delete",
            f"Deleted {rel_path}",
            previous_sha256,
            ["user initiated editor delete"],
        )
    return {"deleted": True, "path": rel_path, "type": "file"}


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------

def search_project(
    project_id: int,
    query: str,
    search_content: bool = False,
    limit: int = 50,
) -> dict:
    """Search filenames (and optionally text content) inside a project."""
    _project, root = get_project_root(project_id)
    if not isinstance(query, str) or not query.strip():
        raise EditorError("Search query is required.", 400, "invalid_query")
    cleaned = query.strip()
    if len(cleaned) > MAX_QUERY_LENGTH:
        raise EditorError(
            f"Search query is too long (maximum {MAX_QUERY_LENGTH} characters).",
            400,
            "invalid_query",
        )
    try:
        result_limit = max(1, min(int(limit), MAX_SEARCH_RESULTS))
    except (TypeError, ValueError):
        result_limit = MAX_SEARCH_RESULTS
    needle = cleaned.lower()
    results: List[dict] = []
    truncated = False
    walked = 0
    content_files = 0
    content_capped = False
    stop = False

    for dirpath, dirnames, filenames in os.walk(
        root, topdown=True, followlinks=False, onerror=lambda _err: None
    ):
        current = Path(dirpath)
        kept_dirs: List[str] = []
        for dirname in sorted(dirnames):
            if dirname in IGNORED_NAMES:
                continue
            candidate_dir = current / dirname
            try:
                if candidate_dir.is_symlink():
                    # Never follow symlinked directories (avoids escapes/loops).
                    continue
            except OSError:
                continue
            kept_dirs.append(dirname)
        dirnames[:] = kept_dirs

        for filename in sorted(filenames):
            if filename in IGNORED_NAMES:
                continue
            walked += 1
            if walked > MAX_SEARCH_ENTRIES:
                truncated = True
                stop = True
                break
            file_path = current / filename
            try:
                if file_path.is_symlink():
                    resolved = file_path.resolve(strict=False)
                    if not resolved.is_relative_to(root) or not resolved.is_file():
                        continue
                elif not file_path.is_file():
                    continue
                file_size = file_path.stat().st_size
            except OSError:
                continue
            rel_path = file_path.relative_to(root).as_posix()
            if needle in filename.lower():
                results.append({
                    "path": rel_path,
                    "line": None,
                    "preview": "",
                    "match": "name",
                })
                if len(results) >= result_limit:
                    truncated = True
                    stop = True
                    break
            if not search_content:
                continue
            if len(results) >= result_limit:
                truncated = True
                stop = True
                break
            if content_capped:
                continue
            if content_files >= MAX_SEARCH_CONTENT_FILES:
                content_capped = True
                truncated = True
                continue
            if file_size > MAX_SEARCH_FILE_SIZE or file_size == 0:
                continue
            content_files += 1
            try:
                raw = file_path.read_bytes()
            except OSError:
                continue
            if len(raw) > MAX_SEARCH_FILE_SIZE or _looks_binary(raw):
                continue
            text = raw.decode("utf-8", errors="replace")
            matches_in_file = 0
            for line_number, line in enumerate(text.splitlines(), start=1):
                if needle not in line.lower():
                    continue
                preview = line.strip()
                if len(preview) > 200:
                    preview = preview[:200] + "…"
                results.append({
                    "path": rel_path,
                    "line": line_number,
                    "preview": preview,
                    "match": "content",
                })
                matches_in_file += 1
                if len(results) >= result_limit:
                    truncated = True
                    stop = True
                    break
                if matches_in_file >= MAX_SEARCH_MATCHES_PER_FILE:
                    break
            if stop:
                break
        if stop:
            break

    return {"results": results, "truncated": truncated}


# ---------------------------------------------------------------------------
# Revisions
# ---------------------------------------------------------------------------

def list_revisions(
    project_id: int, path: Optional[str] = None, limit: int = 20
) -> dict:
    """List revision metadata for a project (optionally one path)."""
    get_project_root(project_id)
    try:
        bounded_limit = max(1, min(int(limit), 100))
    except (TypeError, ValueError):
        bounded_limit = 20
    from app.db.session import get_connection

    conn = get_connection()
    normalized_path: Optional[str] = None
    if path is not None and path != "":
        normalized_path = path.replace("\\", "/")
    if normalized_path is not None:
        rows = conn.execute(
            """
            SELECT id, project_id, path, action, previous_sha256, new_sha256, created_at
            FROM editor_revisions
            WHERE project_id = ? AND path = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (project_id, normalized_path, bounded_limit),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT id, project_id, path, action, previous_sha256, new_sha256, created_at
            FROM editor_revisions
            WHERE project_id = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (project_id, bounded_limit),
        ).fetchall()
    revisions = [dict(row) for row in rows]
    return {"revisions": revisions}
