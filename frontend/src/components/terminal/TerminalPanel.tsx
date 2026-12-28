"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  closeTerminalSession,
  createTerminalSession,
  type TerminalSession as BackendSession,
} from "@/lib/terminal";
import { cn } from "@/lib/utils";
import { Copy, Plus, Power, RotateCcw, Terminal as TerminalIcon, X } from "lucide-react";

const TerminalSession = dynamic(() => import("./TerminalSession").then((mod) => mod.TerminalSession), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full flex items-center justify-center text-text-muted text-[10px]">
      Starting terminal…
    </div>
  ),
});

interface TerminalPanelProps {
  title?: string;
  className?: string;
  /** Tailwind height class for the viewport (e.g. "h-64" compact, "h-full"). */
  height?: string;
  /** When true, the panel starts collapsed with only a "open" button. */
  collapsible?: boolean;
}

export function TerminalPanel({
  title = "Terminal",
  className,
  height = "h-64",
  collapsible = false,
}: TerminalPanelProps) {
  const [session, setSession] = useState<BackendSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(!collapsible);

  const createSession = useCallback(async () => {
    setCreating(true);
    setError(null);
    try {
      const created = await createTerminalSession({ shell: "powershell" });
      setSession(created);
      setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start terminal.");
    } finally {
      setCreating(false);
    }
  }, []);

  const closeSession = useCallback(async () => {
    if (!session) return;
    try {
      await closeTerminalSession(session.id);
    } catch {
      // Ignore; remove from UI regardless.
    }
    setSession(null);
    setError(null);
  }, [session]);

  if (collapsible && !open && !session) {
    return (
      <button
        type="button"
        onClick={createSession}
        disabled={creating}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-black/40 px-3 py-2 text-[11px] font-medium text-text-secondary hover:bg-white/[0.05] disabled:opacity-50",
          className
        )}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        {creating ? "Starting…" : "Open terminal"}
      </button>
    );
  }

  return (
    <div
      className={cn(
        "term-panel flex flex-col border border-white/[0.08] rounded-lg overflow-hidden",
        className
      )}
    >
      <div className="term-panel-header flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <TerminalIcon className="h-3.5 w-3.5 text-viz-cyan" aria-hidden />
          <span className={cn("text-[10px] font-semibold tracking-wider text-text-secondary", collapsible && "flex-1")}>
            {title}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {session ? (
            <>
              <button
                type="button"
                onClick={closeSession}
                aria-label="Close terminal"
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {}}
                aria-label="Interrupt"
                disabled
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] opacity-50 text-xs"
              >
                <Power className="h-3 w-3" aria-hidden />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={createSession}
              disabled={creating}
              className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs disabled:opacity-50"
            >
              <Plus className="h-3 w-3" aria-hidden />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-3 py-1 border-b border-white/[0.05] bg-viz-red/[0.06]">
          <p className="text-[10px] text-viz-red">{error}</p>
        </div>
      )}

      <div className={cn("term-viewport flex-1 min-h-0 relative", height)}>
        {session ? (
          <TerminalSession
            session={session}
            shell="powershell"
            cwd={session.cwd}
            fullscreen={false}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center text-text-muted text-[10px]">
            <p className="mb-2">No active terminal session.</p>
            <button
              type="button"
              onClick={createSession}
              disabled={creating}
              className="flex items-center gap-1.5 rounded border border-viz-green/40 bg-viz-green/10 px-3 py-1.5 text-[10px] font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" aria-hidden />
              {creating ? "Starting…" : "Start terminal"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
