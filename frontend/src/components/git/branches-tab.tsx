"use client";

import { useState, type FormEvent } from "react";
import {
  GitBranch,
  GitMerge,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { GitBranchList } from "@/lib/api";
import { formatGitDate } from "./utils";

interface BranchesTabProps {
  branches: GitBranchList | null;
  busy: string | null;
  onCreate: (name: string, checkout: boolean) => Promise<boolean>;
  onCheckout: (name: string) => void;
  onDelete: (name: string) => void;
  onReload: () => void;
}

export function BranchesTab({
  branches,
  busy,
  onCreate,
  onCheckout,
  onDelete,
  onReload,
}: BranchesTabProps) {
  const [name, setName] = useState("");
  const [checkout, setCheckout] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const isBusy = busy !== null;

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("Enter a name for the new branch.");
      return;
    }
    setFormError(null);
    const ok = await onCreate(trimmed, checkout);
    if (ok) {
      setName("");
      setCheckout(true);
    }
  };

  if (branches === null) {
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed border-border py-10 text-center">
        <p className="text-xs text-text-secondary">
          Branches are unavailable right now.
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

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-border bg-graphite/60 p-3 sm:p-4"
        data-testid="git-create-branch-form"
      >
        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <GitBranch className="h-3.5 w-3.5 text-neon-green" aria-hidden="true" />
          Create a branch
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            id="git-new-branch-name"
            data-testid="git-new-branch-input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="feature/my-change"
            autoComplete="off"
            spellCheck={false}
            disabled={busy === "branch:create"}
            aria-label="New branch name"
            className="font-mono text-xs sm:flex-1"
          />
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-[11px] text-text-secondary">
            <input
              type="checkbox"
              checked={checkout}
              onChange={(event) => setCheckout(event.target.checked)}
              disabled={busy === "branch:create"}
              className="h-3.5 w-3.5 accent-[#00ff88]"
              data-testid="git-new-branch-checkout"
            />
            Switch to it
          </label>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={busy === "branch:create"}
            disabled={isBusy}
            data-testid="git-create-branch"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {busy === "branch:create" ? "Creating..." : "Create branch"}
          </Button>
        </div>
        {formError && (
          <p className="mt-2 text-[11px] text-red-300" role="alert">
            {formError}
          </p>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-text-muted">
          Branch names follow Git ref rules (no spaces, &ldquo;..&rdquo;,
          leading dashes, or names ending in .lock).
        </p>
      </form>

      {branches.detached && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-200">
          <GitMerge className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            HEAD is detached. Create or switch to a branch before committing,
            pulling or pushing.
          </span>
        </div>
      )}

      {branches.branches.length === 0 ? (
        <div
          className="rounded-lg border border-dashed border-border px-4 py-8 text-center"
          data-testid="git-branches-empty"
        >
          <p className="text-xs font-medium text-text-primary">
            No branches yet
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
            This repository has no commits. Create the first commit in the
            Changes tab to create the initial branch.
          </p>
        </div>
      ) : (
        <ul className="space-y-1.5" data-testid="git-branch-list">
          {branches.branches.map((branch) => {
            const switching = busy === `branch:switch:${branch.name}`;
            const deleting = busy === `branch:delete:${branch.name}`;
            return (
              <li
                key={branch.name}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between",
                  branch.current
                    ? "border-neon-green/30 bg-neon-green/[0.05]"
                    : "border-border bg-black-deep/40"
                )}
                data-testid={`git-branch-row-${branch.name}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <GitBranch
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        branch.current ? "text-neon-green" : "text-text-muted"
                      )}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        "break-all font-mono text-xs font-medium",
                        branch.current
                          ? "text-neon-green"
                          : "text-text-primary"
                      )}
                    >
                      {branch.name}
                    </span>
                    {branch.current && (
                      <Badge
                        variant="success"
                        className="px-1.5 py-0 text-[9px]"
                      >
                        Current
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-[10px] text-text-muted">
                    {branch.upstream && (
                      <span className="font-mono text-sky-300">
                        {branch.upstream}
                      </span>
                    )}
                    <span className="font-mono">{branch.short_sha}</span>
                    <span>{formatGitDate(branch.date)}</span>
                  </div>
                  {branch.subject && (
                    <p
                      className="mt-1 truncate pl-5 text-[11px] text-text-secondary"
                      title={branch.subject}
                    >
                      {branch.subject}
                    </p>
                  )}
                </div>
                {!branch.current && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-5 sm:pl-0">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => onCheckout(branch.name)}
                      isLoading={switching}
                      disabled={isBusy}
                      data-testid={`git-branch-switch-${branch.name}`}
                    >
                      {switching ? "Switching..." : "Switch"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onDelete(branch.name)}
                      isLoading={deleting}
                      disabled={isBusy}
                      className="hover:text-red-300"
                      data-testid={`git-branch-delete-${branch.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {deleting ? "Deleting..." : "Delete"}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
