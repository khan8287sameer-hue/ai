"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Check,
  GitCommitHorizontal,
  GitMerge,
  Minus,
  Plus,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  GitDiff,
  GitDiffScope,
  GitFileChange,
  GitStatus,
} from "@/lib/api";
import { DiffViewer } from "./diff-view";

interface ChangesTabProps {
  status: GitStatus;
  busy: string | null;
  diffTarget: { path: string; scope: GitDiffScope } | null;
  diff: GitDiff | null;
  diffLoading: boolean;
  onSelectDiff: (path: string, scope: GitDiffScope) => void;
  onCloseDiff: () => void;
  onStage: (paths: string[], all?: boolean) => void;
  onUnstage: (paths: string[], all?: boolean) => void;
  onDiscard: (paths: string[]) => void;
  onCommit: (message: string, stageAll: boolean) => Promise<boolean>;
  onAbortMerge: () => void;
}

const KIND_STYLES: Record<string, string> = {
  added: "border-neon-green/30 bg-neon-green/10 text-neon-green",
  modified: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  deleted: "border-status-disconnected/30 bg-status-disconnected/10 text-red-300",
  renamed: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  copied: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  typechange: "border-violet-400/30 bg-violet-400/10 text-violet-300",
  conflicted: "border-status-disconnected/30 bg-status-disconnected/10 text-red-300",
  untracked: "border-border bg-surface text-text-secondary",
  changed: "border-border bg-surface text-text-secondary",
};

const KIND_LETTERS: Record<string, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  typechange: "T",
  conflicted: "U",
  untracked: "?",
  changed: "M",
};

function scopeLabel(scope: GitDiffScope): string {
  if (scope === "staged") return "Staged changes";
  if (scope === "untracked") return "New file (untracked)";
  return "Unstaged changes";
}

function RowAction({
  label,
  onClick,
  disabled,
  tone = "default",
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "accent" | "danger";
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors disabled:pointer-events-none disabled:opacity-40",
        tone === "danger" && "hover:bg-status-disconnected/15 hover:text-red-300",
        tone === "accent" && "hover:bg-neon-green/15 hover:text-neon-green",
        tone === "default" && "hover:bg-surface-hover hover:text-text-primary"
      )}
    >
      {children}
    </button>
  );
}

function FileRow({
  file,
  scope,
  active,
  disabled,
  onView,
  children,
}: {
  file: GitFileChange;
  scope: GitDiffScope;
  active: boolean;
  disabled: boolean;
  onView: (path: string, scope: GitDiffScope) => void;
  children?: ReactNode;
}) {
  const parts = file.path.split("/");
  const base = parts[parts.length - 1];
  const dir = parts.slice(0, -1).join("/");
  return (
    <li
      className={cn(
        "flex items-center gap-1 rounded-md border pr-1 transition-colors",
        active
          ? "border-neon-green/40 bg-neon-green/[0.06]"
          : "border-transparent hover:border-border hover:bg-surface-hover/60"
      )}
      data-testid={`git-file-row-${scope}-${file.path}`}
    >
      <button
        type="button"
        onClick={() => onView(file.path, scope)}
        disabled={disabled}
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left disabled:opacity-60"
        title={`View diff for ${file.path}`}
        data-testid={`git-file-${scope}-${file.path}`}
      >
        <span
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-bold",
            KIND_STYLES[file.kind] ?? KIND_STYLES.changed
          )}
          title={file.kind}
        >
          {KIND_LETTERS[file.kind] ?? "M"}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-primary">
          {dir && <span className="text-text-muted">{dir}/</span>}
          {base}
        </span>
        {file.original_path && scope === "staged" && (
          <span
            className="hidden max-w-[45%] min-w-0 truncate font-mono text-[10px] text-text-muted sm:inline"
            title={`Renamed from ${file.original_path}`}
          >
            &larr; {file.original_path}
          </span>
        )}
      </button>
      <div className="flex shrink-0 items-center gap-0.5">{children}</div>
    </li>
  );
}

function FileSection({
  title,
  toneClass,
  count,
  action,
  hint,
  children,
  testId,
}: {
  title: string;
  toneClass: string;
  count: number;
  action?: ReactNode;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section data-testid={testId}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3
          className={cn(
            "text-[11px] font-semibold uppercase tracking-wider",
            toneClass
          )}
        >
          {title}{" "}
          <span className="font-normal text-text-muted">({count})</span>
        </h3>
        {action}
      </div>
      {hint && (
        <p className="mb-1.5 text-[11px] leading-relaxed text-text-muted">
          {hint}
        </p>
      )}
      <ul className="space-y-0.5">{children}</ul>
    </section>
  );
}

export function ChangesTab({
  status,
  busy,
  diffTarget,
  diff,
  diffLoading,
  onSelectDiff,
  onCloseDiff,
  onStage,
  onUnstage,
  onDiscard,
  onCommit,
  onAbortMerge,
}: ChangesTabProps) {
  const [message, setMessage] = useState("");
  const [stageAll, setStageAll] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const diffPanelRef = useRef<HTMLDivElement | null>(null);

  const isBusy = busy !== null;

  const targetKey = diffTarget
    ? `${diffTarget.scope}:${diffTarget.path}`
    : "";

  useEffect(() => {
    if (
      targetKey &&
      typeof window !== "undefined" &&
      window.innerWidth < 1024
    ) {
      diffPanelRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [targetKey]);

  const hasChanges = !status.clean;
  const hasWorkingChanges =
    status.unstaged.length + status.untracked.length + status.conflicted.length >
    0;
  const canCommit =
    message.trim().length > 0 &&
    (status.staged.length > 0 || (stageAll && hasWorkingChanges));

  const handleCommitSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy === "commit") return;
    const trimmed = message.trim();
    if (!trimmed) {
      setFormError("Enter a commit message.");
      return;
    }
    if (status.staged.length === 0 && !(stageAll && hasWorkingChanges)) {
      setFormError(
        "Nothing is staged. Stage files first or enable staging all changes."
      );
      return;
    }
    setFormError(null);
    const ok = await onCommit(trimmed, stageAll);
    if (ok) {
      setMessage("");
      setStageAll(false);
    }
  };

  const handleDiscard = (file: GitFileChange) => {
    if (
      !window.confirm(
        `Discard all unstaged changes to '${file.path}'? This cannot be undone.`
      )
    ) {
      return;
    }
    onDiscard([file.path]);
  };

  if (!hasChanges) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-12 text-center"
        data-testid="git-clean-state"
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-neon-green/30 bg-neon-green/10">
          <Check className="h-6 w-6 text-neon-green" aria-hidden="true" />
        </div>
        <h3 className="text-sm font-semibold text-text-primary">
          Working tree clean
        </h3>
        <p className="mt-1 max-w-sm px-4 text-xs leading-relaxed text-text-muted">
          Nothing to commit. Edit files in the repository folder, then use the
          refresh button above to see changes here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {status.state.merging && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2.5"
          data-testid="git-merge-banner"
        >
          <div className="flex min-w-0 items-start gap-2">
            <GitMerge
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
              aria-hidden="true"
            />
            <p className="text-[11px] leading-relaxed text-amber-200">
              A merge is in progress. Resolve conflicted files in your editor,
              stage them, and commit to conclude the merge &mdash; or abort it.
            </p>
          </div>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={onAbortMerge}
            disabled={isBusy}
            data-testid="git-abort-merge-banner"
          >
            Abort merge
          </Button>
        </div>
      )}

      {(status.state.rebasing || status.state.cherry_picking) && (
        <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-200">
          {status.state.rebasing
            ? "A rebase is in progress. Finish or abort it in a terminal before committing here."
            : "A cherry-pick is in progress. Resolve conflicts, stage them, and commit to continue."}
        </div>
      )}

      {/* Commit box */}
      <form
        onSubmit={handleCommitSubmit}
        className="rounded-lg border border-border bg-graphite/60 p-3 sm:p-4"
        data-testid="git-commit-form"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="git-commit-message"
            className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"
          >
            <GitCommitHorizontal
              className="h-3.5 w-3.5 text-neon-green"
              aria-hidden="true"
            />
            Commit staged changes
          </label>
          <span className="text-[11px] text-text-muted">
            {status.staged.length} staged
          </span>
        </div>
        <Textarea
          id="git-commit-message"
          data-testid="git-commit-message"
          rows={2}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="Describe your changes. The first line becomes the commit subject."
          disabled={busy === "commit"}
          className="min-h-[64px] resize-y font-mono text-xs"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-text-secondary">
            <input
              type="checkbox"
              checked={stageAll}
              onChange={(event) => {
                setStageAll(event.target.checked);
                if (formError) setFormError(null);
              }}
              disabled={busy === "commit"}
              className="h-3.5 w-3.5 accent-[#00ff88]"
              data-testid="git-commit-stage-all"
            />
            Stage all changes before committing
          </label>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={busy === "commit"}
            disabled={!canCommit}
            data-testid="git-commit-submit"
          >
            {busy === "commit"
              ? "Committing..."
              : `Commit${status.staged.length > 0 ? ` (${status.staged.length})` : ""}`}
          </Button>
        </div>
        {formError && (
          <p className="mt-2 text-[11px] text-red-300" role="alert">
            {formError}
          </p>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-text-muted">
          Commits use your configured Git user.name and user.email. Hooks are
          disabled when elevyn.log runs Git.
        </p>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* File lists */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          {status.conflicted.length > 0 && (
            <FileSection
              title="Conflicts"
              toneClass="text-red-300"
              count={status.conflicted.length}
              hint="Resolve conflicts in your editor, then stage each file to mark it resolved."
              testId="git-section-conflicted"
            >
              {status.conflicted.map((file) => {
                const active =
                  diffTarget?.path === file.path &&
                  diffTarget.scope === "unstaged";
                return (
                  <FileRow
                    key={file.path}
                    file={file}
                    scope="unstaged"
                    active={active}
                    disabled={isBusy}
                    onView={onSelectDiff}
                  >
                    <RowAction
                      label={`Stage ${file.path} as resolved`}
                      tone="accent"
                      disabled={isBusy}
                      testId={`git-stage-${file.path}`}
                      onClick={() => onStage([file.path])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </RowAction>
                  </FileRow>
                );
              })}
            </FileSection>
          )}

          {status.staged.length > 0 && (
            <FileSection
              title="Staged changes"
              toneClass="text-neon-green"
              count={status.staged.length}
              testId="git-section-staged"
              action={
                <button
                  type="button"
                  onClick={() => onUnstage([], true)}
                  disabled={isBusy}
                  data-testid="git-unstage-all"
                  className="text-[11px] font-medium text-text-secondary transition-colors hover:text-neon-green disabled:opacity-40"
                >
                  Unstage all
                </button>
              }
            >
              {status.staged.map((file) => {
                const active =
                  diffTarget?.path === file.path &&
                  diffTarget.scope === "staged";
                return (
                  <FileRow
                    key={`${file.path}-${file.original_path ?? ""}`}
                    file={file}
                    scope="staged"
                    active={active}
                    disabled={isBusy}
                    onView={onSelectDiff}
                  >
                    <RowAction
                      label={`Unstage ${file.path}`}
                      disabled={isBusy}
                      testId={`git-unstage-${file.path}`}
                      onClick={() => onUnstage([file.path])}
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </RowAction>
                  </FileRow>
                );
              })}
            </FileSection>
          )}

          {status.unstaged.length > 0 && (
            <FileSection
              title="Changes"
              toneClass="text-amber-300"
              count={status.unstaged.length}
              testId="git-section-unstaged"
              action={
                <button
                  type="button"
                  onClick={() => onStage([], true)}
                  disabled={isBusy}
                  data-testid="git-stage-all"
                  className="text-[11px] font-medium text-neon-green transition-colors hover:underline disabled:opacity-40"
                >
                  Stage all
                </button>
              }
            >
              {status.unstaged.map((file) => {
                const active =
                  diffTarget?.path === file.path &&
                  diffTarget.scope === "unstaged";
                return (
                  <FileRow
                    key={file.path}
                    file={file}
                    scope="unstaged"
                    active={active}
                    disabled={isBusy}
                    onView={onSelectDiff}
                  >
                    <RowAction
                      label={`Stage ${file.path}`}
                      tone="accent"
                      disabled={isBusy}
                      testId={`git-stage-${file.path}`}
                      onClick={() => onStage([file.path])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </RowAction>
                    <RowAction
                      label={`Discard changes to ${file.path}`}
                      tone="danger"
                      disabled={isBusy}
                      testId={`git-discard-${file.path}`}
                      onClick={() => handleDiscard(file)}
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </RowAction>
                  </FileRow>
                );
              })}
            </FileSection>
          )}

          {status.untracked.length > 0 && (
            <FileSection
              title="Untracked files"
              toneClass="text-text-secondary"
              count={status.untracked.length}
              testId="git-section-untracked"
              hint="New files are not tracked by Git until they are staged."
              action={
                status.unstaged.length === 0 &&
                status.conflicted.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onStage([], true)}
                    disabled={isBusy}
                    data-testid="git-stage-all"
                    className="text-[11px] font-medium text-neon-green transition-colors hover:underline disabled:opacity-40"
                  >
                    Stage all
                  </button>
                ) : undefined
              }
            >
              {status.untracked.map((file) => {
                const active =
                  diffTarget?.path === file.path &&
                  diffTarget.scope === "untracked";
                return (
                  <FileRow
                    key={file.path}
                    file={file}
                    scope="untracked"
                    active={active}
                    disabled={isBusy}
                    onView={onSelectDiff}
                  >
                    <RowAction
                      label={`Stage ${file.path}`}
                      tone="accent"
                      disabled={isBusy}
                      testId={`git-stage-${file.path}`}
                      onClick={() => onStage([file.path])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </RowAction>
                  </FileRow>
                );
              })}
            </FileSection>
          )}
        </div>

        {/* Diff panel */}
        <div className="min-w-0 lg:col-span-7">
          {diffTarget ? (
            <div
              ref={diffPanelRef}
              id="git-diff-panel"
              data-testid="git-diff-panel"
              className="overflow-hidden rounded-md border border-border"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border bg-graphite px-3 py-2">
                <div className="min-w-0">
                  <p
                    className="truncate font-mono text-xs text-text-primary"
                    title={diffTarget.path}
                  >
                    {diffTarget.path}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">
                    {scopeLabel(diffTarget.scope)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onCloseDiff}
                  aria-label="Close diff"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <DiffViewer
                bare
                diff={diffTarget && diff ? diff.diff : ""}
                binary={diff?.binary}
                truncated={diff?.truncated}
                message={diff?.message}
                loading={diffLoading}
                emptyLabel="No differences for the selected view."
              />
            </div>
          ) : (
            <div className="hidden h-full min-h-[200px] flex-col items-center justify-center rounded-md border border-dashed border-border p-6 text-center lg:flex">
              <p className="text-xs font-medium text-text-secondary">
                Select a file to preview its diff
              </p>
              <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-text-muted">
                Click any staged, modified, conflicted or untracked file on the
                left to inspect the exact lines that changed.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
