"""Git workspace API routes.

All endpoints are synchronous (`def`) so blocking Git subprocesses run in
Starlette's threadpool and never block the event loop.
"""

import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import git_repositories as git_db
from app.models.git import (
    GitBranchCheckoutRequest,
    GitBranchCreateRequest,
    GitCloneRequest,
    GitCommitRequest,
    GitImportRequest,
    GitPathsRequest,
    GitPullRequest,
    GitPushRequest,
    GitRemoteRequest,
    GitRenameRequest,
    GitTokenRequest,
)
from app.services import git_service as git

router = APIRouter()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _http_error(status_code: int, message: str, error_type: str = "git_error") -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": message, "type": error_type},
    )


def _get_repo(repo_id: int) -> dict:
    repo = git_db.get_git_repository(repo_id)
    if repo is None:
        raise _http_error(404, "Git repository not found.", "not_found")
    return repo


def _repo_view(record: dict, remote_url: Optional[str] = None) -> dict:
    """Augment a DB record with computed fields that are safe to expose."""
    return {
        **record,
        "remote_url": remote_url if remote_url is not None else record.get("remote_url", ""),
        "managed": git.is_managed_path(record["path"]),
    }


def _detail(record: dict) -> dict:
    path = record["path"]
    try:
        status_data = git.get_status(path)
        available = True
    except git.GitError:
        status_data = git.unavailable_status()
        available = False
    remote = git.remote_url(path) if available else ""
    if not remote:
        remote = record.get("remote_url", "")
    return {
        "repository": _repo_view(record, remote),
        "available": available,
        "status": status_data,
    }


def _touch_synced(record: dict) -> dict:
    updated = git_db.update_git_repository(record["id"], last_synced_at=_utc_now())
    return updated or record


def _status_payload(record: dict, status_data: dict, message: str, output: str = "") -> dict:
    return {
        "repository": _repo_view(record, git.remote_url(record["path"]) or record.get("remote_url", "")),
        "status": status_data,
        "message": message,
        "output": output,
    }


# ---------------------------------------------------------------------------
# Git availability / auth
# ---------------------------------------------------------------------------

@router.get(
    "/git/status",
    summary="Git workspace status",
    description="Report Git availability, GitHub token status and repository count.",
)
def git_status():
    version = git.git_version()
    rows = git_db.list_git_repositories()
    return {
        "git_available": version is not None,
        "git_version": version,
        "auth": git.get_auth_status(),
        "repos_root": str(git.repos_root()),
        "repository_count": len(rows),
    }


@router.get(
    "/git/auth",
    summary="GitHub connection status",
    description="Report whether a GitHub token is stored (the token is never returned).",
)
def get_git_auth():
    return git.get_auth_status()


@router.post(
    "/git/auth",
    summary="Save GitHub token",
    description="Store a GitHub personal access token locally in the gitignored workspace folder.",
)
def save_git_auth(payload: GitTokenRequest):
    return git.set_github_token(payload.token, payload.username)


@router.delete(
    "/git/auth",
    summary="Remove GitHub token",
    description="Delete the locally stored GitHub token.",
)
def delete_git_auth():
    return git.clear_github_token()


@router.post(
    "/git/auth/test",
    summary="Test GitHub connection",
    description="Probe GitHub reachability with git ls-remote using the saved token (if any).",
)
def test_git_auth():
    return git.test_github_connection()


# ---------------------------------------------------------------------------
# Repositories
# ---------------------------------------------------------------------------

@router.get(
    "/git/repositories",
    summary="List Git repositories",
    description="List registered repositories with live status summaries.",
)
def list_repositories():
    items = []
    for record in git_db.list_git_repositories():
        summary = git.get_summary(record["path"])
        remote = record.get("remote_url", "")
        if summary.get("available"):
            live_remote = git.remote_url(record["path"])
            if live_remote:
                remote = live_remote
        items.append(
            {
                "repository": _repo_view(record, remote),
                "status": summary,
            }
        )
    return {"repositories": items, "total": len(items)}


def _create_repo_record(
    *,
    name: str,
    slug: str,
    path: str,
    remote_url: str,
    provider: str,
    default_branch: str,
) -> dict:
    try:
        return git_db.create_git_repository(
            name=name,
            slug=slug,
            path=path,
            remote_url=remote_url,
            provider=provider,
            default_branch=default_branch,
        )
    except sqlite3.IntegrityError:
        raise _http_error(409, "A repository with the same path or slug is already registered.", "conflict")


def _clean_name(value: Optional[str], fallback: str) -> str:
    name = (value or "").strip() or fallback.strip()
    return name[:100] if name else "repository"


@router.post(
    "/git/repositories/clone",
    status_code=status.HTTP_201_CREATED,
    summary="Clone a GitHub repository",
    description="Clone an HTTPS GitHub repository into the managed workspace and register it.",
)
def clone_repository(payload: GitCloneRequest):
    normalized = git.validate_github_url(payload.url)
    if payload.token:
        git.set_github_token(payload.token)

    fallback_name = normalized.rstrip("/").rsplit("/", 1)[-1]
    name = _clean_name(payload.name, fallback_name)

    taken_slugs = git_db.list_git_repository_slugs()
    slug = git.unique_slug(name, taken_slugs)
    target = git.repos_root() / slug

    info = git.clone_repository(normalized, str(target))
    try:
        record = _create_repo_record(
            name=name,
            slug=slug,
            path=info["path"],
            remote_url=info["remote_url"] or normalized,
            provider="github",
            default_branch=info["default_branch"],
        )
        record = _touch_synced(record)
    except Exception:
        # Roll back the clone if the database record could not be created.
        try:
            git.remove_repo_files(info["path"])
        except Exception:
            pass
        raise
    return _detail(record)


@router.post(
    "/git/repositories/import",
    status_code=status.HTTP_201_CREATED,
    summary="Import a local repository",
    description="Register an existing local Git working tree (in place, no files are copied).",
)
def import_repository(payload: GitImportRequest):
    info = git.inspect_local_repository(payload.path)

    existing = git_db.get_git_repository_by_path(info["path"])
    if existing is None:
        normalized_path = os.path.normcase(info["path"])
        for row in git_db.list_git_repositories():
            if os.path.normcase(row["path"]) == normalized_path:
                existing = row
                break
    if existing is not None:
        raise _http_error(
            409,
            f"This repository is already registered as '{existing['name']}'.",
            "conflict",
        )

    fallback_name = Path(info["path"]).name or "repository"
    name = _clean_name(payload.name, fallback_name)
    slug = git.unique_slug(name, git_db.list_git_repository_slugs())
    record = _create_repo_record(
        name=name,
        slug=slug,
        path=info["path"],
        remote_url=info["remote_url"],
        provider=info["provider"],
        default_branch=info["default_branch"],
    )
    return _detail(record)


@router.get(
    "/git/repositories/{repo_id}",
    summary="Get a Git repository",
    description="Get repository details with live status, branch and remote information.",
)
def get_repository(repo_id: int):
    return _detail(_get_repo(repo_id))


@router.patch(
    "/git/repositories/{repo_id}",
    summary="Rename a Git repository",
    description="Update the display name of a registered repository.",
)
def rename_repository(repo_id: int, payload: GitRenameRequest):
    repo = _get_repo(repo_id)
    name = payload.name.strip()
    if not name:
        raise _http_error(422, "Repository name is required.")
    with git.repo_operation_lock(repo["path"]):
        updated = git_db.update_git_repository(repo_id, name=name[:100])
    return _detail(updated or repo)


@router.delete(
    "/git/repositories/{repo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a Git repository",
    description="Unregister a repository. Optionally delete the clone from disk (managed clones only).",
)
def remove_repository(
    repo_id: int,
    delete_files: bool = Query(False),
):
    repo = _get_repo(repo_id)
    if delete_files:
        with git.repo_operation_lock(repo["path"]):
            git.remove_repo_files(repo["path"])
    git_db.delete_git_repository(repo_id)
    return None


# ---------------------------------------------------------------------------
# Status / diffs
# ---------------------------------------------------------------------------

@router.get(
    "/git/repositories/{repo_id}/status",
    summary="Repository status",
    description="Return branch, ahead/behind and staged/unstaged/untracked file lists.",
)
def repository_status(repo_id: int):
    repo = _get_repo(repo_id)
    return git.get_status(repo["path"])


@router.get(
    "/git/repositories/{repo_id}/diff",
    summary="File diff",
    description="Return a unified diff for a single file (unstaged, staged or untracked).",
)
def repository_diff(
    repo_id: int,
    path: str = Query(..., min_length=1, max_length=1000),
    scope: str = Query("unstaged", pattern="^(unstaged|staged|untracked)$"),
):
    repo = _get_repo(repo_id)
    return git.get_diff(repo["path"], path, scope)


# ---------------------------------------------------------------------------
# Staging / commit
# ---------------------------------------------------------------------------

@router.post(
    "/git/repositories/{repo_id}/stage",
    summary="Stage files",
    description="Stage the given paths, or all changes when all=true.",
)
def stage_files(repo_id: int, payload: GitPathsRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        status_data = git.stage(repo["path"], payload.paths, payload.all)
    return {
        "status": status_data,
        "message": "All changes staged." if payload.all else "Files staged.",
    }


@router.post(
    "/git/repositories/{repo_id}/unstage",
    summary="Unstage files",
    description="Unstage the given paths, or everything when all=true.",
)
def unstage_files(repo_id: int, payload: GitPathsRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        status_data = git.unstage(repo["path"], payload.paths, payload.all)
    return {
        "status": status_data,
        "message": "All changes unstaged." if payload.all else "Files unstaged.",
    }


@router.post(
    "/git/repositories/{repo_id}/discard",
    summary="Discard changes",
    description="Discard unstaged worktree modifications for tracked files.",
)
def discard_files(repo_id: int, payload: GitPathsRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        status_data = git.discard(repo["path"], payload.paths)
    return {"status": status_data, "message": "Unstaged changes discarded."}


@router.post(
    "/git/repositories/{repo_id}/commit",
    summary="Commit staged changes",
    description="Create a commit from staged changes (optionally stage everything first).",
)
def commit_changes(repo_id: int, payload: GitCommitRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.commit(repo["path"], payload.message, payload.stage_all)
    updated = _touch_synced(repo)
    result["repository"] = _repo_view(
        updated, git.remote_url(repo["path"]) or updated.get("remote_url", "")
    )
    return result


# ---------------------------------------------------------------------------
# History
# ---------------------------------------------------------------------------

@router.get(
    "/git/repositories/{repo_id}/commits",
    summary="Commit history",
    description="List commits for the current branch, newest first.",
)
def repository_commits(
    repo_id: int,
    limit: int = Query(30, ge=1, le=100),
    skip: int = Query(0, ge=0),
):
    repo = _get_repo(repo_id)
    return git.get_commits(repo["path"], limit=limit, skip=skip)


@router.get(
    "/git/repositories/{repo_id}/commits/{sha}",
    summary="Commit details",
    description="Return metadata, changed-file stats and unified patch for a commit.",
)
def repository_commit_detail(repo_id: int, sha: str):
    repo = _get_repo(repo_id)
    return git.get_commit_detail(repo["path"], sha)


# ---------------------------------------------------------------------------
# Branches
# ---------------------------------------------------------------------------

@router.get(
    "/git/repositories/{repo_id}/branches",
    summary="List branches",
    description="List local branches with the current branch highlighted.",
)
def repository_branches(repo_id: int):
    repo = _get_repo(repo_id)
    return git.list_branches(repo["path"])


@router.post(
    "/git/repositories/{repo_id}/branches",
    status_code=status.HTTP_201_CREATED,
    summary="Create a branch",
    description="Create a local branch, optionally switching to it.",
)
def create_repository_branch(repo_id: int, payload: GitBranchCreateRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        return git.create_branch(repo["path"], payload.name, payload.checkout)


@router.post(
    "/git/repositories/{repo_id}/branches/checkout",
    summary="Switch branch",
    description="Check out an existing local branch.",
)
def checkout_repository_branch(repo_id: int, payload: GitBranchCheckoutRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        return git.checkout_branch(repo["path"], payload.name)


@router.delete(
    "/git/repositories/{repo_id}/branches",
    summary="Delete a branch",
    description="Delete a local branch (safe delete by default; force=true forces deletion).",
)
def delete_repository_branch(
    repo_id: int,
    name: str = Query(..., min_length=1, max_length=200),
    force: bool = Query(False),
):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        return git.delete_branch(repo["path"], name, force)


# ---------------------------------------------------------------------------
# Remote operations
# ---------------------------------------------------------------------------

@router.post(
    "/git/repositories/{repo_id}/fetch",
    summary="Fetch from origin",
    description="Download new commits and refs from origin without modifying the working tree.",
)
def fetch_repository(repo_id: int):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.fetch(repo["path"])
    updated = _touch_synced(repo)
    return _status_payload(updated, result["status"], result["message"], result.get("output", ""))


@router.post(
    "/git/repositories/{repo_id}/pull",
    summary="Pull from origin",
    description="Integrate remote changes (fast-forward only or merge).",
)
def pull_repository(repo_id: int, payload: GitPullRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.pull(repo["path"], payload.strategy)
    updated = _touch_synced(repo)
    return _status_payload(updated, result["status"], result["message"], result.get("output", ""))


@router.post(
    "/git/repositories/{repo_id}/push",
    summary="Push to origin",
    description="Push the current branch to origin (force uses --force-with-lease).",
)
def push_repository(repo_id: int, payload: GitPushRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.push(repo["path"], payload.set_upstream, payload.force)
    updated = _touch_synced(repo)
    return _status_payload(updated, result["status"], result["message"], result.get("output", ""))


@router.patch(
    "/git/repositories/{repo_id}/remote",
    summary="Set remote URL",
    description="Set the 'origin' remote to an HTTPS GitHub repository URL.",
)
def update_repository_remote(repo_id: int, payload: GitRemoteRequest):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.set_remote_url(repo["path"], payload.url)
        updated = git_db.update_git_repository(
            repo_id,
            remote_url=result["remote_url"],
            provider=git.remote_provider(result["remote_url"]),
        )
    record = updated or repo
    return {**_detail(record), "message": result["message"]}


@router.post(
    "/git/repositories/{repo_id}/merge/abort",
    summary="Abort merge",
    description="Abort an in-progress merge and restore the pre-merge state.",
)
def abort_repository_merge(repo_id: int):
    repo = _get_repo(repo_id)
    with git.repo_operation_lock(repo["path"]):
        result = git.abort_merge(repo["path"])
    return {
        "status": result["status"],
        "message": result["message"],
        "repository": _repo_view(
            repo, git.remote_url(repo["path"]) or repo.get("remote_url", "")
        ),
    }
