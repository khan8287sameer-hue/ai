"use client";

import { useCallback } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OpenFile } from "@/lib/editor";

interface TabBarProps {
  openFiles: OpenFile[];
  activePath: string | null;
  onTabClick: (path: string) => void;
  onClose: (path: string, event: React.MouseEvent) => void;
  onSave: (path: string) => void;
  saving: boolean;
}

export function TabBar({
  openFiles,
  activePath,
  onTabClick,
  onClose,
  onSave,
  saving,
}: TabBarProps) {
  const handleTabClick = useCallback(
    (path: string) => {
      onTabClick(path);
    },
    [onTabClick]
  );

  const handleClose = useCallback(
    (path: string, event: React.MouseEvent) => {
      event.stopPropagation();
      onClose(path, event);
    },
    [onClose]
  );

  const handleSave = useCallback(
    (path: string, event: React.MouseEvent) => {
      event.stopPropagation();
      onSave(path);
    },
    [onSave]
  );

  return (
    <div
      className={cn(
        "flex shrink-0 overflow-x-auto border-b border-border/60 pb-1 gap-1 scrollbar-hide sm:no-overflow",
        openFiles.length === 0 ? "justify-center" : ""
      )}
      data-testid="editor-tabs"
    >
      {openFiles.length === 0 && (
        <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 text-[10px] text-text-muted">
          No open files
        </div>
      )}
      {openFiles.map((file) => {
        const isActive = file.path === activePath;
        return (
          <div
            key={file.path}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors",
              isActive
                ? "border-neon-green bg-neon-green/10 font-medium text-neon-green"
                : "border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            )}
            onClick={() => handleTabClick(file.path)}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", file.dirty ? "bg-neon-green animate-pulse" : "bg-transparent")} />
            <span className="truncate max-w-[160px] font-mono">
              {file.path.split("/").pop() ?? file.path}
            </span>
            <button
              type="button"
              aria-label={`Close ${file.path}`}
              onClick={(e) => handleClose(file.path, e)}
              className="ml-1 flex h-5 w-5 items-center justify-center rounded border border-white/[0.1] bg-white/[0.05] text-[9px] text-text-muted hover:bg-viz-red/20 hover:text-viz-red disabled:opacity-50"
            >
              <X className="h-2.5 w-2.5" aria-hidden />
            </button>
            {file.dirty && !saving && (
              <button
                type="button"
                aria-label={`Save ${file.path}`}
                onClick={(e) => handleSave(file.path, e)}
                className="ml-1 flex h-5 w-5 items-center justify-center rounded border border-neon-green/40 bg-neon-green/10 text-[9px] text-neon-green hover:bg-neon-green/20"
                title="Save"
              >
                <span className="sr-only">Save</span>
                <svg className="h-2.5 w-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16.5A4.5 4.5 0 018.5 13c1.107 0 2.049.754 2.357 1.784a4.5 4.5 0 011.286 2.147c.328.552.5.888.5 1.328 0 1.23-.855 2.23-1.903 2.438a1.5 1.5 0 01-1.543.247L6.5 19.5v-1.5c0-.614.235-1.177.59-1.576a3 3 0 01.416-.807l1.584-.792c.164-.082.25-.193.25-.311a.5.5 0 00-.5-.5z" />
                </svg>
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => onTabClick("__new__")}
        aria-label="New file"
        className="ml-auto flex shrink-0 items-center justify-center w-8 h-8 rounded border border-white/[0.1] bg-white/[0.03] text-text-secondary hover:text-neon-green"
      >
        <span className="sr-only">New file</span>
        <PlusIcon className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      className={cn("h-4 w-4", className)}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
    </svg>
  );
}
