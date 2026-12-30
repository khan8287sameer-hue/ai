"""Tests for the Code Editor service and API (isolated temp DB + folders).

Covers project-root containment, path traversal / symlink escape protection,
tree listing, reading/writing files, conflict detection, create/rename/delete,
search, revisions/audit rows and the FastAPI endpoints.
"""

import hashlib
import json
import os
import shutil
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import initialize_database
from app.db.session import close_connection, get_connection
from app.services import editor_service
from app.services.editor_service import EditorError


# ---------------------------------------------------------------------------
# Fixtures and helpers
# ---------------------------------------------------------------------------

@pytest.fixture()
def editor_env(tmp_path, monkeypatch):
    """Isolated SQLite DB plus a registered project folder in tmp_path."""
    db_path = tmp_path / "editor_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    project_dir = tmp_path / "project"
    project_dir.mkdir()
    project = repositories.create_local_project("Editor Demo", str(project_dir))
    env = SimpleNamespace(
        tmp_path=tmp_path,
        project_dir=project_dir,
        project_id=project["id"],
    )
    yield env
    close_connection()


@pytest.fixture()
def client(editor_env):
    # Import main lazily so its import-time initialize_database() runs against
    # the temporary test DB selected by the fixture, never the live DB.
    from main import app

    with TestClient(app) as test_client:
        yield test_client


def _write_files(base: Path, files: dict) -> None:
    for rel, content in files.items():
        target = base / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, bytes):
            target.write_bytes(content)
        else:
            # Write as UTF-8 bytes so sizes are deterministic on platforms
            # (such as Windows) that translate newlines in text mode.
            target.write_bytes(content.encode("utf-8"))


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _expect_error(func, status_code: int, code: str) -> EditorError:
    with pytest.raises(EditorError) as exc_info:
        func()
    error = exc_info.value
    assert error.status_code == status_code, (error.status_code, error.message)
    assert error.code == code, (error.code, error.message)
    return error


def _revision_rows(project_id: int, path: str | None = None) -> list:
    conn = get_connection()
    if path is None:
        rows = conn.execute(
            "SELECT * FROM editor_revisions WHERE project_id = ? ORDER BY id",
            (project_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM editor_revisions WHERE project_id = ? AND path = ? ORDER BY id",
            (project_id, path),
        ).fetchall()
    return [dict(row) for row in rows]


def _guard_rows(action_type: str | None = None) -> list:
    conn = get_connection()
    if action_type is None:
        rows = conn.execute("SELECT * FROM guard_decisions ORDER BY id").fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM guard_decisions WHERE action_type = ? ORDER BY id",
            (action_type,),
        ).fetchall()
    return [dict(row) for row in rows]


# ---------------------------------------------------------------------------
# Tree listing
# ---------------------------------------------------------------------------

def test_list_tree_nested_and_hides_ignored(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir
    _write_files(root, {
        "README.md": "hello\n",
        "src/app.py": "print('app')\n",
        "src/main.py": "print('main')\n",
        "src/components/Button.tsx": "export const B = 1;\n",
        ".git/config": "[core]\n",
        "node_modules/pkg/index.js": "x\n",
        "__pycache__/app.cpython-312.pyc": "x\n",
        ".venv/pyvenv.cfg": "x\n",
        "dist/bundle.js": "x\n",
        "build/out.txt": "x\n",
        ".next/cache.json": "{}\n",
        "coverage/lcov.info": "x\n",
        ".pytest_cache/README.md": "x\n",
    })

    tree = editor_service.list_tree(pid)
    assert tree["project_id"] == pid
    assert tree["path"] == ""
    assert tree["truncated"] is False
    names = [entry["name"] for entry in tree["entries"]]
    assert names == ["src", "README.md"]
    assert tree["entries"][0]["type"] == "dir"
    assert tree["entries"][0]["path"] == "src"
    readme = tree["entries"][1]
    assert readme == {
        "name": "README.md",
        "path": "README.md",
        "type": "file",
        "size": len("hello\n".encode("utf-8")),
    }

    nested = editor_service.list_tree(pid, "src")
    assert nested["path"] == "src"
    assert [(e["name"], e["type"], e["path"]) for e in nested["entries"]] == [
        ("components", "dir", "src/components"),
        ("app.py", "file", "src/app.py"),
        ("main.py", "file", "src/main.py"),
    ]

    deep = editor_service.list_tree(pid, "src/components")
    assert [e["path"] for e in deep["entries"]] == ["src/components/Button.tsx"]

    _expect_error(
        lambda: editor_service.list_tree(pid, "src/components/Button.tsx"),
        404,
        "not_found",
    )
    _expect_error(
        lambda: editor_service.list_tree(pid, "does-not-exist"), 404, "not_found"
    )
    _expect_error(lambda: editor_service.list_tree(pid, "../"), 400, "invalid_path")
    _expect_error(
        lambda: editor_service.list_tree(pid, "src/../../"), 400, "invalid_path"
    )


def test_list_tree_truncates(editor_env, monkeypatch):
    monkeypatch.setattr(editor_service, "MAX_TREE_ENTRIES", 3)
    _write_files(editor_env.project_dir, {f"f{i}.txt": "x" for i in range(5)})
    tree = editor_service.list_tree(editor_env.project_id)
    assert len(tree["entries"]) == 3
    assert tree["truncated"] is True


# ---------------------------------------------------------------------------
# Reading files
# ---------------------------------------------------------------------------

def test_read_file_metadata_language_sha_mtime(editor_env):
    pid = editor_env.project_id
    _write_files(editor_env.project_dir, {
        "app.py": "print('hi')\n",
        "web.tsx": "export const x = 1;\n",
        "data.json": "{\"a\": 1}\n",
        "notes.md": "# Notes\n",
        "style.css": "body { color: red; }\n",
        "query.sql": "SELECT 1;\n",
        "conf.yaml": "a: 1\n",
        "page.html": "<p>hi</p>\n",
        "readme.xyz": "unknown\n",
    })

    expected_languages = {
        "app.py": "python",
        "web.tsx": "typescript",
        "data.json": "json",
        "notes.md": "markdown",
        "style.css": "css",
        "query.sql": "sql",
        "conf.yaml": "yaml",
        "page.html": "html",
        "readme.xyz": "text",
    }
    for rel, language in expected_languages.items():
        result = editor_service.read_file(pid, rel)
        raw = (editor_env.project_dir / rel).read_bytes()
        assert result["path"] == rel
        assert result["language"] == language
        assert result["size"] == len(raw)
        assert result["sha256"] == _sha(raw)
        assert result["truncated"] is False
        assert datetime.fromisoformat(result["mtime"]).tzinfo is not None
        assert result["content"] == raw.decode("utf-8")

    assert editor_service.detect_language("module.JS") == "javascript"
    assert editor_service.detect_language("no_extension") == "text"

    _expect_error(
        lambda: editor_service.read_file(pid, "missing.py"), 404, "not_found"
    )
    _expect_error(
        lambda: editor_service.read_file(pid, "app.py/child"), 400, "not_a_file"
    )


def test_read_file_rejects_binary_and_large(editor_env, monkeypatch):
    pid = editor_env.project_id
    root = editor_env.project_dir
    _write_files(root, {
        "binary.dat": b"abc\x00def",
        "weird.dat": b"\x01\x02\x03\x04\x05\x06\x07\x08" * 10,
        "legacy.txt": "café".encode("cp1252"),
        "big.txt": "x" * 64,
    })

    error = _expect_error(
        lambda: editor_service.read_file(pid, "binary.dat"), 415, "binary_file"
    )
    assert error.message == "Binary files cannot be edited in the text editor."
    _expect_error(
        lambda: editor_service.read_file(pid, "weird.dat"), 415, "binary_file"
    )

    legacy = editor_service.read_file(pid, "legacy.txt")
    assert "\ufffd" in legacy["content"]

    monkeypatch.setattr(editor_service, "MAX_FILE_SIZE", 16)
    error = _expect_error(
        lambda: editor_service.read_file(pid, "big.txt"), 413, "file_too_large"
    )
    assert error.message


# ---------------------------------------------------------------------------
# Writing files, revisions, audit, conflicts
# ---------------------------------------------------------------------------

def test_write_file_create_update_and_audit(editor_env, monkeypatch):
    pid = editor_env.project_id
    root = editor_env.project_dir
    (root / "src").mkdir()

    created = editor_service.write_file(pid, "src/new.py", "print('hi')\n")
    assert created["path"] == "src/new.py"
    assert created["language"] == "python"
    assert created["content"] == "print('hi')\n"
    assert created["sha256"] == _sha(b"print('hi')\n")
    assert (root / "src/new.py").read_text(encoding="utf-8") == "print('hi')\n"

    revisions = _revision_rows(pid)
    assert len(revisions) == 1
    assert revisions[0]["action"] == "save"
    assert revisions[0]["path"] == "src/new.py"
    assert revisions[0]["previous_content"] == ""
    assert revisions[0]["previous_sha256"] == ""
    assert revisions[0]["new_sha256"] == created["sha256"]
    assert datetime.fromisoformat(revisions[0]["created_at"]).tzinfo is not None

    guard = _guard_rows("file_write")
    assert len(guard) == 1
    assert guard[0]["actor"] == "editor"
    assert guard[0]["tool_name"] == "editor"
    assert guard[0]["decision"] == "allow"
    assert guard[0]["payload_hash"] == created["sha256"]
    assert guard[0]["payload_summary"] == "Saved src/new.py"
    assert json.loads(guard[0]["reasons"]) == ["user initiated editor save"]

    updated = editor_service.write_file(
        pid,
        "src/new.py",
        "print('bye')\n",
        expected_sha256=created["sha256"],
    )
    assert updated["content"] == "print('bye')\n"
    assert updated["sha256"] == _sha(b"print('bye')\n")
    assert updated["sha256"] != created["sha256"]
    assert (root / "src/new.py").read_text(encoding="utf-8") == "print('bye')\n"

    revisions = _revision_rows(pid)
    assert len(revisions) == 2
    assert revisions[1]["previous_content"] == "print('hi')\n"
    assert revisions[1]["previous_sha256"] == created["sha256"]
    assert revisions[1]["new_sha256"] == updated["sha256"]
    assert len(_guard_rows("file_write")) == 2

    # No temporary files left behind.
    assert [p.name for p in (root / "src").iterdir()] == ["new.py"]

    _expect_error(
        lambda: editor_service.write_file(pid, "src", "nope"), 409, "is_directory"
    )
    _expect_error(
        lambda: editor_service.write_file(pid, "missing/child.txt", "x"),
        404,
        "parent_missing",
    )
    _expect_error(
        lambda: editor_service.write_file(pid, "src/new.py", 123),  # type: ignore[arg-type]
        400,
        "invalid_content",
    )

    monkeypatch.setattr(editor_service, "MAX_WRITE_SIZE", 5)
    _expect_error(
        lambda: editor_service.write_file(pid, "src/new.py", "123456"),
        413,
        "file_too_large",
    )


def test_write_file_conflict_detection(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir

    first = editor_service.create_file(pid, "notes.txt", "one\n")
    error = _expect_error(
        lambda: editor_service.write_file(
            pid, "notes.txt", "two\n", expected_sha256="0" * 64
        ),
        409,
        "conflict",
    )
    assert error.extra["current_sha256"] == first["sha256"]
    assert (root / "notes.txt").read_text(encoding="utf-8") == "one\n"

    second = editor_service.write_file(
        pid, "notes.txt", "two\n", expected_sha256=first["sha256"]
    )
    assert second["sha256"] == _sha(b"two\n")

    # File removed externally: a stale expected hash is a conflict.
    (root / "notes.txt").unlink()
    error = _expect_error(
        lambda: editor_service.write_file(
            pid, "notes.txt", "three\n", expected_sha256=second["sha256"]
        ),
        409,
        "conflict",
    )
    assert "no longer exists" in error.message.lower()
    assert error.extra["current_sha256"] is None
    assert not (root / "notes.txt").exists()

    # Overwrite without expected hash recreates the missing file.
    third = editor_service.write_file(pid, "notes.txt", "three\n")
    assert third["content"] == "three\n"
    assert (root / "notes.txt").read_text(encoding="utf-8") == "three\n"


# ---------------------------------------------------------------------------
# Path safety
# ---------------------------------------------------------------------------

def test_path_traversal_and_invalid_paths(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir
    outside = editor_env.tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")

    bad_paths = [
        "../outside.txt",
        "..\\outside.txt",
        "src/../../outside.txt",
        "/etc/passwd",
        "\\Windows\\win.ini",
        "C:\\Windows\\win.ini",
        "C:outside.txt",
        "a\x00b.txt",
        "",
        ".",
    ]
    for bad in bad_paths:
        _expect_error(lambda b=bad: editor_service.read_file(pid, b), 400, "invalid_path")
        _expect_error(
            lambda b=bad: editor_service.write_file(pid, b, "hacked"), 400, "invalid_path"
        )

    assert editor_service.resolve_safe_path(root, "", allow_root=True) == root.resolve()
    assert outside.read_text(encoding="utf-8") == "secret"
    assert not (editor_env.tmp_path / "hacked").exists()
    assert list(root.iterdir()) == []

    # Invalid new file/folder names.
    invalid_names = [
        "bad<name.txt",
        "bad>name.txt",
        "bad:name.txt",
        "bad\"name.txt",
        "bad|name.txt",
        "bad?name.txt",
        "bad*name.txt",
        "trailing.",
        "trailing ",
        "CON",
        "con.txt",
        "NUL",
        "COM1",
        "lpt9.log",
        "sub/CON.txt",
    ]
    for name in invalid_names:
        _expect_error(
            lambda n=name: editor_service.create_file(pid, n, "x"), 400, "invalid_path"
        )
        _expect_error(
            lambda n=name: editor_service.create_folder(pid, n), 400, "invalid_path"
        )

    # Dotfiles are allowed.
    created = editor_service.create_file(pid, ".env", "A=1\n")
    assert created["path"] == ".env"
    assert editor_service.read_file(pid, ".env")["content"] == "A=1\n"
    names = {e["name"] for e in editor_service.list_tree(pid)["entries"]}
    assert ".env" in names

    # Rename also validates the destination name.
    _expect_error(
        lambda: editor_service.rename_path(pid, ".env", "bad|name.txt"),
        400,
        "invalid_path",
    )


def test_symlink_escape_is_rejected(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir
    outside_dir = editor_env.tmp_path / "outside_dir"
    outside_dir.mkdir()
    secret = outside_dir / "secret.txt"
    secret.write_text("top secret hello", encoding="utf-8")

    try:
        os.symlink(outside_dir, root / "link", target_is_directory=True)
        os.symlink(secret, root / "leak.txt")
    except (OSError, NotImplementedError, PermissionError):
        pytest.skip("Symlinks are not available in this environment")

    tree = editor_service.list_tree(pid)
    assert "link" not in {e["name"] for e in tree["entries"]}
    assert "leak.txt" not in {e["name"] for e in tree["entries"]}

    _expect_error(
        lambda: editor_service.read_file(pid, "link/secret.txt"),
        400,
        "invalid_path",
    )
    _expect_error(
        lambda: editor_service.read_file(pid, "leak.txt"), 400, "invalid_path"
    )
    _expect_error(
        lambda: editor_service.write_file(pid, "link/hacked.txt", "x"),
        400,
        "invalid_path",
    )
    assert not (outside_dir / "hacked.txt").exists()
    _expect_error(
        lambda: editor_service.delete_path(pid, "link/secret.txt"),
        400,
        "invalid_path",
    )
    assert secret.exists()

    results = editor_service.search_project(pid, "secret", search_content=True)
    assert results["results"] == []


# ---------------------------------------------------------------------------
# Create / rename / delete
# ---------------------------------------------------------------------------

def test_create_file_and_folder(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir

    folder = editor_service.create_folder(pid, "src")
    assert folder == {"path": "src", "type": "dir"}
    assert (root / "src").is_dir()
    _expect_error(
        lambda: editor_service.create_folder(pid, "src"), 409, "already_exists"
    )
    _expect_error(
        lambda: editor_service.create_folder(pid, "missing/sub"),
        404,
        "parent_missing",
    )

    created = editor_service.create_file(pid, "src/app.py", "x = 1\n")
    assert created["path"] == "src/app.py"
    assert created["content"] == "x = 1\n"
    assert created["language"] == "python"
    assert created["sha256"] == _sha(b"x = 1\n")
    assert (root / "src/app.py").read_text(encoding="utf-8") == "x = 1\n"

    revisions = _revision_rows(pid)
    assert len(revisions) == 1
    assert revisions[0]["action"] == "create"
    assert revisions[0]["path"] == "src/app.py"
    assert revisions[0]["new_sha256"] == created["sha256"]
    guard = _guard_rows("file_write")
    # One row for the folder creation and one for the file creation.
    assert len(guard) == 2
    assert guard[0]["payload_summary"] == "Created folder src"
    assert guard[1]["payload_summary"] == "Created src/app.py"
    assert json.loads(guard[1]["reasons"]) == ["user initiated editor create"]

    _expect_error(
        lambda: editor_service.create_file(pid, "src/app.py", "y"),
        409,
        "already_exists",
    )
    _expect_error(
        lambda: editor_service.create_file(pid, "src", "y"), 409, "already_exists"
    )
    _expect_error(
        lambda: editor_service.create_file(pid, "nope/file.py", "y"),
        404,
        "parent_missing",
    )


def test_rename_file_folder_and_conflicts(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir

    editor_service.create_folder(pid, "src")
    editor_service.create_file(pid, "src/app.py", "x = 1\n")

    renamed = editor_service.rename_path(pid, "src/app.py", "src/main.py")
    assert renamed == {"from": "src/app.py", "to": "src/main.py", "type": "file"}
    assert not (root / "src/app.py").exists()
    assert (root / "src/main.py").read_text(encoding="utf-8") == "x = 1\n"

    revisions = _revision_rows(pid, "src/main.py")
    actions = [row["action"] for row in revisions]
    assert actions == ["rename"]
    assert revisions[0]["previous_content"] == "x = 1\n"
    assert revisions[0]["previous_sha256"] == _sha(b"x = 1\n")
    assert revisions[0]["new_sha256"] == _sha(b"x = 1\n")

    editor_service.create_file(pid, "src/other.py", "y = 2\n")
    _expect_error(
        lambda: editor_service.rename_path(pid, "src/main.py", "src/other.py"),
        409,
        "already_exists",
    )
    _expect_error(
        lambda: editor_service.rename_path(pid, "src/missing.py", "src/x.py"),
        404,
        "not_found",
    )
    _expect_error(
        lambda: editor_service.rename_path(pid, "src/main.py", "nope/main.py"),
        404,
        "parent_missing",
    )
    _expect_error(
        lambda: editor_service.rename_path(pid, "src", "src/inner"),
        400,
        "invalid_path",
    )
    _expect_error(
        lambda: editor_service.rename_path(pid, "src/main.py", "src/main.py"),
        400,
        "invalid_path",
    )
    _expect_error(
        lambda: editor_service.rename_path(pid, "", "src/root"),
        400,
        "invalid_path",
    )

    renamed_dir = editor_service.rename_path(pid, "src", "lib")
    assert renamed_dir == {"from": "src", "to": "lib", "type": "dir"}
    assert not (root / "src").exists()
    assert (root / "lib/main.py").read_text(encoding="utf-8") == "x = 1\n"
    assert (root / "lib/other.py").exists()

    guard = _guard_rows("file_write")
    assert any(row["payload_summary"] == "Renamed src/app.py to src/main.py" for row in guard)
    assert any(row["payload_summary"] == "Renamed src to lib" for row in guard)


def test_delete_file_folder_and_root_protection(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir

    editor_service.create_folder(pid, "empty")
    deleted_folder = editor_service.delete_path(pid, "empty")
    assert deleted_folder == {"deleted": True, "path": "empty", "type": "dir"}
    assert not (root / "empty").exists()

    editor_service.create_folder(pid, "full")
    editor_service.create_file(pid, "full/a.txt", "hello\n")

    _expect_error(
        lambda: editor_service.delete_path(pid, "full"), 409, "directory_not_empty"
    )
    assert (root / "full/a.txt").exists()

    deleted_file = editor_service.delete_path(pid, "full/a.txt")
    assert deleted_file == {"deleted": True, "path": "full/a.txt", "type": "file"}
    assert not (root / "full/a.txt").exists()

    revisions = _revision_rows(pid, "full/a.txt")
    assert [row["action"] for row in revisions] == ["create", "delete"]
    assert revisions[-1]["previous_content"] == "hello\n"
    assert revisions[-1]["previous_sha256"] == _sha(b"hello\n")
    assert revisions[-1]["new_sha256"] == ""

    guard = _guard_rows("file_delete")
    summaries = [row["payload_summary"] for row in guard]
    assert "Deleted folder empty" in summaries
    assert "Deleted full/a.txt" in summaries
    file_guard = next(row for row in guard if row["payload_summary"] == "Deleted full/a.txt")
    assert file_guard["payload_hash"] == _sha(b"hello\n")
    assert file_guard["actor"] == "editor"
    assert file_guard["decision"] == "allow"
    assert json.loads(file_guard["reasons"]) == ["user initiated editor delete"]

    assert editor_service.delete_path(pid, "full")["type"] == "dir"
    _expect_error(lambda: editor_service.delete_path(pid, "full"), 404, "not_found")

    for root_path in ("", ".", "/", "\\", "..", "a/.."):
        _expect_error(
            lambda p=root_path: editor_service.delete_path(pid, p),
            400,
            "invalid_path",
        )
    assert root.exists() and root.is_dir()


# ---------------------------------------------------------------------------
# Search and revisions
# ---------------------------------------------------------------------------

def test_search_filenames_and_content(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir
    _write_files(root, {
        "src/app.py": "def hello():\n    return 'world'\n",
        "src/helper.py": "x = 1\n",
        "docs/readme.md": "# Docs\nhello from docs\n",
        "binary.bin": b"\x00hello\x00world",
        ".git/config": "hello ignored\n",
        "node_modules/pkg/index.js": "hello node_modules\n",
    })

    by_name = editor_service.search_project(pid, "APP")
    assert by_name["truncated"] is False
    assert {"path": "src/app.py", "line": None, "preview": "", "match": "name"} in by_name["results"]

    by_name_only = editor_service.search_project(pid, "hello")
    assert by_name_only["results"] == []

    by_content = editor_service.search_project(pid, "hello", search_content=True)
    paths = {(item["path"], item["line"], item["match"]) for item in by_content["results"]}
    assert ("src/app.py", 1, "content") in paths
    assert ("docs/readme.md", 2, "content") in paths
    assert all(item["path"] not in (".git/config", "node_modules/pkg/index.js", "binary.bin")
               for item in by_content["results"])
    app_match = next(item for item in by_content["results"] if item["path"] == "src/app.py")
    assert app_match["preview"] == "def hello():"

    case_insensitive = editor_service.search_project(pid, "HELLO", search_content=True)
    assert len(case_insensitive["results"]) >= 2

    limited = editor_service.search_project(pid, "py", search_content=False, limit=1)
    assert len(limited["results"]) == 1
    assert limited["truncated"] is True

    empty = editor_service.search_project(pid, "zzz-no-match")
    assert empty == {"results": [], "truncated": False}

    _expect_error(lambda: editor_service.search_project(pid, ""), 400, "invalid_query")
    _expect_error(
        lambda: editor_service.search_project(pid, "   "), 400, "invalid_query"
    )
    _expect_error(
        lambda: editor_service.search_project(pid, "x" * 201), 400, "invalid_query"
    )


def test_list_revisions(editor_env):
    pid = editor_env.project_id
    created = editor_service.create_file(pid, "a.txt", "v1\n")
    editor_service.write_file(pid, "a.txt", "v2\n", expected_sha256=created["sha256"])
    editor_service.rename_path(pid, "a.txt", "b.txt")
    editor_service.delete_path(pid, "b.txt")

    listed = editor_service.list_revisions(pid)
    revisions = listed["revisions"]
    assert [row["action"] for row in revisions] == ["delete", "rename", "save", "create"]
    assert all("previous_content" not in row for row in revisions)
    assert all(datetime.fromisoformat(row["created_at"]).tzinfo is not None for row in revisions)

    limited = editor_service.list_revisions(pid, limit=2)["revisions"]
    assert len(limited) == 2

    only_b = editor_service.list_revisions(pid, path="b.txt")["revisions"]
    assert [row["action"] for row in only_b] == ["delete", "rename"]

    only_a = editor_service.list_revisions(pid, path="a.txt")["revisions"]
    assert [row["action"] for row in only_a] == ["save", "create"]


# ---------------------------------------------------------------------------
# Project availability
# ---------------------------------------------------------------------------

def test_project_missing_unavailable_and_root_guard(editor_env):
    pid = editor_env.project_id
    root = editor_env.project_dir

    _expect_error(lambda: editor_service.get_project_root(99999), 404, "project_not_found")
    _expect_error(
        lambda: editor_service.list_tree(99999, ""), 404, "project_not_found"
    )

    root_anchor = Path(editor_env.tmp_path.anchor)
    if root_anchor.parent == root_anchor:
        root_project = repositories.create_local_project(
            "Filesystem Root", str(root_anchor)
        )
        error = _expect_error(
            lambda: editor_service.get_project_root(root_project["id"]),
            400,
            "invalid_project_root",
        )
        assert error.message == "Project root cannot be a filesystem root."

    ghost = repositories.create_local_project(
        "Ghost", str(editor_env.tmp_path / "does-not-exist")
    )
    error = _expect_error(
        lambda: editor_service.get_project_root(ghost["id"]), 400, "project_unavailable"
    )
    assert error.message == "Project folder is unavailable"

    listed = editor_service.list_editor_projects()["projects"]
    by_id = {row["id"]: row for row in listed}
    assert by_id[pid]["available"] is True
    assert by_id[pid]["name"] == "Editor Demo"
    assert by_id[pid]["git_repository"] is False
    assert by_id[ghost["id"]]["available"] is False

    # Remove the registered folder after registration: honest failure.
    shutil.rmtree(root)
    assert not root.exists()
    error = _expect_error(
        lambda: editor_service.list_tree(pid, ""), 400, "project_unavailable"
    )
    assert error.message == "Project folder is unavailable"
    listed = editor_service.list_editor_projects()["projects"]
    assert {row["id"]: row for row in listed}[pid]["available"] is False


# ---------------------------------------------------------------------------
# API endpoints
# ---------------------------------------------------------------------------

def test_api_editor_flow(client, editor_env):
    pid = editor_env.project_id

    projects = client.get("/api/editor/projects")
    assert projects.status_code == 200, projects.text
    body = projects.json()
    assert "projects" in body
    project = next(p for p in body["projects"] if p["id"] == pid)
    assert project == {
        "id": pid,
        "name": "Editor Demo",
        "absolute_path": str(editor_env.project_dir),
        "detected_tech": [],
        "git_repository": False,
        "git_branch": "",
        "status": "active",
        "available": True,
    }

    tree = client.get(f"/api/editor/projects/{pid}/tree")
    assert tree.status_code == 200
    assert tree.json() == {
        "project_id": pid,
        "path": "",
        "entries": [],
        "truncated": False,
    }

    folder = client.post(
        f"/api/editor/projects/{pid}/folder", json={"path": "src"}
    )
    assert folder.status_code == 201, folder.text
    assert folder.json() == {"path": "src", "type": "dir"}

    created = client.post(
        f"/api/editor/projects/{pid}/file",
        json={"path": "src/hello.py", "content": "print('hi')\n"},
    )
    assert created.status_code == 201, created.text
    created_body = created.json()
    assert created_body["language"] == "python"
    assert created_body["content"] == "print('hi')\n"
    sha1 = created_body["sha256"]

    duplicate = client.post(
        f"/api/editor/projects/{pid}/file",
        json={"path": "src/hello.py", "content": "again"},
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["type"] == "already_exists"

    tree_src = client.get(f"/api/editor/projects/{pid}/tree", params={"path": "src"})
    assert tree_src.status_code == 200
    assert [e["path"] for e in tree_src.json()["entries"]] == ["src/hello.py"]

    read = client.get(
        f"/api/editor/projects/{pid}/file", params={"path": "src/hello.py"}
    )
    assert read.status_code == 200
    assert read.json()["sha256"] == sha1

    saved = client.put(
        f"/api/editor/projects/{pid}/file",
        json={
            "path": "src/hello.py",
            "content": "print('bye')\n",
            "expected_sha256": sha1,
        },
    )
    assert saved.status_code == 200, saved.text
    sha2 = saved.json()["sha256"]
    assert sha2 == _sha(b"print('bye')\n")

    conflict = client.put(
        f"/api/editor/projects/{pid}/file",
        json={
            "path": "src/hello.py",
            "content": "stale overwrite\n",
            "expected_sha256": sha1,
        },
    )
    assert conflict.status_code == 409
    detail = conflict.json()["detail"]
    assert detail["type"] == "conflict"
    assert detail["current_sha256"] == sha2
    assert "changed on disk" in detail["detail"].lower()

    renamed = client.post(
        f"/api/editor/projects/{pid}/rename",
        json={"from_path": "src/hello.py", "to_path": "src/main.py"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json() == {
        "from": "src/hello.py",
        "to": "src/main.py",
        "type": "file",
    }

    search_name = client.get(
        f"/api/editor/projects/{pid}/search", params={"q": "main"}
    )
    assert search_name.status_code == 200
    assert search_name.json()["results"][0]["path"] == "src/main.py"
    assert search_name.json()["results"][0]["match"] == "name"

    search_content = client.get(
        f"/api/editor/projects/{pid}/search",
        params={"q": "bye", "content": "true"},
    )
    assert search_content.status_code == 200
    content_results = search_content.json()["results"]
    assert any(
        item["path"] == "src/main.py" and item["line"] == 1 and item["match"] == "content"
        for item in content_results
    )

    revisions = client.get(
        f"/api/editor/projects/{pid}/revisions", params={"path": "src/main.py"}
    )
    assert revisions.status_code == 200
    rev_rows = revisions.json()["revisions"]
    assert {row["action"] for row in rev_rows} == {"rename"}
    assert all("previous_content" not in row for row in rev_rows)

    traversal = client.get(
        f"/api/editor/projects/{pid}/file", params={"path": "../outside.txt"}
    )
    assert traversal.status_code == 400
    assert traversal.json()["detail"]["type"] == "invalid_path"

    missing_query = client.get(f"/api/editor/projects/{pid}/file")
    assert missing_query.status_code == 422

    not_found = client.get(
        f"/api/editor/projects/{pid}/file", params={"path": "src/missing.py"}
    )
    assert not_found.status_code == 404
    assert not_found.json()["detail"]["type"] == "not_found"

    bad_project = client.get("/api/editor/projects/99999/tree")
    assert bad_project.status_code == 404
    assert bad_project.json()["detail"]["type"] == "project_not_found"

    (editor_env.project_dir / "binary.dat").write_bytes(b"abc\x00def")
    binary = client.get(
        f"/api/editor/projects/{pid}/file", params={"path": "binary.dat"}
    )
    assert binary.status_code == 415
    assert binary.json()["detail"]["type"] == "binary_file"

    bad_folder = client.post(
        f"/api/editor/projects/{pid}/folder", json={"path": "../escape"}
    )
    assert bad_folder.status_code == 400
    assert bad_folder.json()["detail"]["type"] == "invalid_path"

    delete_root = client.delete(
        f"/api/editor/projects/{pid}/file", params={"path": "."}
    )
    assert delete_root.status_code == 400
    assert delete_root.json()["detail"]["type"] == "invalid_path"

    deleted = client.delete(
        f"/api/editor/projects/{pid}/file", params={"path": "src/main.py"}
    )
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True, "path": "src/main.py", "type": "file"}

    delete_missing = client.delete(
        f"/api/editor/projects/{pid}/file", params={"path": "src/main.py"}
    )
    assert delete_missing.status_code == 404
    assert delete_missing.json()["detail"]["type"] == "not_found"

    # Registered folder disappears: API fails honestly and marks unavailable.
    shutil.rmtree(editor_env.project_dir)
    unavailable = client.get(f"/api/editor/projects/{pid}/tree")
    assert unavailable.status_code == 400
    detail = unavailable.json()["detail"]
    assert detail["type"] == "project_unavailable"
    assert detail["detail"] == "Project folder is unavailable"

    projects_after = client.get("/api/editor/projects").json()["projects"]
    assert {row["id"]: row for row in projects_after}[pid]["available"] is False
