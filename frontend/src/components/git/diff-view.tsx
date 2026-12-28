"use client";

import { useMemo } from "react";
import { FileCode2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface DiffViewerProps {
  diff: string;
  binary?: boolean;
  truncated?: boolean;
  message?: string;
  loading?: boolean;
  emptyLabel?: string;
  className?: string;
  /** Skip the outer border/rounding when wrapped by a parent panel. */
  bare?: boolean;
}

type DiffRowKind = "add" | "del" | "hunk" | "meta" | "context";

interface DiffRow {
  kind: DiffRowKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const META_PREFIXES = [
  "diff --git",
  "diff --cc",
  "diff --combined",
  "index ",
  "--- ",
  "+++ ",
  "new file mode",
  "deleted file mode",
  "old mode",
  "new mode",
  "similarity index",
  "dissimilarity index",
  "rename from",
  "rename to",
  "copy from",
  "copy to",
  "Binary files",
  "GIT binary patch",
];

function parseDiff(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  const lines = diff.endsWith("\n")
    ? diff.slice(0, -1).split("\n")
    : diff.split("\n");
  let oldLine: number | null = null;
  let newLine: number | null = null;

  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

    if (line.startsWith("@@")) {
      const match = HUNK_RE.exec(line);
      if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[2]);
      }
      rows.push({ kind: "hunk", text: line, oldLine: null, newLine: null });
      continue;
    }

    if (
      line.startsWith("\\") ||
      META_PREFIXES.some((prefix) => line.startsWith(prefix))
    ) {
      rows.push({ kind: "meta", text: line, oldLine: null, newLine: null });
      continue;
    }

    if (line.startsWith("+")) {
      rows.push({
        kind: "add",
        text: line,
        oldLine: null,
        newLine: newLine,
      });
      if (newLine !== null) newLine += 1;
      continue;
    }

    if (line.startsWith("-")) {
      rows.push({
        kind: "del",
        text: line,
        oldLine: oldLine,
        newLine: null,
      });
      if (oldLine !== null) oldLine += 1;
      continue;
    }

    rows.push({
      kind: "context",
      text: line,
      oldLine: oldLine,
      newLine: newLine,
    });
    if (oldLine !== null) oldLine += 1;
    if (newLine !== null) newLine += 1;
  }

  return rows;
}

const ROW_STYLES: Record<DiffRowKind, string> = {
  add: "bg-neon-green/10 text-neon-green",
  del: "bg-status-disconnected/10 text-red-300",
  hunk: "bg-sky-500/10 text-sky-300",
  meta: "text-text-muted",
  context: "text-text-secondary",
};

export function DiffViewer({
  diff,
  binary = false,
  truncated = false,
  message = "",
  loading = false,
  emptyLabel = "No differences for the selected view.",
  className,
  bare = false,
}: DiffViewerProps) {
  const rows = useMemo(() => (diff ? parseDiff(diff) : []), [diff]);

  const frameClass = bare
    ? "overflow-hidden bg-black-deep"
    : "overflow-hidden rounded-md border border-border bg-black-deep";

  if (loading) {
    return (
      <div
        className={cn(frameClass, "space-y-2 p-4", className)}
        data-testid="git-diff-loading"
      >
        <div className="h-3 w-1/3 animate-pulse rounded bg-surface-hover" />
        <div className="h-3 w-2/3 animate-pulse rounded bg-surface-hover" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-surface-hover" />
        <div className="h-3 w-3/4 animate-pulse rounded bg-surface-hover" />
      </div>
    );
  }

  if (binary) {
    return (
      <div
        className={cn(
          frameClass,
          "flex flex-col items-center justify-center gap-2 px-4 py-10 text-center",
          className
        )}
        data-testid="git-diff-binary"
      >
        <FileCode2 className="h-6 w-6 text-text-muted" aria-hidden="true" />
        <p className="text-xs text-text-secondary">
          {message || "Binary file - no text diff available."}
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div
        className={cn(
          frameClass,
          "px-4 py-8 text-center text-xs text-text-muted",
          className
        )}
        data-testid="git-diff-empty"
      >
        {message || emptyLabel}
      </div>
    );
  }

  return (
    <div className={frameClass} data-testid="git-diff-viewer">
      <div className="max-h-[520px] overflow-auto">
        <div className="min-w-max py-1 font-mono text-[11px] leading-5 sm:text-xs">
          {rows.map((row, index) => (
            <div
              key={index}
              className={cn("flex", ROW_STYLES[row.kind])}
              data-diff-kind={row.kind}
            >
              <span className="w-9 shrink-0 select-none px-1.5 text-right text-text-muted/70 sm:w-11">
                {row.oldLine ?? ""}
              </span>
              <span className="w-9 shrink-0 select-none border-r border-border/60 px-1.5 text-right text-text-muted/70 sm:w-11">
                {row.newLine ?? ""}
              </span>
              <span className="whitespace-pre px-2">{row.text}</span>
            </div>
          ))}
        </div>
      </div>
      {truncated && (
        <div className="border-t border-border bg-amber-400/5 px-3 py-1.5 text-[10px] text-amber-300">
          Diff truncated for display.
        </div>
      )}
    </div>
  );
}
