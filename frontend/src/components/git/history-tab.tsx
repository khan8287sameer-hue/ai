"use client";

import { useEffect, useRef } from "react";
import {
  GitCommitHorizontal,
  History,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GitCommitDetail, GitCommitList } from "@/lib/api";
import { DiffViewer } from "./diff-view";
import { authorInitials, formatGitDate } from "./utils";

interface HistoryTabProps {
  history: GitCommitList | null;
  loadingMore: boolean;
  selected: GitCommitDetail | null;
  detailLoading: boolean;
  onSelectCommit: (sha: string) => void;
  onCloseDetail: () => void;
  onLoadMore: () => void;
  onReload: () => void;
}

function refBadgeClass(ref: string): string {
  if (ref.startsWith("HEAD")) {
    return "border-neon-green/40 bg-neon-green/10 text-neon-green";
  }
  if (ref.startsWith("tag:")) {
    return "border-amber-400/40 bg-amber-400/10 text-amber-300";
  }
  if (ref.includes("/")) {
    return "border-sky-400/30 bg-sky-400/10 text-sky-300";
  }
  return "border-border bg-black-deep text-text-secondary";
}

export function HistoryTab({
  history,
  loadingMore,
  selected,
  detailLoading,
  onSelectCommit,
  onCloseDetail,
  onLoadMore,
  onReload,
}: HistoryTabProps) {
  const detailPanelRef = useRef<HTMLDivElement | null>(null);
  const detailKey = selected?.sha ?? (detailLoading ? "loading" : "");

  useEffect(() => {
    if (
      detailKey &&
      typeof window !== "undefined" &&
      window.innerWidth < 1024
    ) {
      detailPanelRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [detailKey]);

  if (history === null) {
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed border-border py-10 text-center">
        <p className="text-xs text-text-secondary">
          Commit history is unavailable right now.
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          onClick={onReload}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Reload
        </Button>
      </div>
    );
  }

  if (history.total === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-12 text-center"
        data-testid="git-history-empty"
      >
        <History className="mb-3 h-10 w-10 text-text-muted" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-text-primary">
          No commits yet
        </h3>
        <p className="mt-1 max-w-xs px-4 text-xs leading-relaxed text-text-muted">
          This repository has no commits on the current branch. Stage files in
          the Changes tab and create the first commit.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Commit list */}
      <div className="min-w-0 lg:col-span-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] text-text-muted">
            {history.total} {history.total === 1 ? "commit" : "commits"} on
            this branch
          </p>
        </div>
        <ul className="space-y-1" data-testid="git-commit-list">
          {history.commits.map((commit) => {
            const active = selected?.sha === commit.sha;
            return (
              <li key={commit.sha}>
                <button
                  type="button"
                  onClick={() => onSelectCommit(commit.sha)}
                  aria-current={active ? "true" : undefined}
                  data-testid={`git-commit-${commit.short_sha}`}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                    active
                      ? "border-neon-green/40 bg-neon-green/[0.06]"
                      : "border-transparent hover:border-border hover:bg-surface-hover/60"
                  )}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-black-deep text-[10px] font-semibold text-text-secondary"
                    aria-hidden="true"
                  >
                    {authorInitials(commit.author)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-xs font-medium text-text-primary"
                      title={commit.subject}
                    >
                      {commit.subject}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-text-muted">
                      <span className="max-w-[140px] truncate">
                        {commit.author}
                      </span>
                      <span>{formatGitDate(commit.date)}</span>
                      <span className="rounded border border-border bg-black-deep px-1 font-mono text-text-secondary">
                        {commit.short_sha}
                      </span>
                    </span>
                    {commit.refs.length > 0 && (
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {commit.refs.map((ref) => (
                          <span
                            key={ref}
                            className={cn(
                              "rounded-full border px-1.5 py-0.5 text-[9px] font-medium",
                              refBadgeClass(ref)
                            )}
                          >
                            {ref}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {history.has_more && (
          <div className="mt-3 flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={onLoadMore}
              isLoading={loadingMore}
              disabled={loadingMore}
              data-testid="git-load-more-commits"
            >
              {loadingMore
                ? "Loading..."
                : `Load more (${history.commits.length} of ${history.total})`}
            </Button>
          </div>
        )}
      </div>

      {/* Commit detail */}
      <div className="min-w-0 lg:col-span-7">
        {detailLoading ? (
          <div
            ref={detailPanelRef}
            className="rounded-md border border-border bg-graphite/60 p-4"
            data-testid="git-commit-detail-loading"
          >
            <div className="mb-3 h-4 w-2/3 animate-pulse rounded bg-surface-hover" />
            <div className="mb-2 h-3 w-1/2 animate-pulse rounded bg-surface-hover" />
            <div className="h-24 animate-pulse rounded bg-surface-hover" />
          </div>
        ) : selected ? (
          <div
            ref={detailPanelRef}
            className="overflow-hidden rounded-md border border-border"
            data-testid="git-commit-detail"
          >
            <div className="flex items-start justify-between gap-2 border-b border-border bg-graphite px-3 py-3">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-semibold text-text-primary">
                  {selected.subject}
                </h3>
                <p className="mt-1 break-all font-mono text-[10px] text-text-muted">
                  {selected.sha}
                </p>
              </div>
              <button
                type="button"
                onClick={onCloseDetail}
                aria-label="Close commit details"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 border-b border-border bg-black-deep/60 p-3">
              {selected.body && (
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary">
                  {selected.body}
                </p>
              )}
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[11px] sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-wider text-text-muted">
                    Author
                  </dt>
                  <dd className="truncate text-text-secondary">
                    {selected.author}{" "}
                    <span className="text-text-muted">
                      &lt;{selected.email}&gt;
                    </span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-wider text-text-muted">
                    Authored
                  </dt>
                  <dd className="text-text-secondary">
                    {formatGitDate(selected.date)}
                  </dd>
                </div>
                {selected.committer &&
                  (selected.committer !== selected.author ||
                    selected.committer_email !== selected.email) && (
                    <div className="min-w-0">
                      <dt className="text-[10px] uppercase tracking-wider text-text-muted">
                        Committer
                      </dt>
                      <dd className="truncate text-text-secondary">
                        {selected.committer}{" "}
                        <span className="text-text-muted">
                          &lt;{selected.committer_email}&gt;
                        </span>
                      </dd>
                    </div>
                  )}
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-wider text-text-muted">
                    Committed
                  </dt>
                  <dd className="text-text-secondary">
                    {formatGitDate(selected.committed_date)}
                  </dd>
                </div>
              </dl>
              {selected.files.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    Files changed ({selected.files.length})
                  </p>
                  <ul className="space-y-0.5">
                    {selected.files.map((file) => (
                      <li
                        key={file.path}
                        className="flex items-center justify-between gap-2 rounded border border-border/60 bg-black-deep px-2 py-1 font-mono text-[11px]"
                      >
                        <span
                          className="min-w-0 flex-1 truncate text-text-secondary"
                          title={file.path}
                        >
                          {file.path}
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[10px]">
                          {file.binary ? (
                            <span className="text-text-muted">binary</span>
                          ) : (
                            <>
                              <span className="text-neon-green">
                                +{file.additions ?? 0}
                              </span>{" "}
                              <span className="text-red-300">
                                -{file.deletions ?? 0}
                              </span>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <DiffViewer
              bare
              diff={selected.diff}
              truncated={selected.truncated}
              emptyLabel="This commit has no textual patch to display (merge commit or empty change)."
            />
          </div>
        ) : (
          <div className="hidden h-full min-h-[200px] flex-col items-center justify-center rounded-md border border-dashed border-border p-6 text-center lg:flex">
            <GitCommitHorizontal
              className="mb-2 h-8 w-8 text-text-muted"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-text-secondary">
              Select a commit to inspect it
            </p>
            <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-text-muted">
              View the author, changed files with line counts, and the full
              patch for any commit in this branch.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
