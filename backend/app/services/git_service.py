"""Local Git operations for the elevyn.log Git workspace.

Safety model
------------
- Git is always invoked with an argument array and ``shell=False``.
- Repositories must be registered (cloned into the managed workspace or
  imported as an existing local working tree) before operations run.
- Clone / remote URLs must be HTTPS GitHub URLs; arbitrary remote hosts and
  other transports are rejected.
- Hooks, fsmonitor, external diff drivers, pagers and interactive editors are
  disabled for every invocation.
- GitHub tokens live in a local gitignored file (never returned by the API)
  and are passed to git through environment configuration, not argv.
- All operations on one repository are serialized by a per-repository lock.
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import stat
import subprocess
import threading
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple
from urllib.parse import urlsplit

from app.core.config import settings

MAX_DIFF_CHARS = 300_000
MAX_OUTPUT_CHARS = 120_000
MAX_UNTRACKED_PREVIEW_BYTES = 256 * 1024
LOCAL_TIMEOUT = 60
NETWORK_TIMEOUT = 180
CLONE_TIMEOUT = 600

OWNER_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$")
REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
SHA_RE = re.compile(r"^[0-9a-fA-F]{4,40}$")
DEFAULT_CREDENTIAL_USER = "x-access-token"


class GitError(Exception):
    """A Git operation failed with a user-facing message and HTTP status."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# ---------------------------------------------------------------------------
# Per-repository operation locks
# ---------------------------------------------------------------------------

_locks_guard = threading.Lock()
_repo_locks: Dict[str, threading.Lock] = {}


class repo_operation_lock:
    """Context manager that serializes operations per repository path.

    Raises GitError(409) when another operation is already running instead of
    queueing indefinitely, so the UI can explain what is happening.
    """

    def __init__(self, repo_path: str):
        key = os.path.normcase(os.path.abspath(repo_path))
        with _locks_guard:
            self._lock = _repo_locks.setdefault(key, threading.Lock())

    def __enter__(self):
        if not self._lock.acquire(blocking=False):
            raise GitError(
                "Another Git operation is already running for this repository. "
                "Wait for it to finish and try again.",
                409,
            )
        return self

    def __exit__(self, exc_type, exc, tb):
        self._lock.release()
        return False


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _utc_now() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def _truncate(text: str, limit: int = MAX_OUTPUT_CHARS) -> Tuple[str, bool]:
    if len(text) <= limit:
        return text, False
    return text[:limit] + "\n... (output truncated)", True


def repos_root() -> Path:
    return Path(settings.GIT_REPOS_ROOT)


def _managed_root() -> Path:
    return repos_root().resolve()


def _data_dir() -> Path:
    return Path(settings.GIT_DATA_DIR)


def is_managed_path(path: str) -> bool:
    """True when *path* is a strict descendant of the managed repos folder."""
    try:
        resolved = Path(path).resolve()
        root = _managed_root()
        return resolved != root and resolved.is_relative_to(root)
    except (OSError, ValueError):
        return False


def slugify_repo_name(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)[:50].strip("-")
    return slug or "repo"


def unique_slug(base: str, taken: Iterable[str]) -> str:
    taken_set = set(taken)
    base = slugify_repo_name(base)
    candidate = base
    counter = 2
    while candidate in taken_set or Path(repos_root() / candidate).exists():
        candidate = f"{base[:45]}-{counter}"
        counter += 1
    return candidate


# ---------------------------------------------------------------------------
# GitHub credential store (local-only, gitignored)
# ---------------------------------------------------------------------------

def _credentials_path() -> Path:
    return _data_dir() / "credentials.json"


def _load_credentials() -> Dict[str, Any]:
    try:
        data = json.loads(_credentials_path().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_credentials(data: Dict[str, Any]) -> None:
    path = _credentials_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def _credential_entry() -> Dict[str, Any]:
    entry = _load_credentials().get("github.com")
    return entry if isinstance(entry, dict) else {}


def _stored_token() -> Optional[str]:
    token = _credential_entry().get("token")
    if isinstance(token, str) and token:
        return token
    return None


def _stored_username() -> str:
    username = _credential_entry().get("username")
    if isinstance(username, str) and username.strip():
        return username.strip()
    return DEFAULT_CREDENTIAL_USER


def get_auth_status() -> Dict[str, Any]:
    """Return token status without ever exposing the token itself."""
    entry = _credential_entry()
    configured = isinstance(entry.get("token"), str) and bool(entry.get("token"))
    return {
        "configured": configured,
        "host": "github.com",
        "username": _stored_username() if configured else DEFAULT_CREDENTIAL_USER,
        "updated_at": entry.get("updated_at") if configured else None,
    }


def set_github_token(token: str, username: str = DEFAULT_CREDENTIAL_USER) -> Dict[str, Any]:
    token = (token or "").strip()
    if len(token) < 8 or len(token) > 512 or any(ch.isspace() for ch in token):
        raise GitError(
            "GitHub token must be between 8 and 512 characters without whitespace.",
            422,
        )
    username = (username or DEFAULT_CREDENTIAL_USER).strip() or DEFAULT_CREDENTIAL_USER
    if any(ch.isspace() or ord(ch) < 32 for ch in username):
        raise GitError("Invalid token username.", 422)
    data = _load_credentials()
    data["github.com"] = {
        "token": token,
        "username": username,
        "updated_at": _utc_now(),
    }
    _save_credentials(data)
    return get_auth_status()


def clear_github_token() -> Dict[str, Any]:
    data = _load_credentials()
    data.pop("github.com", None)
    _save_credentials(data)
    return get_auth_status()


# ---------------------------------------------------------------------------
# Git process execution
# ---------------------------------------------------------------------------

def git_version() -> Optional[str]:
    git = shutil.which("git")
    if not git:
        return None
    try:
        proc = subprocess.run(
            [git, "--version"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
            shell=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
            if os.name == "nt"
            else 0,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    return (proc.stdout or "").strip() or None


def _no_hooks_dir() -> Path:
    directory = _data_dir() / "no-hooks"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _redact(text: str) -> str:
    """Remove tokens / embedded URL credentials from user-visible text."""
    if not text:
        return text
    secrets: List[str] = []
    token = _stored_token()
    if token:
        secrets.append(token)
        username = _stored_username()
        basic = base64.b64encode(f"{username}:{token}".encode("utf-8")).decode("ascii")
        secrets.append(basic)
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")
    # Strip user:password@ from any https URL printed by git.
    text = re.sub(r"(https?://)[^/\s@]+@", r"\1***@", text)
    return text


def _clean_env(network: bool) -> Dict[str, str]:
    env: Dict[str, str] = {}
    for key, value in os.environ.items():
        # Drop inherited GIT_* variables (GIT_DIR, GIT_ASKPASS, GIT_CONFIG_*)
        # so the process is fully controlled by this module.
        if key.startswith("GIT_"):
            continue
        env[key] = value
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GCM_INTERACTIVE"] = "never"
    env["GIT_EDITOR"] = "true"
    env["GIT_SEQUENCE_EDITOR"] = "true"
    env["GIT_MERGE_AUTOEDIT"] = "no"
    env["LC_ALL"] = "C"
    env["LANG"] = "C"
    if network:
        token = _stored_token()
        config: List[Tuple[str, str]] = [("credential.helper", "")]
        if token:
            username = _stored_username()
            basic = base64.b64encode(f"{username}:{token}".encode("utf-8")).decode("ascii")
            config.append(
                (
                    "http.https://github.com/.extraheader",
                    f"AUTHORIZATION: basic {basic}",
                )
            )
        for index, (key, value) in enumerate(config):
            env[f"GIT_CONFIG_KEY_{index}"] = key
            env[f"GIT_CONFIG_VALUE_{index}"] = value
        env["GIT_CONFIG_COUNT"] = str(len(config))
    return env


def _base_cmd() -> List[str]:
    git = shutil.which("git")
    if not git:
        raise GitError("Git is not installed or not available on PATH.", 503)
    return [
        git,
        "--no-pager",
        "--no-optional-locks",
        "-c",
        f"core.hooksPath={_no_hooks_dir()}",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.pager=cat",
        "-c",
        "protocol.ext.allow=never",
        "-c",
        "credential.helper=",
    ]


class GitResult:
    def __init__(
        self,
        argv: List[str],
        returncode: int,
        stdout: str,
        stderr: str,
    ):
        self.argv = argv
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr

    @property
    def ok(self) -> bool:
        return self.returncode == 0

    def error_message(self, fallback: str = "Git command failed.") -> str:
        # Git splits failures across both streams (e.g. fetch progress goes to
        # stderr while merge conflicts go to stdout), so include both.
        chunks = []
        if (self.stderr or "").strip():
            chunks.append(self.stderr.strip())
        if (self.stdout or "").strip():
            chunks.append(self.stdout.strip())
        raw = "\n".join(chunks)
        raw = _redact(raw)
        lines = [line.rstrip() for line in raw.splitlines() if line.strip()]
        message = "\n".join(lines)
        if len(message) > 1500:
            message = message[:1500] + "\n... (details truncated)"
        return message or fallback


def _run(
    args: List[str],
    cwd: Optional[str] = None,
    network: bool = False,
    timeout: int = LOCAL_TIMEOUT,
    check: bool = True,
) -> GitResult:
    cmd = _base_cmd() + args
    try:
        proc = subprocess.run(
            cmd,
            cwd=cwd,
            env=_clean_env(network),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            shell=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
            if os.name == "nt"
            else 0,
        )
    except subprocess.TimeoutExpired:
        raise GitError(
            "Git command timed out. Check your network connection and try again.",
            504,
        )
    except FileNotFoundError:
        raise GitError("Git is not installed or not available on PATH.", 503)
    except OSError as exc:
        raise GitError(f"Failed to start Git: {exc}", 500)

    result = GitResult(cmd, proc.returncode, proc.stdout or "", proc.stderr or "")
    if check and not result.ok:
        raise GitError(result.error_message(), 400)
    return result


def _network_error(exc: GitError) -> GitError:
    """Attach an actionable hint to common authentication/network failures."""
    lower = exc.message.lower()
    markers = (
        "authentication failed",
        "could not read username",
        "could not read password",
        "invalid username or token",
        "repository not found",
        "permission denied",
        "terminal prompts disabled",
        "403",
        "401",
        "could not resolve host",
        "failed to connect",
        "unable to access",
    )
    if any(marker in lower for marker in markers):
        if _stored_token() is None:
            hint = (
                "Hint: GitHub may be unreachable, the URL may be wrong, or the "
                "repository may be private. Add a GitHub token under GitHub "
                "Connection for private repositories and pushes."
            )
        else:
            hint = (
                "Hint: Check that the saved GitHub token is valid, has not "
                "expired, and has read/write access to this repository."
            )
        return GitError(f"{exc.message}\n{hint}", exc.status_code)
    return exc


# ---------------------------------------------------------------------------
# URL / repository validation
# ---------------------------------------------------------------------------

def validate_github_url(url: str) -> str:
    """Validate and normalize an HTTPS GitHub repository URL."""
    raw = (url or "").strip()
    if not raw or len(raw) > 500:
        raise GitError(
            "Enter a GitHub repository URL like https://github.com/owner/repo.",
            422,
        )
    try:
        parts = urlsplit(raw)
    except ValueError:
        raise GitError("Invalid repository URL.", 422)
    if (
        parts.scheme.lower() != "https"
        or (parts.hostname or "").lower() != "github.com"
        or parts.port is not None
        or parts.username is not None
        or parts.password is not None
    ):
        raise GitError(
            "Only HTTPS GitHub URLs are supported (https://github.com/owner/repo).",
            422,
        )
    if parts.query or parts.fragment:
        raise GitError("Repository URL must not contain a query string or fragment.", 422)

    path = parts.path.strip("/")
    segments = path.split("/")
    if len(segments) != 2 or not segments[0] or not segments[1]:
        raise GitError(
            "Enter a repository URL in the form https://github.com/owner/repo.",
            422,
        )
    owner, repo = segments
    if repo.endswith(".git"):
        repo = repo[:-4]
    if (
        not OWNER_RE.match(owner)
        or not REPO_RE.match(repo)
        or repo in (".", "..")
        or not repo.strip(".")
    ):
        raise GitError("Invalid GitHub owner or repository name in the URL.", 422)
    return f"https://github.com/{owner}/{repo}"


def _sanitize_remote_url(url: str) -> str:
    """Strip embedded credentials from an HTTP(S) remote URL."""
    url = (url or "").strip()
    if not url:
        return ""
    try:
        parts = urlsplit(url)
    except ValueError:
        return ""
    if parts.scheme in ("http", "https") and parts.hostname:
        netloc = parts.hostname
        if parts.port:
            netloc = f"{netloc}:{parts.port}"
        return parts._replace(netloc=netloc).geturl()
    return url


def remote_provider(remote_url: str) -> str:
    if not remote_url:
        return "local"
    try:
        parts = urlsplit(remote_url)
    except ValueError:
        return "local"
    if parts.scheme in ("http", "https") and (parts.hostname or "").lower() == "github.com":
        return "github"
    if parts.scheme in ("http", "https"):
        return "git"
    return "local"


def _require_repo_dir(repo_path: str) -> str:
    path = Path(repo_path)
    if not path.is_dir() or not (path / ".git").exists():
        raise GitError(
            "Repository folder is missing on disk or is no longer a Git repository.",
            404,
        )
    return str(path)


def inspect_local_repository(path: str) -> Dict[str, Any]:
    """Validate an existing local Git working tree for import."""
    raw = (path or "").strip().strip('"')
    if not raw:
        raise GitError("Enter the path to a local Git repository.", 422)
    candidate = Path(os.path.expanduser(raw))
    if not candidate.is_absolute():
        candidate = Path.cwd() / candidate
    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, FileNotFoundError):
        raise GitError("That path does not exist on disk.", 404)
    if not resolved.is_dir():
        raise GitError("That path is not a folder.", 400)
    if resolved == Path(resolved.anchor):
        raise GitError("Refusing to register a drive root as a repository.", 400)
    if not (resolved / ".git").exists():
        raise GitError(
            "That folder is not a Git repository (no .git directory found).",
            400,
        )
    top = _run(["rev-parse", "--show-toplevel"], cwd=str(resolved), check=False)
    if not top.ok:
        raise GitError(
            "That folder is not a Git working tree (bare repositories are not supported).",
            400,
        )
    try:
        toplevel = Path(top.stdout.strip()).resolve()
    except OSError:
        toplevel = resolved
    if os.path.normcase(str(toplevel)) != os.path.normcase(str(resolved)):
        raise GitError(
            "Path must point to the root folder of the Git repository, not a subfolder.",
            400,
        )
    remote = ""
    url_res = _run(["remote", "get-url", "origin"], cwd=str(resolved), check=False)
    if url_res.ok:
        remote = _sanitize_remote_url(url_res.stdout.strip())
    return {
        "path": str(resolved),
        "remote_url": remote,
        "default_branch": _current_branch(str(resolved)) or "",
        "provider": remote_provider(remote),
    }


def _safe_rmtree(path: Path) -> None:
    def _handle(func, failed_path, exc):
        try:
            os.chmod(failed_path, stat.S_IWRITE)
            func(failed_path)
        except OSError:
            pass

    if path.exists():
        shutil.rmtree(path, onexc=_handle)


def remove_repo_files(path: str) -> None:
    """Delete a managed clone from disk (never imported repos)."""
    if not is_managed_path(path):
        raise GitError(
            "Only repositories cloned into the managed workspace folder can be "
            "deleted from disk.",
            400,
        )
    target = Path(path).resolve()
    if target == _managed_root() or not target.is_relative_to(_managed_root()):
        raise GitError("Refusing to delete that folder.", 400)
    _safe_rmtree(target)


def clone_repository(url: str, target_path: str) -> Dict[str, Any]:
    """Clone a GitHub repository into the managed workspace folder."""
    normalized = validate_github_url(url)
    root = _managed_root()
    root.mkdir(parents=True, exist_ok=True)
    target = Path(target_path).resolve()
    if target.parent != root:
        raise GitError("Clone destination must be inside the managed repos folder.", 400)
    if target.exists():
        raise GitError("A folder already exists at the clone destination.", 409)

    try:
        _run(
            ["clone", "--origin", "origin", "--", normalized, str(target)],
            network=True,
            timeout=CLONE_TIMEOUT,
        )
    except GitError as exc:
        _safe_rmtree(target)
        raise _network_error(exc)

    remote = remote_url(str(target)) or normalized
    return {
        "path": str(target),
        "remote_url": remote,
        "default_branch": _current_branch(str(target)) or "",
        "provider": "github",
    }


# ---------------------------------------------------------------------------
# Status
# ---------------------------------------------------------------------------

def _unavailable_status() -> Dict[str, Any]:
    empty_counts = {
        "staged": 0,
        "unstaged": 0,
        "untracked": 0,
        "conflicted": 0,
        "changed": 0,
    }
    return {
        "available": False,
        "branch": "",
        "detached": False,
        "head_sha": "",
        "upstream": "",
        "ahead": 0,
        "behind": 0,
        "clean": False,
        "state": {"merging": False, "rebasing": False, "cherry_picking": False},
        "staged": [],
        "unstaged": [],
        "untracked": [],
        "conflicted": [],
        "counts": empty_counts,
    }


def unavailable_status() -> Dict[str, Any]:
    return _unavailable_status()


_CODE_KINDS = {
    "M": "modified",
    "A": "added",
    "D": "deleted",
    "R": "renamed",
    "C": "copied",
    "T": "typechange",
    "U": "conflicted",
}


def _make_change(
    xy: str,
    path: str,
    original_path: Optional[str],
    side: str,
) -> Dict[str, Any]:
    code = xy[0] if side == "staged" else xy[1]
    return {
        "path": path,
        "original_path": original_path,
        "index_status": xy[0],
        "worktree_status": xy[1],
        "kind": _CODE_KINDS.get(code, "changed"),
        "staged": side == "staged",
        "unstaged": side == "unstaged",
        "untracked": False,
        "conflicted": False,
    }


def _parse_status_output(output: str) -> Dict[str, Any]:
    entries = output.split("\0")
    branch = ""
    detached = False
    head_sha = ""
    upstream = ""
    ahead = 0
    behind = 0
    staged: List[dict] = []
    unstaged: List[dict] = []
    untracked: List[dict] = []
    conflicted: List[dict] = []

    index = 0
    while index < len(entries):
        entry = entries[index]
        index += 1
        if not entry:
            continue
        if entry.startswith("# "):
            if entry.startswith("# branch.oid "):
                head_sha = entry[len("# branch.oid "):].strip()
                if head_sha == "(initial)":
                    head_sha = ""
            elif entry.startswith("# branch.head "):
                branch = entry[len("# branch.head "):].strip()
                if branch == "(detached)":
                    detached = True
                    branch = "HEAD"
            elif entry.startswith("# branch.upstream "):
                upstream = entry[len("# branch.upstream "):].strip()
            elif entry.startswith("# branch.ab "):
                match = re.match(r"# branch\.ab \+(\d+) -(\d+)", entry)
                if match:
                    ahead = int(match.group(1))
                    behind = int(match.group(2))
            continue

        kind = entry[0]
        if kind == "?":
            path = entry[2:]
            untracked.append(
                {
                    "path": path,
                    "original_path": None,
                    "index_status": "?",
                    "worktree_status": "?",
                    "kind": "untracked",
                    "staged": False,
                    "unstaged": False,
                    "untracked": True,
                    "conflicted": False,
                }
            )
        elif kind == "1":
            parts = entry.split(" ", 8)
            if len(parts) < 9:
                continue
            xy = parts[1]
            path = parts[8]
            if xy[0] not in (".", " "):
                staged.append(_make_change(xy, path, None, "staged"))
            if xy[1] not in (".", " "):
                unstaged.append(_make_change(xy, path, None, "unstaged"))
        elif kind == "2":
            parts = entry.split(" ", 9)
            if len(parts) < 10:
                continue
            xy = parts[1]
            path = parts[9]
            original_path = entries[index] if index < len(entries) else None
            index += 1
            if xy[0] not in (".", " "):
                staged.append(_make_change(xy, path, original_path, "staged"))
            if xy[1] not in (".", " "):
                unstaged.append(_make_change(xy, path, original_path, "unstaged"))
        elif kind == "u":
            parts = entry.split(" ", 10)
            if len(parts) < 11:
                continue
            xy = parts[1]
            conflicted.append(
                {
                    "path": parts[10],
                    "original_path": None,
                    "index_status": xy[0],
                    "worktree_status": xy[1],
                    "kind": "conflicted",
                    "staged": False,
                    "unstaged": False,
                    "untracked": False,
                    "conflicted": True,
                }
            )
        # '!' entries (ignored files) are not requested and are ignored.

    return {
        "available": True,
        "branch": branch or "HEAD",
        "detached": detached,
        "head_sha": head_sha,
        "upstream": upstream,
        "ahead": ahead,
        "behind": behind,
        "staged": staged,
        "unstaged": unstaged,
        "untracked": untracked,
        "conflicted": conflicted,
    }


def _git_dir(repo_path: str) -> Optional[Path]:
    res = _run(["rev-parse", "--git-dir"], cwd=repo_path, check=False)
    if not res.ok:
        return None
    raw = res.stdout.strip()
    if not raw:
        return None
    gitdir = Path(raw)
    if not gitdir.is_absolute():
        gitdir = Path(repo_path) / gitdir
    return gitdir


def get_operation_state(repo_path: str) -> Dict[str, bool]:
    gitdir = _git_dir(repo_path)
    if gitdir is None:
        return {"merging": False, "rebasing": False, "cherry_picking": False}
    return {
        "merging": (gitdir / "MERGE_HEAD").exists(),
        "rebasing": (gitdir / "rebase-merge").exists()
        or (gitdir / "rebase-apply").exists(),
        "cherry_picking": (gitdir / "CHERRY_PICK_HEAD").exists(),
    }


def get_status(repo_path: str) -> Dict[str, Any]:
    """Return parsed ``git status`` data for a repository."""
    _require_repo_dir(repo_path)
    res = _run(
        ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"],
        cwd=repo_path,
    )
    parsed = _parse_status_output(res.stdout)
    parsed["state"] = get_operation_state(repo_path)
    staged = parsed["staged"]
    unstaged = parsed["unstaged"]
    untracked = parsed["untracked"]
    conflicted = parsed["conflicted"]
    changed_paths = {
        item["path"]
        for item in (*staged, *unstaged, *untracked, *conflicted)
    }
    parsed["clean"] = not changed_paths
    parsed["counts"] = {
        "staged": len(staged),
        "unstaged": len(unstaged),
        "untracked": len(untracked),
        "conflicted": len(conflicted),
        "changed": len(changed_paths),
    }
    return parsed


def get_summary(repo_path: str) -> Dict[str, Any]:
    try:
        status = get_status(repo_path)
    except GitError:
        return _unavailable_status()
    return {
        "available": status["available"],
        "branch": status["branch"],
        "detached": status["detached"],
        "ahead": status["ahead"],
        "behind": status["behind"],
        "clean": status["clean"],
        "counts": status["counts"],
        "state": status["state"],
    }


def _head_exists(repo_path: str) -> bool:
    return _run(["rev-parse", "--verify", "--quiet", "HEAD"], cwd=repo_path, check=False).ok


def _current_branch(repo_path: str) -> Optional[str]:
    res = _run(
        ["symbolic-ref", "--quiet", "--short", "HEAD"],
        cwd=repo_path,
        check=False,
    )
    return res.stdout.strip() or None


def remote_url(repo_path: str) -> str:
    res = _run(["remote", "get-url", "origin"], cwd=repo_path, check=False)
    if not res.ok:
        return ""
    return _sanitize_remote_url(res.stdout.strip())


# ---------------------------------------------------------------------------
# Path validation
# ---------------------------------------------------------------------------

def _validate_rel_path(repo_path: str, raw: str) -> str:
    if not isinstance(raw, str):
        raise GitError("Invalid file path.", 422)
    path = raw.strip()
    if not path or len(path) > 1000 or "\0" in path:
        raise GitError("Invalid file path.", 422)
    if path.startswith(":"):
        # Reject Git pathspec magic (:(exclude), :(top), ...).
        raise GitError("Invalid file path.", 422)
    normalized = path.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise GitError("File path must be relative to the repository.", 422)
    parts = normalized.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise GitError("Invalid file path.", 422)
    repo_abs = os.path.abspath(repo_path)
    candidate = os.path.abspath(os.path.join(repo_abs, *parts))
    try:
        if os.path.commonpath([repo_abs, candidate]) != repo_abs:
            raise GitError("File path escapes the repository.", 422)
    except ValueError:
        raise GitError("File path escapes the repository.", 422)
    return "/".join(parts)


def _validate_paths(repo_path: str, paths: Iterable[str]) -> List[str]:
    cleaned: List[str] = []
    for raw in paths or []:
        value = _validate_rel_path(repo_path, raw)
        if value not in cleaned:
            cleaned.append(value)
    return cleaned


# ---------------------------------------------------------------------------
# Staging, discard, commit, diff
# ---------------------------------------------------------------------------

def stage(
    repo_path: str,
    paths: Optional[List[str]] = None,
    all_changes: bool = False,
) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    if all_changes:
        _run(["add", "-A"], cwd=repo_path)
    else:
        cleaned = _validate_paths(repo_path, paths or [])
        if not cleaned:
            raise GitError("No files selected to stage.", 422)
        _run(["add", "-A", "--", *cleaned], cwd=repo_path)
    return get_status(repo_path)


def unstage(
    repo_path: str,
    paths: Optional[List[str]] = None,
    all_changes: bool = False,
) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    has_head = _head_exists(repo_path)
    if all_changes:
        if has_head:
            _run(["reset", "-q", "HEAD"], cwd=repo_path)
        else:
            _run(
                ["rm", "-r", "--cached", "-q", "--ignore-unmatch", "."],
                cwd=repo_path,
            )
        return get_status(repo_path)

    cleaned = _validate_paths(repo_path, paths or [])
    if not cleaned:
        raise GitError("No files selected to unstage.", 422)

    # A staged rename is represented by one entry (new path + original path);
    # resetting only the new path would leave the deletion staged.
    status = get_status(repo_path)
    rename_map = {
        entry["path"]: entry["original_path"]
        for entry in status["staged"]
        if entry.get("original_path")
    }
    expanded: List[str] = []
    for path in cleaned:
        if path not in expanded:
            expanded.append(path)
        original = rename_map.get(path)
        if original and original not in expanded:
            expanded.append(original)

    if has_head:
        _run(["reset", "-q", "HEAD", "--", *expanded], cwd=repo_path)
    else:
        _run(
            ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", *expanded],
            cwd=repo_path,
        )
    return get_status(repo_path)


def discard(repo_path: str, paths: Optional[List[str]] = None) -> Dict[str, Any]:
    """Discard unstaged worktree modifications for tracked files."""
    _require_repo_dir(repo_path)
    cleaned = _validate_paths(repo_path, paths or [])
    if not cleaned:
        raise GitError("No files selected to discard.", 422)
    _run(["checkout", "--", *cleaned], cwd=repo_path)
    return get_status(repo_path)


def commit(repo_path: str, message: str, stage_all: bool = False) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    message = (message or "").strip()
    if not message:
        raise GitError("Commit message is required.", 422)
    if len(message) > 5000:
        raise GitError("Commit message is too long (maximum 5000 characters).", 422)

    if stage_all:
        _run(["add", "-A"], cwd=repo_path)

    status = get_status(repo_path)
    if status["conflicted"]:
        raise GitError(
            "Resolve all conflicts and stage the resolved files before committing.",
            400,
        )
    if not status["staged"]:
        raise GitError(
            "Nothing is staged to commit. Stage files first or choose to stage all changes.",
            400,
        )

    res = _run(["commit", "-m", message], cwd=repo_path, check=False)
    if not res.ok:
        detail = res.error_message("Git commit failed.")
        lower = detail.lower()
        if "author identity unknown" in lower or "unable to auto-detect email" in lower:
            detail += (
                "\nHint: configure a Git identity first, e.g. "
                'git config --global user.name "Your Name" and '
                'git config --global user.email "you@example.com".'
            )
        raise GitError(detail, 400)

    sha_res = _run(["rev-parse", "HEAD"], cwd=repo_path)
    sha = sha_res.stdout.strip()
    log_res = _run(["log", "-1", "--format=%s"], cwd=repo_path, check=False)
    summary = log_res.stdout.strip() if log_res.ok else message.splitlines()[0]
    output, _ = _truncate(_redact((res.stdout + "\n" + res.stderr).strip()))
    return {
        "sha": sha,
        "short_sha": sha[:7],
        "summary": summary,
        "output": output,
        "status": get_status(repo_path),
        "message": "Committed staged changes.",
    }


def _synthetic_untracked_diff(repo_path: str, rel_path: str) -> Dict[str, Any]:
    repo_abs = Path(repo_path).resolve()
    candidate = (repo_abs / rel_path)
    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, FileNotFoundError):
        raise GitError("File not found on disk.", 404)
    if not resolved.is_relative_to(repo_abs):
        raise GitError("Refusing to read a file outside the repository.", 400)
    if not candidate.is_file():
        raise GitError("Only regular files can be previewed.", 400)

    size = candidate.stat().st_size
    truncated = size > MAX_UNTRACKED_PREVIEW_BYTES
    with candidate.open("rb") as handle:
        data = handle.read(MAX_UNTRACKED_PREVIEW_BYTES + 1)
    if len(data) > MAX_UNTRACKED_PREVIEW_BYTES:
        data = data[:MAX_UNTRACKED_PREVIEW_BYTES]
        truncated = True

    if b"\0" in data[:8000]:
        return {
            "path": rel_path,
            "scope": "untracked",
            "diff": "",
            "binary": True,
            "truncated": truncated,
            "message": "Binary file - no text diff available.",
        }

    text = data.decode("utf-8", errors="replace")
    lines = text.splitlines()
    if truncated:
        lines.append("... (preview truncated)")
    header = f"--- /dev/null\n+++ b/{rel_path}\n@@ -0,0 +1,{len(lines)} @@\n"
    diff = header + "\n".join("+" + line for line in lines) + "\n"
    diff, cut = _truncate(diff, MAX_DIFF_CHARS)
    return {
        "path": rel_path,
        "scope": "untracked",
        "diff": diff,
        "binary": False,
        "truncated": truncated or cut,
        "message": "",
    }


def get_diff(repo_path: str, rel_path: str, scope: str = "unstaged") -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    if scope not in ("unstaged", "staged", "untracked"):
        raise GitError("Invalid diff scope.", 422)
    cleaned = _validate_rel_path(repo_path, rel_path)

    if scope == "untracked":
        return _synthetic_untracked_diff(repo_path, cleaned)

    args = ["diff", "--no-color", "--no-ext-diff", "--unified=3"]
    if scope == "staged":
        args.append("--cached")
    args += ["--", cleaned]
    res = _run(args, cwd=repo_path, check=False)
    if res.returncode not in (0, 1):
        raise GitError(res.error_message("Unable to compute diff."), 400)

    raw = _redact(res.stdout)
    binary = "Binary files " in raw or "GIT binary patch" in raw
    diff, truncated = _truncate(raw, MAX_DIFF_CHARS)
    return {
        "path": cleaned,
        "scope": scope,
        "diff": diff,
        "binary": binary,
        "truncated": truncated,
        "message": "" if diff else "No differences for the selected view.",
    }


# ---------------------------------------------------------------------------
# Commits / history
# ---------------------------------------------------------------------------

def _parse_log_records(output: str) -> List[Dict[str, Any]]:
    commits: List[Dict[str, Any]] = []
    for record in output.split("\0"):
        record = record.strip("\r\n")
        if not record:
            continue
        parts = record.split("\x1f")
        if len(parts) < 7:
            continue
        refs = [ref.strip() for ref in parts[6].split(",") if ref.strip()]
        commits.append(
            {
                "sha": parts[0],
                "short_sha": parts[1],
                "author": parts[2],
                "email": parts[3],
                "date": parts[4],
                "subject": parts[5],
                "refs": refs,
            }
        )
    return commits


def get_commits(repo_path: str, limit: int = 30, skip: int = 0) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    limit = max(1, min(int(limit), 100))
    skip = max(0, int(skip))
    if not _head_exists(repo_path):
        return {
            "commits": [],
            "total": 0,
            "skip": skip,
            "limit": limit,
            "has_more": False,
        }
    count_res = _run(["rev-list", "--count", "HEAD"], cwd=repo_path, check=False)
    try:
        total = int(count_res.stdout.strip()) if count_res.ok else 0
    except ValueError:
        total = 0
    res = _run(
        [
            "log",
            "-z",
            f"--max-count={limit}",
            f"--skip={skip}",
            "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%D",
        ],
        cwd=repo_path,
    )
    commits = _parse_log_records(res.stdout)
    return {
        "commits": commits,
        "total": total,
        "skip": skip,
        "limit": limit,
        "has_more": skip + len(commits) < total,
    }


def get_commit_detail(repo_path: str, sha: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    sha = (sha or "").strip()
    if not SHA_RE.match(sha):
        raise GitError("Invalid commit reference.", 422)

    meta = _run(
        [
            "show",
            "-s",
            "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%ce%x1f%cI%x1f%s%x1f%b",
            sha,
        ],
        cwd=repo_path,
        check=False,
    )
    if not meta.ok:
        raise GitError("Commit not found.", 404)
    parts = meta.stdout.rstrip("\r\n").split("\x1f", 9)
    if len(parts) < 10:
        raise GitError("Commit not found.", 404)

    files: List[Dict[str, Any]] = []
    numstat = _run(
        ["show", "--numstat", "--format=", "--no-renames", sha],
        cwd=repo_path,
        check=False,
    )
    if numstat.ok:
        for line in numstat.stdout.splitlines():
            fields = line.split("\t")
            if len(fields) < 3:
                continue
            added, deleted, path = fields[0], fields[1], fields[2]
            is_binary = added == "-" or deleted == "-"
            files.append(
                {
                    "path": path,
                    "additions": None if is_binary else int(added)
                    if added.isdigit()
                    else None,
                    "deletions": None if is_binary else int(deleted)
                    if deleted.isdigit()
                    else None,
                    "binary": is_binary,
                }
            )

    patch = _run(
        [
            "show",
            "--format=",
            "--patch",
            "--no-color",
            "--no-ext-diff",
            "--unified=3",
            sha,
        ],
        cwd=repo_path,
        check=False,
    )
    raw = _redact(patch.stdout) if patch.ok else ""
    diff, truncated = _truncate(raw, MAX_DIFF_CHARS)

    return {
        "sha": parts[0],
        "short_sha": parts[1],
        "author": parts[2],
        "email": parts[3],
        "date": parts[4],
        "committer": parts[5],
        "committer_email": parts[6],
        "committed_date": parts[7],
        "subject": parts[8],
        "body": parts[9].strip(),
        "files": files,
        "diff": diff,
        "truncated": truncated,
    }


# ---------------------------------------------------------------------------
# Branches
# ---------------------------------------------------------------------------

def _validate_branch_name(repo_path: str, name: str) -> str:
    name = (name or "").strip()
    if not name or len(name) > 200:
        raise GitError("Branch name is required (maximum 200 characters).", 422)
    if (
        name.startswith("-")
        or "\0" in name
        or any(ord(ch) < 32 for ch in name)
        or name in ("HEAD", "@")
        or name.startswith("refs/")
    ):
        raise GitError("Invalid branch name.", 422)
    res = _run(
        ["check-ref-format", "--branch", name],
        cwd=repo_path,
        check=False,
    )
    if not res.ok:
        raise GitError("Invalid branch name.", 422)
    return name


def _branch_exists(repo_path: str, name: str) -> bool:
    return _run(
        ["show-ref", "--verify", "--quiet", f"refs/heads/{name}"],
        cwd=repo_path,
        check=False,
    ).ok


def list_branches(repo_path: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    current = _current_branch(repo_path)
    res = _run(
        [
            "for-each-ref",
            "--format=%(refname:short)%1f%(objectname)%1f%(upstream:short)%1f%(HEAD)%1f%(committerdate:iso-strict)%1f%(subject)",
            "refs/heads",
        ],
        cwd=repo_path,
    )
    branches: List[Dict[str, Any]] = []
    for line in res.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("\x1f")
        if len(parts) < 6:
            continue
        name, sha, upstream, head_marker, date, subject = parts[:6]
        branches.append(
            {
                "name": name,
                "sha": sha,
                "short_sha": sha[:7],
                "upstream": upstream or "",
                "current": head_marker.strip() == "*" or name == current,
                "date": date,
                "subject": subject,
            }
        )
    return {
        "current": current or "",
        "detached": current is None,
        "branches": branches,
    }


def create_branch(repo_path: str, name: str, checkout: bool = True) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    name = _validate_branch_name(repo_path, name)
    if _branch_exists(repo_path, name):
        raise GitError(f"Branch '{name}' already exists.", 409)
    if checkout:
        _run(["checkout", "-b", name], cwd=repo_path)
    else:
        _run(["branch", name], cwd=repo_path)
    result = list_branches(repo_path)
    result["message"] = (
        f"Created branch '{name}' and switched to it."
        if checkout
        else f"Created branch '{name}'."
    )
    return result


def checkout_branch(repo_path: str, name: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    name = _validate_branch_name(repo_path, name)
    if not _branch_exists(repo_path, name):
        raise GitError(f"Branch '{name}' was not found.", 404)
    if _current_branch(repo_path) != name:
        _run(["checkout", name], cwd=repo_path)
    result = list_branches(repo_path)
    result["message"] = f"Switched to branch '{name}'."
    return result


def delete_branch(repo_path: str, name: str, force: bool = False) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    name = _validate_branch_name(repo_path, name)
    if not _branch_exists(repo_path, name):
        raise GitError(f"Branch '{name}' was not found.", 404)
    if _current_branch(repo_path) == name:
        raise GitError("Cannot delete the currently checked out branch.", 400)
    res = _run(
        ["branch", "-D" if force else "-d", name],
        cwd=repo_path,
        check=False,
    )
    if not res.ok:
        detail = res.error_message("Unable to delete branch.")
        if not force and "not fully merged" in detail.lower():
            detail += (
                "\nHint: merge the branch first, or use force delete to discard "
                "its unmerged commits."
            )
        raise GitError(detail, 400)
    result = list_branches(repo_path)
    result["message"] = f"Deleted branch '{name}'."
    return result


# ---------------------------------------------------------------------------
# Remote operations (fetch / pull / push / remote URL / merge abort)
# ---------------------------------------------------------------------------

def _require_remote(repo_path: str) -> str:
    url = remote_url(repo_path)
    if not url:
        raise GitError(
            "No 'origin' remote is configured for this repository. Set a GitHub "
            "remote URL first.",
            400,
        )
    return url


def fetch(repo_path: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    _require_remote(repo_path)
    try:
        res = _run(
            ["fetch", "--prune", "origin"],
            cwd=repo_path,
            network=True,
            timeout=NETWORK_TIMEOUT,
        )
    except GitError as exc:
        raise _network_error(exc)
    output, _ = _truncate(_redact((res.stdout + "\n" + res.stderr).strip()))
    return {
        "output": output,
        "message": "Fetched the latest changes from origin.",
        "status": get_status(repo_path),
    }


def pull(repo_path: str, strategy: str = "ff-only") -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    _require_remote(repo_path)
    if strategy not in ("ff-only", "merge"):
        raise GitError("Invalid pull strategy.", 422)
    branch = _current_branch(repo_path)
    if not branch:
        raise GitError(
            "Cannot pull while HEAD is detached. Switch to a branch first.",
            400,
        )
    flag = "--ff-only" if strategy == "ff-only" else "--no-rebase"
    try:
        res = _run(
            ["pull", flag, "origin", branch],
            cwd=repo_path,
            network=True,
            timeout=NETWORK_TIMEOUT,
        )
    except GitError as exc:
        raise _network_error(exc)
    output, _ = _truncate(_redact((res.stdout + "\n" + res.stderr).strip()))
    status = get_status(repo_path)
    message = (
        "Pull completed with conflicts. Resolve the conflicted files, stage "
        "them and commit (or abort the merge)."
        if status["conflicted"] or status["state"]["merging"]
        else "Pulled the latest changes from origin."
    )
    return {"output": output, "message": message, "status": status}


def push(
    repo_path: str,
    set_upstream: bool = True,
    force: bool = False,
) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    _require_remote(repo_path)
    branch = _current_branch(repo_path)
    if not branch:
        raise GitError(
            "Cannot push while HEAD is detached. Switch to a branch first.",
            400,
        )
    args = ["push"]
    if set_upstream:
        args.append("-u")
    if force:
        args.append("--force-with-lease")
    args += ["origin", branch]
    try:
        res = _run(
            args,
            cwd=repo_path,
            network=True,
            timeout=NETWORK_TIMEOUT,
        )
    except GitError as exc:
        raise _network_error(exc)
    output, _ = _truncate(_redact((res.stdout + "\n" + res.stderr).strip()))
    return {
        "output": output,
        "message": f"Pushed branch '{branch}' to origin.",
        "status": get_status(repo_path),
    }


def set_remote_url(repo_path: str, url: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    normalized = validate_github_url(url)
    existing = _run(["remote", "get-url", "origin"], cwd=repo_path, check=False)
    if existing.ok:
        _run(["remote", "set-url", "origin", normalized], cwd=repo_path)
    else:
        _run(["remote", "add", "origin", normalized], cwd=repo_path)
    return {"remote_url": normalized, "message": "Remote 'origin' updated."}


def abort_merge(repo_path: str) -> Dict[str, Any]:
    _require_repo_dir(repo_path)
    state = get_operation_state(repo_path)
    if not state["merging"]:
        raise GitError("No merge is currently in progress.", 400)
    _run(["merge", "--abort"], cwd=repo_path)
    return {"message": "Merge aborted.", "status": get_status(repo_path)}


def test_github_connection() -> Dict[str, Any]:
    """Check GitHub reachability using ``git ls-remote`` (no GitHub API call)."""
    url = "https://github.com/octocat/Hello-World.git"
    try:
        res = _run(
            ["ls-remote", url, "HEAD"],
            network=True,
            timeout=45,
        )
    except GitError as exc:
        raise _network_error(exc)
    reachable = "HEAD" in res.stdout
    if not reachable:
        raise GitError("GitHub responded, but the connectivity probe returned no data.", 400)
    if _stored_token():
        message = "GitHub is reachable and your saved token was accepted."
    else:
        message = (
            "GitHub is reachable (public access). Add a token for private "
            "repositories and pushes."
        )
    return {"ok": True, "message": message}
