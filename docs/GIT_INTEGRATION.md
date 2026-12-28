# Git Workspace Integration

Date: 2026-12-28
Routes: `/git` (frontend), `/api/git/*` (backend)

## Overview

The Git workspace lets you manage real Git repositories entirely from the
elevyn.log UI without leaving the local-first environment. You can:

- **Clone a GitHub repository** over HTTPS into the managed workspace
  (`backend/workspace/repos/<slug>`) — public repositories work without a
  token; private repositories and pushes use a saved GitHub personal access
  token.
- **Import an existing local repository** in place (the folder containing
  `.git`). Files are never copied, moved, deleted or executed by elevyn.log.
- **Work with changes**: working-tree status, per-file diffs (staged, unstaged,
  untracked, conflicted and binary/new-file previews), stage / unstage /
  stage-all / unstage-all, discard unstaged changes (with confirmation), and
  commit with an optional "stage all before committing" toggle.
- **Browse history**: paginated commit list (30 per page) with branch/ref
  badges, commit details (message body, author, committer, files changed with
  line counts) and the full patch.
- **Manage branches**: list with current/upstream/last-commit info, create
  (optionally switching to it), switch, delete, and force-delete after a
  confirmation when Git reports the branch is not fully merged.
- **Sync with origin**: fetch, pull (`fast-forward only` or `merge`),
  push (with upstream tracking), force push via `--force-with-lease` behind a
  confirmation in the Manage dialog, abort an in-progress merge, and change
  the `origin` URL.
- **Manage repositories**: rename display name, update `origin`, remove the
  registration (never deletes files), or delete the managed clone folder.

The selected repository is persisted in the URL as `?repo=<id>` so reloading
the page restores it.

## UI structure (`frontend/src/app/git/page.tsx`, `frontend/src/components/git/`)

| File | Purpose |
|------|---------|
| `app/git/page.tsx` | Shell, data orchestration, dialogs, toolbar, tabs, URL sync, race-safe async handlers |
| `components/git/repo-list.tsx` | Repository list with branch/clean/ahead/behind indicators, Add and GitHub connection buttons |
| `components/git/changes-tab.tsx` | Commit form, conflicts/staged/unstaged/untracked sections, diff panel, merge banner |
| `components/git/history-tab.tsx` | Commit list with "Load more", commit detail with files and patch |
| `components/git/branches-tab.tsx` | Create branch form, branch rows with Switch / Delete |
| `components/git/diff-view.tsx` | Diff viewer with old/new line numbers and add/delete/hunk/meta colouring; binary, truncated and empty states |
| `components/git/git-dialogs.tsx` | Modal shell; Add repository (Clone GitHub / Import local), GitHub connection, Manage repository |
| `components/git/notice.tsx`, `utils.ts` | Shared success / error / info notice and formatting helpers |

## Backend (`backend/app/api/git.py`, `backend/app/services/git_service.py`)

### Data model

- Schema version 7 adds the `git_repositories` table (`backend/app/db/schema.py`,
  CRUD in `backend/app/db/git_repositories.py`, migration `(7,
  "git_repositories")`). Stored fields: `id`, `name`, `slug`, `path`,
  `remote_url`, `provider`, `default_branch`, `managed`, `last_synced_at`,
  `created_at`, `updated_at`.
- Runtime data lives under the backend working directory:
  - `workspace/repos/` — managed clones (`GIT_REPOS_ROOT`).
  - `workspace/git/credentials.json` — GitHub token store and
    `no-hooks/` (`GIT_DATA_DIR`). Both are ignored by Git via
    `backend/workspace/` in `.gitignore`.
- Removing a repository with `delete_files=true` is only allowed for managed
  clones whose resolved path is a strict descendant of the managed root.
  Imported local repositories are never deleted from disk.

### API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/git/status` | Git availability/version, auth status, repos root, repository count |
| GET | `/api/git/auth` | GitHub token status (never the token) |
| POST | `/api/git/auth` | Save a GitHub token locally |
| DELETE | `/api/git/auth` | Remove the saved token |
| POST | `/api/git/auth/test` | Connectivity probe via `git ls-remote` to a public GitHub repo |
| GET | `/api/git/repositories` | List registered repositories with status summaries |
| POST | `/api/git/repositories/clone` | Clone an HTTPS GitHub URL into the managed workspace |
| POST | `/api/git/repositories/import` | Register an existing local working tree |
| GET | `/api/git/repositories/{id}` | Repository detail, availability and full status |
| PATCH | `/api/git/repositories/{id}` | Rename display name |
| DELETE | `/api/git/repositories/{id}?delete_files=false` | Unregister (optionally delete managed clone) |
| GET | `/api/git/repositories/{id}/status` | Working-tree status |
| GET | `/api/git/repositories/{id}/diff?path=&scope=` | Diff for `staged`, `unstaged` or `untracked` |
| POST | `/api/git/repositories/{id}/stage` | Stage paths or `{ "all": true }` |
| POST | `/api/git/repositories/{id}/unstage` | Unstage paths or `{ "all": true }` |
| POST | `/api/git/repositories/{id}/discard` | Discard unstaged changes to paths |
| POST | `/api/git/repositories/{id}/commit` | Commit staged (or all) changes with a message |
| GET | `/api/git/repositories/{id}/commits?limit=&skip=` | Commit history for the current branch |
| GET | `/api/git/repositories/{id}/commits/{sha}` | Commit details and patch |
| GET | `/api/git/repositories/{id}/branches` | Local branches, current flag, detached state |
| POST | `/api/git/repositories/{id}/branches` | Create branch (optional checkout) |
| POST | `/api/git/repositories/{id}/branches/checkout` | Switch branch |
| DELETE | `/api/git/repositories/{id}/branches?name=&force=` | Delete branch |
| POST | `/api/git/repositories/{id}/fetch` | Fetch from origin |
| POST | `/api/git/repositories/{id}/pull` | Pull with `ff-only` or `merge` strategy |
| POST | `/api/git/repositories/{id}/push` | Push current branch (`set_upstream`, `force`) |
| PATCH | `/api/git/repositories/{id}/remote` | Set `origin` to an HTTPS GitHub URL |
| POST | `/api/git/repositories/{id}/merge/abort` | Abort an in-progress merge |

Request models (Pydantic validation) live in `backend/app/models/git.py`.

## Security model

- **Local-first**: the backend binds `127.0.0.1`; CORS remains restricted to
  the configured frontend origin. Outbound network traffic only happens on
  explicit Git operations (clone, fetch, pull, push, remote auth/connection
  test), and only against GitHub over HTTPS.
- **URL restrictions**: clone and remote-update URLs must be HTTPS
  `github.com` repository URLs (`https://github.com/owner/repo[.git]`, no
  embedded credentials, query, fragment or custom port). Other transports
  (ssh, git, file, http) are rejected for clone/remote update. Imported local
  repositories keep their existing remotes (including local test remotes)
  until the user changes them.
- **Subprocess safety**: Git is always invoked with an argument list and
  `shell=False`. Inherited `GIT_*` environment variables are stripped;
  `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, editor/sequence editor
  no-ops, `LC_ALL=C` and Windows `CREATE_NO_WINDOW` are set. Hooks,
  fsmonitor, external diff drivers, pagers and protocol extensions are
  disabled per invocation (`core.hooksPath` points at the empty `no-hooks`
  folder, `credential.helper=`). Operations have timeouts (local 60 s,
  network 180 s, clone 600 s) and output size caps.
- **Token handling**: tokens are stored only in
  `workspace/git/credentials.json` (gitignored, best-effort mode `0600`,
  atomic write). APIs never return the token — `GET /api/git/auth` returns
  only `configured`, `host`, `username`, `updated_at`. Tokens are passed to
  Git through `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_0=http.https://github.com/.extraheader`/
  `GIT_CONFIG_VALUE_0=AUTHORIZATION: basic ...` environment entries, never
  in `.git/config` or command-line arguments. All Git output is redacted for
  the stored token, its Basic-auth encoding and embedded URL credentials
  before reaching the client or database. Remote URLs saved on import strip
  any embedded `user:pass@` credentials.
- **Concurrency**: operations on one repository are serialized with a
  per-repository lock; a concurrent operation receives HTTP 409 with a clear
  message instead of queueing indefinitely.
- **Files are never executed**; hooks are disabled and the Git page only
  shows repository state, diffs and history.

## Verification

### Automated (offline-safe)

`backend/tests/test_git.py` covers 12 tests (several with many sub-steps)
against temporary repositories and local bare remotes; the full backend suite
is **61 passed**:

```powershell
cd backend
.venv\Scripts\python.exe -m pytest -q
```

Coverage highlights: GitHub URL validation and clone rejection without side
effects, import/stage/commit/history/discard flows (including binary/untracked
diff previews and renames), import credential sanitization, unborn repository
first commit, branch create/checkout/delete and force-delete requirements,
fetch/pull/push/merge/conflict/abort against a local bare remote, remote
removal safety (`delete_files` only for managed clones), token storage and
redaction, 409 lock conflict, and rename.

### Live browser verification (2026-12-28)

Environment: backend on `127.0.0.1:8000` (git 2.55.0.windows.3), frontend dev
server on `localhost:3000`, in-app Chromium browser, temporary repositories
outside the project plus a public GitHub clone.

| Flow | Result |
|------|--------|
| Empty workspace load | `/git` rendered empty state, 12 nav items, Git active, no console errors, no horizontal overflow |
| Add repository validation | Empty clone URL and empty import path produce inline errors |
| Import local repo | Imported `local-repo`, auto-selected, URL `?repo=1`, branch pill `main`, clean badge, success notice |
| Status + diffs | Refresh showed 3 changed files; README diff (modified), `src/app.ts` diff (inline add/delete), untracked `new-file.txt` preview (`--- /dev/null`) rendered with line numbers and diff-kind styling |
| Stage / unstage / stage-all | Single-file stage moved the file to Staged and reconciled the open diff scope from Unstaged to Staged; unstage moved it back; Stage all staged all 3 files |
| Discard | Confirmed discard removed README.md from changes and reverted file content on disk (verified via `git status`/file read) |
| Commit | Committed one staged file: message box cleared, notice `Committed be3bc40: Add new file from UI`, history count updated; second commit used **Stage all changes before committing** with a multi-line message |
| History | Commit list showed ref badges (`HEAD -> main`, `origin/main`), opening commits displayed body, author, files changed and patch (new-file patch for second commit) |
| Branches | Created `feature/test` with checkout (branch pill and current badge updated), switched back to `main`, created `temp-unmerged`, committed on it via shell, switched back, first delete raised the force-delete confirm and force-deleted it |
| Fetch / Pull / Push (local bare remote) | Fetch reported ahead 2 / behind 1; ff-only pull failed with Git's diverged message (error notice shown, status still correct); merge pull created a merge commit and cleaned ahead/behind; push reported `Pushed branch 'main' to origin.` and remote log contained the merged commits |
| Merge conflict + abort | Pulling a conflicting remote commit showed the error output, toolbar and banner **Abort merge** buttons, merge banner, Conflicts (1) section and combined diff (`diff --cc`, conflict markers); abort restored clean state |
| Manage dialog | Rename updated heading and repo list; non-GitHub remote URL was rejected with `Only HTTPS GitHub URLs are supported`; valid GitHub URL updated the remote link |
| GitHub connection dialog | Empty-token validation; fake token save showed Configured badge, cleared input, token never present in DOM; Test connection failed with helpful hint for invalid credentials; Remove token restored Public only and `credentials.json` contained `{}` |
| Clone from GitHub (public) | Cloned `https://github.com/octocat/Hello-World` into `backend/workspace/repos/hello-world`, selected it (`?repo=2`, branch `master`, clean, managed badge) |
| Remove safety | Manage showed no "Delete clone" option for the imported repo; removing it left the local folder on disk and cleared `?repo=`; deleting the managed clone removed its folder from disk and the API listed 0 repositories afterwards |
| Reload persistence | `/git?repo=1` reload restored the selected repo and active nav item |

Test repositories were created under `%TEMP%\opencode` and removed after
testing; the live database was left with zero registered repositories and no
saved token.

## Known limitations

- **GitHub-only remote management**: clone and remote URL updates accept only
  HTTPS GitHub URLs. Other hosts (GitLab, Bitbucket, self-hosted) and SSH
  remotes cannot be added through the UI, though imported repositories with
  existing remotes continue to sync through those remotes until changed.
- **Token scope**: the saved token is a single global GitHub credential (one
  host, one username); there is no per-repository token selection or OAuth
  device flow.
- **Supported Git surface**: status, diffs, staging, discard, commit, log,
  branch create/switch/delete, fetch, pull (ff-only/merge), push, force push
  with lease, merge abort, remote URL, rename and remove. Rebase, cherry-pick,
  tags, stash, conflict resolution editor, submodules/LFS and multi-remote
  management are not exposed in the UI. A repository left mid-rebase or
  mid-cherry-pick must be finished or aborted in a terminal (the UI displays
  a notice for those states).
- **Conflict resolution**: conflicted files are listed and stageable, and the
  merge can be aborted; conflicts themselves must be edited in an external
  editor.
- **File content editing**: the UI changes working-tree files externally (in
  your editor) and refreshes status; it is not a code editor.
- **Clone size/timeouts**: clone uses the standard Git CLI with a 600 s
  timeout and no partial-clone filters; very large repositories may take a
  while and the UI shows a loading state without cancel support.
- **Hooks disabled by design**: commits and merges run with hooks disabled
  (`core.hooksPath` = empty folder), so repository hooks do not run.
- **Local remotes**: imported repos with local-path remotes can fetch/pull/push
  (used in tests), but the "Origin remote URL" field in Manage only accepts
  GitHub HTTPS URLs.
