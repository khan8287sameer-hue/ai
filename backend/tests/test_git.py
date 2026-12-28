"""Tests for the Git workspace API on isolated temporary repositories.

All tests are offline: remote operations are exercised against a local bare
Git repository. Clone/remote-URL validation is tested without network access.
"""

import os
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import git_repositories as git_db
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import git_service
from main import app


# ---------------------------------------------------------------------------
# Fixtures and helpers
# ---------------------------------------------------------------------------

@pytest.fixture()
def git_env(tmp_path, monkeypatch):
    """Isolated SQLite DB + Git workspace under a temporary directory."""
    monkeypatch.setattr(settings, "DATABASE_PATH", str(tmp_path / "git_test.db"))
    monkeypatch.setattr(settings, "GIT_REPOS_ROOT", str(tmp_path / "repos"))
    monkeypatch.setattr(settings, "GIT_DATA_DIR", str(tmp_path / "gitdata"))
    close_connection()
    initialize_database()
    yield tmp_path
    close_connection()


def _git(cwd, *args, check=True):
    env = os.environ.copy()
    env.update(
        {
            "GIT_AUTHOR_NAME": "Test User",
            "GIT_AUTHOR_EMAIL": "test@example.com",
            "GIT_COMMITTER_NAME": "Test User",
            "GIT_COMMITTER_EMAIL": "test@example.com",
            "GIT_TERMINAL_PROMPT": "0",
        }
    )
    proc = subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        shell=False,
        timeout=60,
    )
    if check and proc.returncode != 0:
        raise AssertionError(
            f"git {' '.join(args)} failed ({proc.returncode}):\n"
            f"{proc.stdout}\n{proc.stderr}"
        )
    return proc


def _make_repo(path: Path, files=None, commit_message="Initial commit") -> Path:
    path.mkdir(parents=True, exist_ok=True)
    _git(path, "init", "-q", "-b", "main")
    _git(path, "config", "user.name", "Test User")
    _git(path, "config", "user.email", "test@example.com")
    for name, content in (files or {"README.md": "hello\n"}).items():
        target = path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
    _git(path, "add", "-A")
    _git(path, "commit", "-q", "-m", commit_message)
    return path


def _import_repo(client: TestClient, path: Path, name=None):
    payload = {"path": str(path)}
    if name:
        payload["name"] = name
    return client.post("/api/git/repositories/import", json=payload)


# ---------------------------------------------------------------------------
# Availability, URL validation, repository listing
# ---------------------------------------------------------------------------

def test_git_status_and_empty_repository_list(git_env):
    with TestClient(app) as client:
        status = client.get("/api/git/status")
        assert status.status_code == 200, status.text
        body = status.json()
        assert body["git_available"] is True
        assert body["git_version"].startswith("git version")
        assert body["auth"]["configured"] is False
        assert body["repository_count"] == 0

        listed = client.get("/api/git/repositories")
        assert listed.status_code == 200
        assert listed.json() == {"repositories": [], "total": 0}

        auth = client.get("/api/git/auth")
        assert auth.status_code == 200
        assert auth.json()["configured"] is False


def test_validate_github_url_accepts_only_https_github_repos():
    valid = {
        "https://github.com/octocat/Hello-World": "https://github.com/octocat/Hello-World",
        "https://github.com/octocat/Hello-World.git": "https://github.com/octocat/Hello-World",
        "https://github.com/octocat/Hello-World/": "https://github.com/octocat/Hello-World",
        "  https://github.com/my-org/my_repo.js.git  ": "https://github.com/my-org/my_repo.js",
    }
    for raw, expected in valid.items():
        assert git_service.validate_github_url(raw) == expected

    invalid = [
        "http://github.com/octocat/Hello-World",
        "https://gitlab.com/octocat/Hello-World",
        "https://github.com.evil.example/octocat/Hello-World",
        "https://user:pass@github.com/octocat/Hello-World",
        "https://github.com:8443/octocat/Hello-World",
        "https://github.com/octocat/Hello-World?tab=readme",
        "https://github.com/octocat/Hello-World#readme",
        "https://github.com/octocat",
        "https://github.com/octocat/Hello-World/tree/main",
        "git@github.com:octocat/Hello-World.git",
        "https://github.com/octocat/.",
        "https://github.com/octocat/..",
        "https://github.com/-bad/Hello-World",
        "",
    ]
    for raw in invalid:
        with pytest.raises(git_service.GitError):
            git_service.validate_github_url(raw)


def test_clone_rejects_invalid_urls_without_side_effects(git_env):
    with TestClient(app) as client:
        for url in [
            "http://github.com/octocat/Hello-World",
            "https://gitlab.com/octocat/Hello-World",
            "https://github.com/octocat/Hello-World/tree/main",
        ]:
            response = client.post(
                "/api/git/repositories/clone",
                json={"url": url, "token": "ghp_should_not_be_saved_123456"},
            )
            assert response.status_code in (400, 422), response.text

        # A bad URL must not save a token, create a repo, or leave a folder.
        assert client.get("/api/git/auth").json()["configured"] is False
        assert client.get("/api/git/repositories").json()["total"] == 0
        repos_dir = git_env / "repos"
        assert not repos_dir.exists() or list(repos_dir.iterdir()) == []


# ---------------------------------------------------------------------------
# Import, status, diff, stage, commit, history, discard
# ---------------------------------------------------------------------------

def test_import_stage_commit_history_and_discard(git_env):
    local = _make_repo(git_env / "localrepo", {"README.md": "hello\n"})

    with TestClient(app) as client:
        imported = _import_repo(client, local)
        assert imported.status_code == 201, imported.text
        body = imported.json()
        repo = body["repository"]
        repo_id = repo["id"]
        assert repo["name"] == "localrepo"
        assert repo["managed"] is False
        assert repo["provider"] == "local"
        assert repo["path"] == str(local.resolve())
        assert body["available"] is True
        assert body["status"]["branch"] == "main"
        assert body["status"]["clean"] is True
        assert body["status"]["counts"]["changed"] == 0

        # Duplicate and invalid imports are rejected.
        duplicate = _import_repo(client, local)
        assert duplicate.status_code == 409, duplicate.text
        empty_dir = git_env / "not-a-repo"
        empty_dir.mkdir()
        assert _import_repo(client, empty_dir).status_code == 400
        assert _import_repo(client, git_env / "missing").status_code == 404
        assert _import_repo(client, local / ".git").status_code == 400

        # Working tree changes.
        (local / "README.md").write_text("hello\nworld\n", encoding="utf-8")
        (local / "new.txt").write_text("untracked line\n", encoding="utf-8")

        status_res = client.get(f"/api/git/repositories/{repo_id}/status")
        assert status_res.status_code == 200, status_res.text
        status = status_res.json()
        assert status["clean"] is False
        assert [f["path"] for f in status["unstaged"]] == ["README.md"]
        assert status["unstaged"][0]["kind"] == "modified"
        assert [f["path"] for f in status["untracked"]] == ["new.txt"]
        assert status["counts"] == {
            "staged": 0,
            "unstaged": 1,
            "untracked": 1,
            "conflicted": 0,
            "changed": 2,
        }

        # Diffs: tracked unstaged and untracked synthetic.
        unstaged_diff = client.get(
            f"/api/git/repositories/{repo_id}/diff",
            params={"path": "README.md", "scope": "unstaged"},
        )
        assert unstaged_diff.status_code == 200, unstaged_diff.text
        assert "+world" in unstaged_diff.json()["diff"]
        # Sensitive: diff content must never include auth headers.
        assert "AUTHORIZATION" not in unstaged_diff.text

        untracked_diff = client.get(
            f"/api/git/repositories/{repo_id}/diff",
            params={"path": "new.txt", "scope": "untracked"},
        )
        assert untracked_diff.status_code == 200
        assert "--- /dev/null" in untracked_diff.json()["diff"]
        assert "+untracked line" in untracked_diff.json()["diff"]

        # Path traversal and pathspec magic are rejected.
        bad_diff = client.get(
            f"/api/git/repositories/{repo_id}/diff",
            params={"path": "../outside.txt", "scope": "unstaged"},
        )
        assert bad_diff.status_code in (400, 422)
        bad_stage = client.post(
            f"/api/git/repositories/{repo_id}/stage",
            json={"paths": ["../outside.txt"]},
        )
        assert bad_stage.status_code in (400, 422)
        magic_stage = client.post(
            f"/api/git/repositories/{repo_id}/stage",
            json={"paths": [":(exclude)README.md"]},
        )
        assert magic_stage.status_code in (400, 422)

        # Stage a single file, view staged diff, then unstage it again.
        staged = client.post(
            f"/api/git/repositories/{repo_id}/stage",
            json={"paths": ["new.txt"]},
        )
        assert staged.status_code == 200, staged.text
        assert [f["path"] for f in staged.json()["status"]["staged"]] == ["new.txt"]
        assert staged.json()["status"]["untracked"] == []

        staged_diff = client.get(
            f"/api/git/repositories/{repo_id}/diff",
            params={"path": "new.txt", "scope": "staged"},
        )
        assert staged_diff.status_code == 200
        assert "+untracked line" in staged_diff.json()["diff"]

        unstaged = client.post(
            f"/api/git/repositories/{repo_id}/unstage",
            json={"paths": ["new.txt"]},
        )
        assert unstaged.status_code == 200
        assert unstaged.json()["status"]["staged"] == []
        assert [f["path"] for f in unstaged.json()["status"]["untracked"]] == ["new.txt"]

        # Commit requires something staged.
        nothing = client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Nothing to commit"},
        )
        assert nothing.status_code == 400

        # Stage all and commit.
        all_staged = client.post(
            f"/api/git/repositories/{repo_id}/stage",
            json={"all": True},
        )
        assert all_staged.status_code == 200
        assert {f["path"] for f in all_staged.json()["status"]["staged"]} == {
            "README.md",
            "new.txt",
        }

        committed = client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Add new file and update readme"},
        )
        assert committed.status_code == 200, committed.text
        commit_body = committed.json()
        assert len(commit_body["sha"]) == 40
        assert commit_body["summary"] == "Add new file and update readme"
        assert commit_body["status"]["clean"] is True
        assert commit_body["repository"]["last_synced_at"]

        # History + commit detail.
        history = client.get(f"/api/git/repositories/{repo_id}/commits")
        assert history.status_code == 200, history.text
        log = history.json()
        assert log["total"] == 2
        assert [c["subject"] for c in log["commits"]] == [
            "Add new file and update readme",
            "Initial commit",
        ]
        assert any("HEAD -> main" in ref for ref in log["commits"][0]["refs"])

        detail = client.get(
            f"/api/git/repositories/{repo_id}/commits/{commit_body['short_sha']}"
        )
        assert detail.status_code == 200, detail.text
        detail_body = detail.json()
        assert detail_body["author"] == "Test User"
        assert detail_body["email"] == "test@example.com"
        files = {f["path"]: f for f in detail_body["files"]}
        assert set(files) == {"README.md", "new.txt"}
        assert files["new.txt"]["additions"] == 1
        assert "+untracked line" in detail_body["diff"]

        bad_commit = client.get(f"/api/git/repositories/{repo_id}/commits/not-a-sha!")
        assert bad_commit.status_code == 422
        missing_commit = client.get(
            f"/api/git/repositories/{repo_id}/commits/deadbeefdeadbeef"
        )
        assert missing_commit.status_code == 404

        # Discard unstaged tracked modifications.
        (local / "README.md").write_text("temporary edit\n", encoding="utf-8")
        assert client.get(f"/api/git/repositories/{repo_id}/status").json()["clean"] is False
        discarded = client.post(
            f"/api/git/repositories/{repo_id}/discard",
            json={"paths": ["README.md"]},
        )
        assert discarded.status_code == 200, discarded.text
        assert discarded.json()["status"]["clean"] is True
        assert (local / "README.md").read_text(encoding="utf-8") == "hello\nworld\n"

        # Discarding an untracked file is refused by git and leaves it in place.
        (local / "loose.txt").write_text("keep me\n", encoding="utf-8")
        loose_discard = client.post(
            f"/api/git/repositories/{repo_id}/discard",
            json={"paths": ["loose.txt"]},
        )
        assert loose_discard.status_code == 400
        assert (local / "loose.txt").exists()

        # Listing includes the live summary.
        listed = client.get("/api/git/repositories")
        assert listed.status_code == 200
        assert listed.json()["total"] == 1
        row = listed.json()["repositories"][0]
        assert row["repository"]["id"] == repo_id
        assert row["status"]["branch"] == "main"
        assert row["status"]["counts"]["untracked"] == 1


def test_import_sanitizes_embedded_remote_credentials(git_env):
    local = _make_repo(git_env / "private-ish")
    _git(
        local,
        "remote",
        "add",
        "origin",
        "https://user:super-secret-password@github.com/acme/demo.git",
    )

    with TestClient(app) as client:
        imported = _import_repo(client, local)
        assert imported.status_code == 201, imported.text
        repo = imported.json()["repository"]
        assert repo["remote_url"] == "https://github.com/acme/demo.git"
        assert repo["provider"] == "github"
        assert "super-secret-password" not in imported.text

        listed = client.get("/api/git/repositories")
        assert "super-secret-password" not in listed.text
        stored = git_db.get_git_repository(repo["id"])
        assert "super-secret-password" not in stored["remote_url"]


# ---------------------------------------------------------------------------
# Unborn repositories
# ---------------------------------------------------------------------------

def test_unborn_repository_status_and_first_commit(git_env):
    empty = git_env / "empty"
    empty.mkdir()
    _git(empty, "init", "-q", "-b", "main")

    with TestClient(app) as client:
        imported = _import_repo(client, empty)
        assert imported.status_code == 201, imported.text
        body = imported.json()
        repo_id = body["repository"]["id"]
        status = body["status"]
        assert status["available"] is True
        assert status["branch"] == "main"
        assert status["detached"] is False
        assert status["head_sha"] == ""
        assert status["clean"] is True

        history = client.get(f"/api/git/repositories/{repo_id}/commits")
        assert history.status_code == 200
        assert history.json()["commits"] == []
        assert history.json()["total"] == 0

        branches = client.get(f"/api/git/repositories/{repo_id}/branches")
        assert branches.status_code == 200
        assert branches.json() == {"current": "main", "detached": False, "branches": []}

        (empty / "first.txt").write_text("first\n", encoding="utf-8")
        staged = client.post(
            f"/api/git/repositories/{repo_id}/stage", json={"paths": ["first.txt"]}
        )
        assert staged.status_code == 200
        assert staged.json()["status"]["staged"][0]["kind"] == "added"

        # Unstaging on an unborn branch must work without a HEAD commit.
        unstaged = client.post(
            f"/api/git/repositories/{repo_id}/unstage", json={"paths": ["first.txt"]}
        )
        assert unstaged.status_code == 200, unstaged.text
        assert unstaged.json()["status"]["staged"] == []
        assert [f["path"] for f in unstaged.json()["status"]["untracked"]] == [
            "first.txt"
        ]

        committed = client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "First commit", "stage_all": True},
        )
        assert committed.status_code == 200, committed.text
        assert committed.json()["status"]["clean"] is True
        assert len(committed.json()["sha"]) == 40

        branches = client.get(f"/api/git/repositories/{repo_id}/branches").json()
        assert [b["name"] for b in branches["branches"]] == ["main"]
        assert branches["branches"][0]["current"] is True


# ---------------------------------------------------------------------------
# Branches
# ---------------------------------------------------------------------------

def test_branch_create_checkout_delete_flows(git_env):
    local = _make_repo(git_env / "branchy")

    with TestClient(app) as client:
        repo_id = _import_repo(client, local).json()["repository"]["id"]

        created = client.post(
            f"/api/git/repositories/{repo_id}/branches",
            json={"name": "feature/login", "checkout": True},
        )
        assert created.status_code == 201, created.text
        created_body = created.json()
        assert created_body["current"] == "feature/login"
        names = {b["name"]: b for b in created_body["branches"]}
        assert set(names) == {"main", "feature/login"}
        assert names["feature/login"]["current"] is True
        assert names["main"]["current"] is False

        for bad_name in ["-bad", "bad name", "a..b", "HEAD", "@", "refs/heads/x", "x.lock"]:
            bad = client.post(
                f"/api/git/repositories/{repo_id}/branches",
                json={"name": bad_name, "checkout": False},
            )
            assert bad.status_code in (400, 422), (bad_name, bad.text)

        duplicate = client.post(
            f"/api/git/repositories/{repo_id}/branches",
            json={"name": "feature/login", "checkout": False},
        )
        assert duplicate.status_code == 409

        # Commit on the feature branch.
        (local / "feature.txt").write_text("feature work\n", encoding="utf-8")
        committed = client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Feature work", "stage_all": True},
        )
        assert committed.status_code == 200, committed.text

        # Cannot delete the current branch.
        current_delete = client.delete(
            f"/api/git/repositories/{repo_id}/branches",
            params={"name": "feature/login"},
        )
        assert current_delete.status_code == 400

        # Switch back to main; the feature file disappears from the worktree.
        switched = client.post(
            f"/api/git/repositories/{repo_id}/branches/checkout",
            json={"name": "main"},
        )
        assert switched.status_code == 200, switched.text
        assert switched.json()["current"] == "main"
        assert not (local / "feature.txt").exists()

        missing = client.post(
            f"/api/git/repositories/{repo_id}/branches/checkout",
            json={"name": "does-not-exist"},
        )
        assert missing.status_code == 404

        # Unmerged branch: safe delete fails, force delete succeeds.
        safe_delete = client.delete(
            f"/api/git/repositories/{repo_id}/branches",
            params={"name": "feature/login"},
        )
        assert safe_delete.status_code == 400
        assert "not fully merged" in safe_delete.json()["detail"]["detail"].lower()

        forced = client.delete(
            f"/api/git/repositories/{repo_id}/branches",
            params={"name": "feature/login", "force": "true"},
        )
        assert forced.status_code == 200, forced.text
        assert [b["name"] for b in forced.json()["branches"]] == ["main"]

        # Create without checkout keeps the current branch.
        no_checkout = client.post(
            f"/api/git/repositories/{repo_id}/branches",
            json={"name": "topic", "checkout": False},
        )
        assert no_checkout.status_code == 201
        assert no_checkout.json()["current"] == "main"
        assert {b["name"] for b in no_checkout.json()["branches"]} == {"main", "topic"}


# ---------------------------------------------------------------------------
# Remote operations against a local bare repository (offline)
# ---------------------------------------------------------------------------

def test_fetch_pull_push_merge_and_abort_with_local_remote(git_env):
    remote = git_env / "remote.git"
    _git(git_env, "init", "--bare", "-q", "-b", "main", str(remote))

    local = _make_repo(git_env / "local", {"README.md": "hello\n"})
    _git(local, "remote", "add", "origin", str(remote))

    with TestClient(app) as client:
        imported = _import_repo(client, local)
        assert imported.status_code == 201, imported.text
        repo_id = imported.json()["repository"]["id"]
        assert imported.json()["repository"]["remote_url"] == str(remote)

        # Commit locally, then push and set upstream.
        (local / "README.md").write_text("hello\nlocal one\n", encoding="utf-8")
        assert client.post(
            f"/api/git/repositories/{repo_id}/stage", json={"paths": ["README.md"]}
        ).status_code == 200
        committed = client.post(
            f"/api/git/repositories/{repo_id}/commit", json={"message": "Local one"}
        )
        assert committed.status_code == 200, committed.text

        pushed = client.post(
            f"/api/git/repositories/{repo_id}/push",
            json={"set_upstream": True, "force": False},
        )
        assert pushed.status_code == 200, pushed.text
        assert pushed.json()["message"] == "Pushed branch 'main' to origin."
        pushed_sha = pushed.json()["status"]["head_sha"]
        bare_main = _git(remote, "rev-parse", "main").stdout.strip()
        assert bare_main == pushed_sha
        assert pushed.json()["status"]["ahead"] == 0
        assert pushed.json()["status"]["upstream"] == "origin/main"
        assert pushed.json()["repository"]["last_synced_at"]

        # A second clone pushes a new commit -> fetch shows behind by one.
        other = git_env / "other"
        _git(git_env, "clone", "-q", str(remote), str(other))
        _git(other, "config", "user.name", "Other User")
        _git(other, "config", "user.email", "other@example.com")
        (other / "from-remote.txt").write_text("remote work\n", encoding="utf-8")
        _git(other, "add", "-A")
        _git(other, "commit", "-q", "-m", "Remote commit")
        _git(other, "push", "-q", "origin", "main")

        fetched = client.post(f"/api/git/repositories/{repo_id}/fetch")
        assert fetched.status_code == 200, fetched.text
        assert fetched.json()["status"]["behind"] == 1

        # Fast-forward pull applies the remote commit.
        pulled = client.post(
            f"/api/git/repositories/{repo_id}/pull", json={"strategy": "ff-only"}
        )
        assert pulled.status_code == 200, pulled.text
        assert pulled.json()["status"]["behind"] == 0
        assert pulled.json()["status"]["clean"] is True
        assert (local / "from-remote.txt").read_text(encoding="utf-8") == "remote work\n"

        # Diverged branches: ff-only fails, merge pull succeeds.
        (local / "local-only.txt").write_text("local work\n", encoding="utf-8")
        assert client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Local diverge", "stage_all": True},
        ).status_code == 200

        (other / "remote-only.txt").write_text("remote diverge\n", encoding="utf-8")
        _git(other, "add", "-A")
        _git(other, "commit", "-q", "-m", "Remote diverge")
        _git(other, "push", "-q", "origin", "main")

        failed_ff = client.post(
            f"/api/git/repositories/{repo_id}/pull", json={"strategy": "ff-only"}
        )
        assert failed_ff.status_code == 400
        assert "fast-forward" in failed_ff.json()["detail"]["detail"].lower()

        merged = client.post(
            f"/api/git/repositories/{repo_id}/pull", json={"strategy": "merge"}
        )
        assert merged.status_code == 200, merged.text
        assert merged.json()["status"]["clean"] is True
        assert merged.json()["status"]["state"]["merging"] is False
        assert (local / "remote-only.txt").exists()
        assert (local / "local-only.txt").exists()
        subjects = [
            c["subject"]
            for c in client.get(f"/api/git/repositories/{repo_id}/commits").json()["commits"]
        ]
        assert any(s.startswith("Merge branch") for s in subjects)

        # Push the merge commit back so both sides are in sync.
        assert client.post(
            f"/api/git/repositories/{repo_id}/push", json={"set_upstream": True}
        ).status_code == 200

        # Conflicting changes: merge pull reports the conflict and leaves
        # MERGE_HEAD in place; abort restores the pre-merge state.
        (local / "README.md").write_text("local version\n", encoding="utf-8")
        assert client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Local conflict side", "stage_all": True},
        ).status_code == 200
        _git(other, "pull", "-q", "--ff-only", "origin", "main")
        (other / "README.md").write_text("remote version\n", encoding="utf-8")
        _git(other, "add", "-A")
        _git(other, "commit", "-q", "-m", "Remote conflict side")
        _git(other, "push", "-q", "origin", "main")

        conflicted_pull = client.post(
            f"/api/git/repositories/{repo_id}/pull", json={"strategy": "merge"}
        )
        assert conflicted_pull.status_code == 400
        assert "conflict" in conflicted_pull.json()["detail"]["detail"].lower()

        mid_status = client.get(f"/api/git/repositories/{repo_id}/status").json()
        assert mid_status["state"]["merging"] is True
        assert [f["path"] for f in mid_status["conflicted"]] == ["README.md"]

        committed_merge = client.post(
            f"/api/git/repositories/{repo_id}/commit", json={"message": "Should fail"}
        )
        assert committed_merge.status_code == 400
        assert "conflict" in committed_merge.json()["detail"]["detail"].lower()

        aborted = client.post(f"/api/git/repositories/{repo_id}/merge/abort")
        assert aborted.status_code == 200, aborted.text
        assert aborted.json()["status"]["state"]["merging"] is False
        assert aborted.json()["status"]["clean"] is True
        assert (local / "README.md").read_text(encoding="utf-8") == "local version\n"

        # Abort when no merge is in progress is a clear 400.
        no_merge = client.post(f"/api/git/repositories/{repo_id}/merge/abort")
        assert no_merge.status_code == 400

        # Resolve a conflict through the UI flow: edit, stage, commit.
        conflict_again = client.post(
            f"/api/git/repositories/{repo_id}/pull", json={"strategy": "merge"}
        )
        assert conflict_again.status_code == 400
        (local / "README.md").write_text("resolved version\n", encoding="utf-8")
        resolved_stage = client.post(
            f"/api/git/repositories/{repo_id}/stage", json={"paths": ["README.md"]}
        )
        assert resolved_stage.status_code == 200, resolved_stage.text
        assert resolved_stage.json()["status"]["conflicted"] == []
        concluded = client.post(
            f"/api/git/repositories/{repo_id}/commit",
            json={"message": "Resolve merge conflict"},
        )
        assert concluded.status_code == 200, concluded.text
        assert concluded.json()["status"]["state"]["merging"] is False
        assert concluded.json()["status"]["clean"] is True

        # Remote URL updates validate GitHub HTTPS URLs.
        bad_remote = client.patch(
            f"/api/git/repositories/{repo_id}/remote",
            json={"url": "http://github.com/acme/demo"},
        )
        assert bad_remote.status_code in (400, 422)
        good_remote = client.patch(
            f"/api/git/repositories/{repo_id}/remote",
            json={"url": "https://github.com/acme/demo.git"},
        )
        assert good_remote.status_code == 200, good_remote.text
        assert good_remote.json()["repository"]["remote_url"] == "https://github.com/acme/demo"
        assert git_db.get_git_repository(repo_id)["provider"] == "github"


# ---------------------------------------------------------------------------
# Managed clones, removal, missing folders
# ---------------------------------------------------------------------------

def test_remove_repository_and_delete_files_safety(git_env):
    # Managed clone simulated on disk + DB record.
    managed = _make_repo(git_env / "repos" / "demo")
    managed_record = git_db.create_git_repository(
        name="demo",
        slug="demo",
        path=str(managed.resolve()),
        remote_url="https://github.com/example/demo",
        provider="github",
        default_branch="main",
    )

    local = _make_repo(git_env / "imported")

    with TestClient(app) as client:
        listed = client.get("/api/git/repositories").json()
        managed_row = next(
            row for row in listed["repositories"]
            if row["repository"]["id"] == managed_record["id"]
        )
        assert managed_row["repository"]["managed"] is True
        assert managed_row["status"]["available"] is True
        assert managed_row["status"]["branch"] == "main"

        imported = _import_repo(client, local)
        imported_id = imported.json()["repository"]["id"]
        assert imported.json()["repository"]["managed"] is False

        # Imported repositories can be unregistered but never deleted from disk.
        refused = client.delete(
            f"/api/git/repositories/{imported_id}", params={"delete_files": "true"}
        )
        assert refused.status_code == 400
        assert local.exists()
        assert git_db.get_git_repository(imported_id) is not None

        removed = client.delete(f"/api/git/repositories/{imported_id}")
        assert removed.status_code == 204
        assert git_db.get_git_repository(imported_id) is None
        assert local.exists()

        # Managed clones can be deleted from disk when explicitly requested.
        deleted = client.delete(
            f"/api/git/repositories/{managed_record['id']}",
            params={"delete_files": "true"},
        )
        assert deleted.status_code == 204
        assert not managed.exists()
        assert git_db.get_git_repository(managed_record["id"]) is None

        # A repository whose folder vanished is reported as unavailable.
        vanished = _make_repo(git_env / "repos" / "vanished")
        record = git_db.create_git_repository(
            name="vanished",
            slug="vanished",
            path=str(vanished.resolve()),
            remote_url="https://github.com/example/vanished",
            provider="github",
            default_branch="main",
        )
        git_service._safe_rmtree(vanished)
        detail = client.get(f"/api/git/repositories/{record['id']}")
        assert detail.status_code == 200
        assert detail.json()["available"] is False
        assert detail.json()["status"]["available"] is False
        summary = client.get("/api/git/repositories").json()["repositories"]
        assert summary[0]["status"]["available"] is False
        assert summary[0]["repository"]["remote_url"] == "https://github.com/example/vanished"
        # Status endpoint yields a structured 404 instead of a crash.
        assert client.get(f"/api/git/repositories/{record['id']}/status").status_code == 404
        assert client.delete(f"/api/git/repositories/{record['id']}").status_code == 204

        assert client.get("/api/git/repositories/99999").status_code == 404


# ---------------------------------------------------------------------------
# GitHub token storage, redaction, concurrency lock
# ---------------------------------------------------------------------------

def test_github_token_storage_never_exposes_secret(git_env):
    token = "ghp_exampletoken1234567890abcdef"
    with TestClient(app) as client:
        saved = client.post("/api/git/auth", json={"token": token})
        assert saved.status_code == 200, saved.text
        body = saved.json()
        assert body["configured"] is True
        assert body["host"] == "github.com"
        assert body["updated_at"]
        assert token not in saved.text
        assert "token" not in {key for key in body if key != "configured"}

        stored = git_env / "gitdata" / "credentials.json"
        assert stored.exists()
        assert token in stored.read_text(encoding="utf-8")

        for path in ("/api/git/auth", "/api/git/status", "/api/git/repositories"):
            response = client.get(path)
            assert response.status_code == 200
            assert token not in response.text

        # Whitespace / short tokens are rejected (422) and do not overwrite.
        for bad in ["short", "ghp_has space 1234567890", "        "]:
            rejected = client.post("/api/git/auth", json={"token": bad})
            assert rejected.status_code == 422, (bad, rejected.text)
        assert client.get("/api/git/auth").json()["configured"] is True

        removed = client.delete("/api/git/auth")
        assert removed.status_code == 200
        assert removed.json()["configured"] is False
        assert token not in stored.read_text(encoding="utf-8")

    # Redaction helper removes tokens and URL credentials from messages.
    git_service.set_github_token(token)
    redacted = git_service._redact(
        f"fatal: auth failed for {token} at https://user:pass@github.com/a/b.git"
    )
    assert token not in redacted
    assert "user:pass" not in redacted
    assert "https://***@github.com/a/b.git" in redacted


def test_repository_lock_returns_conflict_while_operation_running(git_env):
    local = _make_repo(git_env / "locked")
    with TestClient(app) as client:
        repo_id = _import_repo(client, local).json()["repository"]["id"]
        (local / "lock.txt").write_text("locked\n", encoding="utf-8")

        with git_service.repo_operation_lock(str(local.resolve())):
            blocked = client.post(
                f"/api/git/repositories/{repo_id}/stage",
                json={"paths": ["lock.txt"]},
            )
        assert blocked.status_code == 409
        assert "already running" in blocked.json()["detail"]["detail"].lower()

        # Once the lock is released the operation succeeds.
        after = client.post(
            f"/api/git/repositories/{repo_id}/stage", json={"paths": ["lock.txt"]}
        )
        assert after.status_code == 200


def test_rename_repository(git_env):
    local = _make_repo(git_env / "renameme")
    with TestClient(app) as client:
        repo_id = _import_repo(client, local).json()["repository"]["id"]
        renamed = client.patch(
            f"/api/git/repositories/{repo_id}", json={"name": "Renamed Repo"}
        )
        assert renamed.status_code == 200, renamed.text
        assert renamed.json()["repository"]["name"] == "Renamed Repo"
        assert client.patch(
            f"/api/git/repositories/{repo_id}", json={"name": "   "}
        ).status_code == 422
