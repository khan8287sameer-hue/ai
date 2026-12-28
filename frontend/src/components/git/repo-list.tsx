"use client";

import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleDot,
  FolderGit2,
  GitBranch,
  KeyRound,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GitRepositoryEntry } from "@/lib/api";
import { providerLabel } from "./utils";

interface RepoListProps {
  repos: GitRepositoryEntry[];
  loading: boolean;
  selectedId: number | null;
  authConfigured: boolean;
  onSelect: (repoId: number) => void;
  onAdd: () => void;
  onOpenAuth: () => void;
}

export function RepoList({
  repos,
  loading,
  selectedId,
  authConfigured,
  onSelect,
  onAdd,
  onOpenAuth,
}: RepoListProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="text-sm font-semibold text-text-primary">
            Repositories
          </h2>
          <span className="text-[11px] text-text-muted">
            {repos.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenAuth}
            aria-label="GitHub connection"
            title={
              authConfigured
                ? "GitHub connection: token saved"
                : "GitHub connection: no token saved"
            }
            data-testid="git-open-auth"
            data-configured={authConfigured ? "true" : "false"}
            className="relative px-2"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span
              className={cn(
                "absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-surface",
                authConfigured ? "bg-neon-green" : "bg-text-muted"
              )}
              aria-hidden="true"
            />
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={onAdd}
            data-testid="git-open-add"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2 p-3" data-testid="git-repos-loading">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="h-14 animate-pulse rounded-lg border border-border bg-black-deep/60"
            />
          ))}
        </div>
      ) : repos.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-8 text-center">
          <FolderGit2
            className="mb-2 h-8 w-8 text-text-muted"
            aria-hidden="true"
          />
          <p className="text-xs font-medium text-text-primary">
            No repositories yet
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
            Clone a GitHub repository or import a local Git project to get
            started.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={onAdd}
            data-testid="git-empty-add"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add repository
          </Button>
        </div>
      ) : (
        <ul className="space-y-1 p-2" data-testid="git-repo-list">
          {repos.map(({ repository: repo, status }) => {
            const selected = repo.id === selectedId;
            return (
              <li key={repo.id}>
                <button
                  type="button"
                  onClick={() => onSelect(repo.id)}
                  aria-current={selected ? "true" : undefined}
                  data-testid={`git-repo-item-${repo.id}`}
                  className={cn(
                    "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
                    selected
                      ? "border-neon-green/40 bg-neon-green/[0.07]"
                      : "border-transparent hover:border-border hover:bg-surface-hover"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-sm font-medium",
                        selected ? "text-neon-green" : "text-text-primary"
                      )}
                      title={repo.name}
                    >
                      {repo.name}
                    </span>
                    <span className="shrink-0 rounded border border-border bg-black-deep px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-text-muted">
                      {providerLabel(repo.provider)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                    {!status.available ? (
                      <span className="flex items-center gap-1 text-red-300">
                        <AlertCircle
                          className="h-3 w-3 shrink-0"
                          aria-hidden="true"
                        />
                        Unavailable
                      </span>
                    ) : (
                      <>
                        <span className="flex min-w-0 items-center gap-1 text-text-secondary">
                          <GitBranch
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="max-w-[120px] truncate font-mono">
                            {status.branch || "HEAD"}
                          </span>
                        </span>
                        {status.clean ? (
                          <span className="flex items-center gap-1 text-neon-green">
                            <CircleCheck
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            Clean
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-amber-300">
                            <CircleDot
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            {status.counts.changed}{" "}
                            {status.counts.changed === 1 ? "change" : "changes"}
                          </span>
                        )}
                        {status.ahead > 0 && (
                          <span
                            className="flex items-center gap-0.5 text-sky-300"
                            title={`${status.ahead} ahead of upstream`}
                          >
                            <ArrowUp
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            {status.ahead}
                          </span>
                        )}
                        {status.behind > 0 && (
                          <span
                            className="flex items-center gap-0.5 text-amber-300"
                            title={`${status.behind} behind upstream`}
                          >
                            <ArrowDown
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            {status.behind}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
