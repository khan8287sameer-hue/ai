"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  GitBranch,
  FolderOpen,
  KeyRound,
  Lock,
  Settings2,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  cloneGitRepository,
  deleteGitRepository,
  importGitRepository,
  pushGitRepository,
  removeGitToken,
  renameGitRepository,
  saveGitToken,
  setGitRemote,
  testGitConnection,
  type GitAuthStatus,
  type GitRepositoryDetail,
} from "@/lib/api";
import { Notice } from "./notice";
import { formatGitDate, getErrorMessage } from "./utils";

// ---------------------------------------------------------------------------
// Modal shell
// ---------------------------------------------------------------------------

interface ModalProps {
  title: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
  testId?: string;
}

function Modal({
  title,
  icon,
  onClose,
  children,
  maxWidthClass = "max-w-md",
  testId,
}: ModalProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "flex max-h-[90vh] w-full flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-2xl",
          maxWidthClass
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-center gap-2">
            {icon}
            <h2 className="truncate text-base font-semibold text-text-primary">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-text-muted"
    >
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Add repository dialog (clone GitHub / import local)
// ---------------------------------------------------------------------------

interface AddRepositoryDialogProps {
  authConfigured: boolean;
  onClose: () => void;
  onCreated: (
    detail: GitRepositoryDetail,
    kind: "clone" | "import"
  ) => void | Promise<void>;
}

export function AddRepositoryDialog({
  authConfigured,
  onClose,
  onCreated,
}: AddRepositoryDialogProps) {
  const [tab, setTab] = useState<"clone" | "import">("clone");
  const [cloneUrl, setCloneUrl] = useState("");
  const [cloneName, setCloneName] = useState("");
  const [cloneToken, setCloneToken] = useState("");
  const [importPath, setImportPath] = useState("");
  const [importName, setImportName] = useState("");
  const [busy, setBusy] = useState<"clone" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const handleClone = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const url = cloneUrl.trim();
    if (!url) {
      setError("Enter a GitHub repository URL.");
      return;
    }
    setBusy("clone");
    setError(null);
    try {
      const created = await cloneGitRepository({
        url,
        name: cloneName.trim() || undefined,
        token: cloneToken.trim() || undefined,
      });
      await onCreated(created, "clone");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to clone repository."));
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const path = importPath.trim();
    if (!path) {
      setError("Enter the path to a local Git repository.");
      return;
    }
    setBusy("import");
    setError(null);
    try {
      const created = await importGitRepository({
        path,
        name: importName.trim() || undefined,
      });
      await onCreated(created, "import");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to import repository."));
    } finally {
      setBusy(null);
    }
  };

  const switchTab = (next: "clone" | "import") => {
    if (busy) return;
    setTab(next);
    setError(null);
  };

  return (
    <Modal
      title="Add repository"
      icon={<GitBranch className="h-4 w-4 text-neon-green" />}
      onClose={close}
      testId="git-add-dialog"
    >
      <div
        role="tablist"
        aria-label="Repository source"
        className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-border bg-black-deep p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "clone"}
          data-testid="git-add-tab-clone"
          onClick={() => switchTab("clone")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors",
            tab === "clone"
              ? "bg-neon-green/10 text-neon-green"
              : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          )}
        >
          <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
          Clone GitHub
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "import"}
          data-testid="git-add-tab-import"
          onClick={() => switchTab("import")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors",
            tab === "import"
              ? "bg-neon-green/10 text-neon-green"
              : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          )}
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Import local
        </button>
      </div>

      {error && (
        <Notice kind="error" className="mb-4">
          {error}
        </Notice>
      )}

      {tab === "clone" ? (
        <form onSubmit={handleClone} className="space-y-3">
          <div>
            <FieldLabel htmlFor="git-clone-url">GitHub repository URL</FieldLabel>
            <Input
              id="git-clone-url"
              data-testid="git-clone-url-input"
              value={cloneUrl}
              onChange={(event) => setCloneUrl(event.target.value)}
              placeholder="https://github.com/owner/repo"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={busy !== null}
            />
          </div>
          <div>
            <FieldLabel htmlFor="git-clone-name">
              Display name (optional)
            </FieldLabel>
            <Input
              id="git-clone-name"
              data-testid="git-clone-name-input"
              value={cloneName}
              onChange={(event) => setCloneName(event.target.value)}
              placeholder="Defaults to the repository name"
              autoComplete="off"
              disabled={busy !== null}
            />
          </div>
          <div>
            <FieldLabel htmlFor="git-clone-token">
              GitHub token (optional)
            </FieldLabel>
            <Input
              id="git-clone-token"
              data-testid="git-clone-token-input"
              type="password"
              value={cloneToken}
              onChange={(event) => setCloneToken(event.target.value)}
              placeholder="ghp_... or github_pat_..."
              autoComplete="off"
              spellCheck={false}
              disabled={busy !== null}
            />
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-muted">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {authConfigured
                  ? "A saved GitHub token is used automatically unless you enter a different one here."
                  : "Only needed for private repositories. Stored locally and never shown again."}
              </span>
            </p>
          </div>
          <div className="rounded-lg border border-border bg-black-deep/60 p-3 text-[11px] leading-relaxed text-text-secondary">
            The repository is cloned over HTTPS into the managed workspace
            folder (backend/workspace/repos). Only github.com URLs are
            accepted.
          </div>
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={close}
              disabled={busy !== null}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={busy === "clone"}
              disabled={busy !== null && busy !== "clone"}
              data-testid="git-clone-submit"
            >
              {busy === "clone" ? "Cloning..." : "Clone repository"}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleImport} className="space-y-3">
          <div>
            <FieldLabel htmlFor="git-import-path">
              Local repository folder
            </FieldLabel>
            <Input
              id="git-import-path"
              data-testid="git-import-path-input"
              value={importPath}
              onChange={(event) => setImportPath(event.target.value)}
              placeholder={"C:\\Users\\you\\projects\\my-repo"}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={busy !== null}
            />
          </div>
          <div>
            <FieldLabel htmlFor="git-import-name">
              Display name (optional)
            </FieldLabel>
            <Input
              id="git-import-name"
              data-testid="git-import-name-input"
              value={importName}
              onChange={(event) => setImportName(event.target.value)}
              placeholder="Defaults to the folder name"
              autoComplete="off"
              disabled={busy !== null}
            />
          </div>
          <div className="rounded-lg border border-border bg-black-deep/60 p-3 text-[11px] leading-relaxed text-text-secondary">
            Registers an existing local Git working tree in place. Files are
            never copied, moved, deleted or executed by elevyn.log, and the
            folder must be the repository root (the folder containing .git).
          </div>
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={close}
              disabled={busy !== null}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={busy === "import"}
              disabled={busy !== null && busy !== "import"}
              data-testid="git-import-submit"
            >
              {busy === "import" ? "Importing..." : "Import repository"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// GitHub connection dialog
// ---------------------------------------------------------------------------

interface GitHubAuthDialogProps {
  auth: GitAuthStatus;
  onClose: () => void;
  onChanged: (auth: GitAuthStatus) => void;
}

export function GitHubAuthDialog({
  auth,
  onClose,
  onChanged,
}: GitHubAuthDialogProps) {
  const [token, setToken] = useState("");
  const [username, setUsername] = useState(
    auth.username || "x-access-token"
  );
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!token.trim()) {
      setError("Enter a GitHub personal access token.");
      return;
    }
    setBusy("save");
    setError(null);
    setSuccess(null);
    try {
      const updated = await saveGitToken(
        token.trim(),
        username.trim() || undefined
      );
      onChanged(updated);
      setToken("");
      setSuccess("GitHub token saved locally.");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to save token."));
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy("test");
    setError(null);
    setSuccess(null);
    try {
      const result = await testGitConnection();
      setSuccess(result.message);
    } catch (err) {
      setError(getErrorMessage(err, "GitHub connection test failed."));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    if (
      !window.confirm(
        "Remove the saved GitHub token from this machine? Private repository access and pushes will stop working until a new token is saved."
      )
    ) {
      return;
    }
    setBusy("remove");
    setError(null);
    setSuccess(null);
    try {
      const updated = await removeGitToken();
      onChanged(updated);
      setSuccess("Saved GitHub token removed.");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to remove token."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title="GitHub connection"
      icon={<KeyRound className="h-4 w-4 text-neon-green" />}
      onClose={close}
      testId="git-auth-dialog"
      maxWidthClass="max-w-lg"
    >
      <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border bg-black-deep px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "h-2.5 w-2.5 shrink-0 rounded-full",
              auth.configured ? "bg-neon-green" : "bg-text-muted"
            )}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-xs font-medium text-text-primary">
              {auth.configured ? "Token saved" : "No token saved"}
            </p>
            <p className="truncate text-[11px] text-text-muted">
              {auth.configured
                ? `${auth.host} · updated ${formatGitDate(auth.updated_at)}`
                : "Public repositories can be cloned without a token."}
            </p>
          </div>
        </div>
        <Badge
          variant={auth.configured ? "success" : "secondary"}
          className="shrink-0 text-[10px]"
          data-testid="git-auth-status-badge"
        >
          {auth.configured ? "Configured" : "Public only"}
        </Badge>
      </div>

      {error && (
        <Notice kind="error" className="mb-4">
          {error}
        </Notice>
      )}
      {success && (
        <Notice kind="success" className="mb-4">
          {success}
        </Notice>
      )}

      <form onSubmit={handleSave} className="space-y-3">
        <div>
          <FieldLabel htmlFor="git-auth-token">
            Personal access token
          </FieldLabel>
          <Input
            id="git-auth-token"
            data-testid="git-auth-token-input"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={
              auth.configured
                ? "Enter a new token to replace the saved one"
                : "ghp_... or github_pat_..."
            }
            autoComplete="off"
            spellCheck={false}
            disabled={busy !== null}
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
            Classic tokens need the repo scope; fine-grained tokens need
            Contents read/write access to the repositories you want to use.
          </p>
        </div>
        <div>
          <FieldLabel htmlFor="git-auth-username">
            Token username (optional)
          </FieldLabel>
          <Input
            id="git-auth-username"
            data-testid="git-auth-username-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="x-access-token"
            autoComplete="off"
            spellCheck={false}
            disabled={busy !== null}
          />
        </div>
        <div className="rounded-lg border border-border bg-black-deep/60 p-3 text-[11px] leading-relaxed text-text-secondary">
          Stored only on this machine in backend/workspace/git/credentials.json
          (gitignored). The token is handed to Git through environment
          variables, never written to .git/config or command arguments, and
          never returned by the API.
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={handleRemove}
            disabled={!auth.configured || busy !== null}
            isLoading={busy === "remove"}
            data-testid="git-auth-remove"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove token
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleTest}
              isLoading={busy === "test"}
              disabled={busy !== null && busy !== "test"}
              data-testid="git-auth-test"
            >
              {busy === "test" ? "Testing..." : "Test connection"}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={busy === "save"}
              disabled={busy !== null && busy !== "save"}
              data-testid="git-auth-save"
            >
              {busy === "save" ? "Saving..." : "Save token"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Manage repository dialog
// ---------------------------------------------------------------------------

interface ManageRepoDialogProps {
  detail: GitRepositoryDetail;
  onClose: () => void;
  onChanged: (message: string) => void | Promise<void>;
  onRemoved: (name: string, deletedFiles: boolean) => void | Promise<void>;
}

export function ManageRepoDialog({
  detail,
  onClose,
  onChanged,
  onRemoved,
}: ManageRepoDialogProps) {
  const repo = detail.repository;
  const [name, setName] = useState(repo.name);
  const [remote, setRemote] = useState(repo.remote_url);
  const [busy, setBusy] = useState<
    "rename" | "remote" | "force" | "remove" | "delete" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const handleRename = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const nextName = name.trim();
    if (!nextName) {
      setError("Repository name is required.");
      return;
    }
    if (nextName === repo.name) {
      setError(null);
      setSuccess("Repository name is unchanged.");
      return;
    }
    setBusy("rename");
    setError(null);
    setSuccess(null);
    try {
      await renameGitRepository(repo.id, nextName);
      setSuccess("Repository renamed.");
      await onChanged("Repository renamed.");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to rename repository."));
    } finally {
      setBusy(null);
    }
  };

  const handleRemote = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const nextRemote = remote.trim();
    if (!nextRemote) {
      setError("Enter a GitHub repository URL (https://github.com/owner/repo).");
      return;
    }
    if (nextRemote === repo.remote_url) {
      setError(null);
      setSuccess("Remote URL is unchanged.");
      return;
    }
    setBusy("remote");
    setError(null);
    setSuccess(null);
    try {
      await setGitRemote(repo.id, nextRemote);
      setSuccess("Remote 'origin' updated.");
      await onChanged("Remote 'origin' updated.");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to update remote URL."));
    } finally {
      setBusy(null);
    }
  };

  const handleForcePush = async () => {
    if (busy) return;
    if (
      !window.confirm(
        `Force push the current branch of '${repo.name}' to origin?\n\nThis uses --force-with-lease and rewrites the remote branch. Remote commits you have not fetched will not be overwritten silently.`
      )
    ) {
      return;
    }
    setBusy("force");
    setError(null);
    setSuccess(null);
    try {
      const result = await pushGitRepository(repo.id, {
        force: true,
        set_upstream: true,
      });
      setSuccess(result.message);
      await onChanged(result.message);
    } catch (err) {
      setError(getErrorMessage(err, "Force push failed."));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (deleteFiles: boolean) => {
    if (busy) return;
    const message = deleteFiles
      ? `Delete the clone '${repo.name}' from disk and remove it from elevyn.log?\n\nAll local files in the managed clone folder are permanently deleted. The GitHub repository itself is not affected.`
      : `Remove '${repo.name}' from elevyn.log?\n\nNo files are deleted from disk.`;
    if (!window.confirm(message)) return;
    setBusy(deleteFiles ? "delete" : "remove");
    setError(null);
    setSuccess(null);
    try {
      await deleteGitRepository(repo.id, deleteFiles);
      await onRemoved(repo.name, deleteFiles);
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          deleteFiles
            ? "Unable to delete repository files."
            : "Unable to remove repository."
        )
      );
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Manage repository"
      icon={<Settings2 className="h-4 w-4 text-neon-green" />}
      onClose={close}
      testId="git-manage-dialog"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5">
        <div className="min-w-0">
          <p className="break-all font-mono text-[11px] text-text-muted">
            {repo.path}
          </p>
          <p className="mt-1 text-[11px] text-text-muted">
            {repo.managed
              ? "Managed clone inside the elevyn.log workspace folder."
              : "Imported local repository. elevyn.log only stores its path and never deletes it from disk."}
          </p>
        </div>

        {error && <Notice kind="error">{error}</Notice>}
        {success && <Notice kind="success">{success}</Notice>}

        <form onSubmit={handleRename} className="space-y-2">
          <FieldLabel htmlFor="git-manage-name">Display name</FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="git-manage-name"
              data-testid="git-manage-name-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              disabled={busy !== null}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="sm:h-10 sm:px-4"
              isLoading={busy === "rename"}
              disabled={busy !== null && busy !== "rename"}
              data-testid="git-manage-name-save"
            >
              Save name
            </Button>
          </div>
        </form>

        <form onSubmit={handleRemote} className="space-y-2">
          <FieldLabel htmlFor="git-manage-remote">
            Origin remote URL
          </FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="git-manage-remote"
              data-testid="git-manage-remote-input"
              value={remote}
              onChange={(event) => setRemote(event.target.value)}
              placeholder="https://github.com/owner/repo"
              autoComplete="off"
              spellCheck={false}
              disabled={busy !== null}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="sm:h-10 sm:px-4"
              isLoading={busy === "remote"}
              disabled={busy !== null && busy !== "remote"}
              data-testid="git-manage-remote-save"
            >
              Save remote
            </Button>
          </div>
          <p className="text-[11px] leading-relaxed text-text-muted">
            Only HTTPS GitHub URLs are accepted. Credentials are never stored in
            the URL.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleForcePush}
            isLoading={busy === "force"}
            disabled={busy !== null || !repo.remote_url}
            data-testid="git-manage-force-push"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {busy === "force"
              ? "Force pushing..."
              : "Force push current branch (--force-with-lease)"}
          </Button>
        </form>

        <div className="rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
          <div className="mb-1 flex items-center gap-1.5">
            <ShieldAlert
              className="h-3.5 w-3.5 text-red-300"
              aria-hidden="true"
            />
            <h3 className="text-xs font-semibold text-red-300">Danger zone</h3>
          </div>
          <p className="mb-3 text-[11px] leading-relaxed text-text-secondary">
            Removing a repository only unregisters it from elevyn.log. Imported
            local folders are never deleted from disk.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => handleRemove(false)}
              isLoading={busy === "remove"}
              disabled={busy !== null && busy !== "remove"}
              data-testid="git-manage-remove"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {busy === "remove" ? "Removing..." : "Remove from elevyn.log"}
            </Button>
            {repo.managed && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => handleRemove(true)}
                isLoading={busy === "delete"}
                disabled={busy !== null && busy !== "delete"}
                data-testid="git-manage-delete"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === "delete" ? "Deleting..." : "Delete clone and remove"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
