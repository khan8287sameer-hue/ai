"use client";

import { useCallback } from "react";
import { ChevronRight, FileText, Folder } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TreeEntry } from "@/lib/editor";

interface FileTreeProps {
  projectId: number;
  path: string;
  entries: TreeEntry[];
  loading: boolean;
  selectedPath: string | null;
  currentDir: string;
  onFileClick: (path: string) => void;
  onDirClick: (path: string) => void;
}

const ICONS: Record<string, typeof FileText> = {
  default: FileText,
};

function iconFor(name: string): typeof FileText {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const icons: Record<string, typeof FileText> = {
    ts: FileText,
    tsx: FileText,
    js: FileText,
    jsx: FileText,
    py: FileText,
    md: FileText,
    json: FileText,
    html: FileText,
    css: FileText,
    sql: FileText,
    yml: FileText,
    yaml: FileText,
  };
  return icons[ext] ?? FileText;
}

export function FileTree({
  projectId,
  path,
  entries,
  loading,
  selectedPath,
  currentDir,
  onFileClick,
  onDirClick,
}: FileTreeProps) {
  const handleDir = useCallback(
    (entry: TreeEntry, event: React.MouseEvent) => {
      event.stopPropagation();
      onDirClick(entry.path);
    },
    [onDirClick]
  );

  const handleFile = useCallback(
    (entry: TreeEntry, event: React.MouseEvent) => {
      event.stopPropagation();
      onFileClick(entry.path);
    },
    [onFileClick]
  );

  const isAncestorOrSelf = (entryPath: string) =>
    currentDir === entryPath || currentDir.startsWith(`${entryPath}/`);

  if (loading) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-4 text-text-muted text-[11px]">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 border-r border-border/60 bg-black-deep">
      <div className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-text-secondary border-b border-border/60">
        <Folder className="h-4 w-4" aria-hidden />
        <span className="truncate">{path || "Project root"}</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto outline-none" role="tree">
        {entries.length === 0 ? (
          <div className="px-3 py-4 text-[10px] text-text-muted">
            Empty folder
          </div>
        ) : (
          entries.map((entry) => {
            const isDir = entry.type === "dir";
            const selected = selectedPath === entry.path;
            const expanded = isAncestorOrSelf(entry.path);
            const Icon = isDir ? Folder : iconFor(entry.name);
            return (
              <div
                key={entry.path}
                role="treeitem"
                aria-expanded={isDir && expanded ? true : undefined}
                aria-selected={selected ? true : undefined}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 text-xs rounded-md cursor-pointer select-none transition-colors border-b border-border/40 last:border-b-0",
                  selected
                    ? "bg-neon-green/10 text-neon-green border-neon-green/30"
                    : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                )}
                onClick={isDir ? (e) => handleDir(entry, e) : (e) => handleFile(entry, e)}
              >
                <Icon className={cn("h-4 w-4 shrink-0", isDir ? "text-text-muted" : "text-text-muted")} aria-hidden />
                <span className="truncate">{entry.name}</span>
                {isDir && (
                  <ChevronRight
                    className={cn("ml-auto shrink-0 h-3.5 w-3.5", expanded ? "rotate-90" : "")}
                    aria-hidden
                  />
                )}
                {!isDir && entry.size !== undefined && (
                  <span className="ml-auto shrink-0 text-[9px] text-text-muted">
                    {(entry.size / 1024).toFixed(1)} KB
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
