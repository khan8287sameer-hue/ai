"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  closeTerminalSession,
  createTerminalSession,
  getTerminalInfo,
  getTerminalSessions,
  type TerminalInfo,
  type TerminalSession as BackendSession,
  type TerminalShell,
} from "@/lib/terminal";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { AIAssistantPanel } from "@/components/terminal/AIAssistantPanel";
import { cn } from "@/lib/utils";
import {
  Maximize2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Terminal as TerminalIcon,
  X,
} from "lucide-react";

const TerminalSession = dynamic(
  () =>
    import("@/components/terminal/TerminalSession").then(
      (mod) => mod.TerminalSession
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center text-[11px] text-text-muted">
        Loading terminal…
      </div>
    ),
  }
);

const BACKEND_LABEL = (
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000"
).replace(/^https?:\/\//, "");

interface InitResult {
  info: TerminalInfo | null;
  infoError: string | null;
  sessions: BackendSession[];
  targetId: string | null;
  error: string | null;
}

export default function TerminalPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const [info, setInfo] = useState<TerminalInfo | null>(null);
  const [sessions, setSessions] = useState<BackendSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [selectedShell, setSelectedShell] =
    useState<TerminalShell>("powershell");
  const [creating, setCreating] = useState(false);
  const initPromiseRef = useRef<Promise<InitResult> | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? null,
    [sessions, activeId]
  );

  const shellOptions = useMemo<{ id: TerminalShell; label: string }[]>(() => {
    if (!info) return [];
    return info.shells.map((s) => ({
      id: s.id,
      label: s.label,
    }));
  }, [info]);

  // One idempotent bootstrap per page mount: load capabilities + live sessions
  // and open a fresh live session automatically when none exists. The shared
  // promise avoids duplicate session creation under React StrictMode.
  useEffect(() => {
    let alive = true;
    if (!initPromiseRef.current) {
      initPromiseRef.current = (async (): Promise<InitResult> => {
        let terminalInfo: TerminalInfo | null = null;
        let infoError: string | null = null;
        try {
          terminalInfo = await getTerminalInfo();
        } catch (err) {
          infoError =
            err instanceof Error
              ? err.message
              : "Could not load terminal info.";
        }

        let list: BackendSession[] = [];
        let listError: string | null = null;
        try {
          const data = await getTerminalSessions(false, 50);
          list = data.sessions;
        } catch (err) {
          listError =
            err instanceof Error
              ? err.message
              : "Could not list terminal sessions.";
        }

        const requested =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("session")
            : null;
        let targetId =
          requested && list.some((s) => s.id === requested)
            ? requested
            : list[0]?.id ?? null;

        let createError: string | null = null;
        if (!targetId && terminalInfo?.supported) {
          const preferred =
            terminalInfo.shells.find(
              (s) => s.id === "powershell" && s.available
            )?.id ??
            terminalInfo.shells.find((s) => s.available)?.id ??
            "powershell";
          try {
            const created = await createTerminalSession({
              shell: preferred as TerminalShell,
              cwd: null,
            });
            list = [created, ...list];
            targetId = created.id;
          } catch (err) {
            createError =
              err instanceof Error
                ? err.message
                : "Could not create a terminal session.";
          }
        }

        return {
          info: terminalInfo,
          infoError,
          sessions: list,
          targetId,
          error: infoError || listError || createError,
        };
      })();
    }

    void initPromiseRef.current
      .then((result) => {
        if (!alive) return;
        if (result.info) {
          setInfo(result.info);
          const available =
            result.info.shells.find((s) => s.available)?.id ??
            result.info.shells[0]?.id;
          if (available) setSelectedShell(available as TerminalShell);
        }
        setSessions(result.sessions);
        setActiveId(result.targetId);
        if (result.error) setError(result.error);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(
          err instanceof Error ? err.message : "Could not initialize terminal."
        );
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await getTerminalSessions(false, 50);
      setSessions(data.sessions);
      setActiveId((prev) => {
        if (prev && data.sessions.some((s) => s.id === prev)) return prev;
        return data.sessions[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not list terminal sessions."
      );
    }
  }, []);

  const createSession = useCallback(async () => {
    setCreating(true);
    setError(null);
    try {
      const created = await createTerminalSession({
        shell: selectedShell,
        cwd: null,
      });
      setSessions((prev) => [
        created,
        ...prev.filter((s) => s.id !== created.id),
      ]);
      setActiveId(created.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create terminal session."
      );
    } finally {
      setCreating(false);
    }
  }, [selectedShell]);

  const closeSession = useCallback(
    async (id: string) => {
      try {
        await closeTerminalSession(id);
      } catch {
        // Ignore close errors; remove from UI regardless.
      }
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeId === id) {
        if (remaining.length) {
          setActiveId(remaining[0].id);
        } else {
          setActiveId(null);
          // Like a native terminal, closing the last tab leaves a fresh
          // ready-to-type session instead of a dead empty page.
          if (info?.supported) void createSession();
        }
      }
    },
    [activeId, sessions, info?.supported, createSession]
  );

  const handleSelectSession = useCallback((id: string) => {
    setActiveId(id);
  }, []);

  const noPty = !loading && info !== null && !info.supported;

  return (
    <div className="flex h-screen overflow-hidden bg-[#04070c]">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Terminal"
          sectionSubtitle="Integrated local PTY terminal · PowerShell / CMD"
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 sm:p-4">
            {/* Terminal header bar */}
            <div className="flex shrink-0 flex-col gap-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex items-center gap-2">
                  <TerminalIcon
                    className="h-5 w-5 shrink-0 text-viz-cyan"
                    aria-hidden
                  />
                  <div>
                    <h1 className="text-sm font-semibold tracking-tight text-text-primary">
                      Integrated Terminal
                    </h1>
                    <p className="text-[10px] text-text-muted">
                      Real local PTY sessions · browser never executes shell
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="terminal-new-shell">
                    Shell for new session
                  </label>
                  <select
                    id="terminal-new-shell"
                    value={selectedShell}
                    onChange={(e) =>
                      setSelectedShell(e.target.value as TerminalShell)
                    }
                    disabled={loading || !info?.supported}
                    className="rounded border border-white/[0.1] bg-black/40 px-2.5 py-1.5 text-[11px] font-mono text-text-secondary focus:border-viz-cyan/60 focus:outline-none disabled:opacity-50"
                  >
                    {shellOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void createSession()}
                    disabled={loading || creating || !info?.supported}
                    className="flex items-center gap-1.5 rounded border border-viz-green/40 bg-viz-green/10 px-3 py-1.5 text-[11px] font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {creating ? "Starting…" : "New session"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void refresh()}
                    aria-label="Refresh sessions"
                    title="Refresh sessions"
                    className="flex h-8 w-8 items-center justify-center rounded border border-white/[0.1] bg-white/[0.03] text-text-secondary hover:text-viz-cyan"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>

              {info?.workspace_error && (
                <div className="rounded-md border border-viz-red/30 bg-viz-red/[0.06] px-3 py-2">
                  <p className="text-[10px] text-viz-red">
                    {info.workspace_error}
                  </p>
                </div>
              )}

              {noPty && (
                <div className="rounded-md border border-viz-orange/30 bg-viz-orange/[0.06] px-3 py-2">
                  <p className="text-[10px] text-viz-orange">
                    Live PTY sessions are not supported on this host (Windows
                    PTY required).
                  </p>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-md border border-viz-red/30 bg-viz-red/[0.06] px-3 py-2"
                >
                  <p className="text-[10px] text-viz-red">{error}</p>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    aria-label="Dismiss error"
                    className="shrink-0 text-viz-red/70 hover:text-viz-red"
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </div>
              )}
            </div>

            {/* Session tabs */}
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.08] pb-1 scrollbar-hide">
              {sessions.map((s) => {
                const isActive = s.id === activeId;
                const isRunning = s.status === "running";
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectSession(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectSession(s.id);
                      }
                    }}
                    aria-pressed={isActive}
                    data-testid={`terminal-tab-${s.id}`}
                    className={cn(
                      "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50",
                      isActive
                        ? "border-neon-green bg-neon-green/10 font-medium text-neon-green"
                        : "border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        isRunning ? "bg-neon-green" : "bg-text-muted"
                      )}
                    />
                    <span className="max-w-[150px] truncate font-mono">
                      {s.shell}
                    </span>
                    <span className="font-mono text-[10px] opacity-70">
                      {s.id.slice(5, 11)}
                    </span>
                    <span
                      className={cn(
                        "text-[9px]",
                        isRunning ? "text-neon-green" : "text-text-muted"
                      )}
                    >
                      {s.status}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void closeSession(s.id);
                      }}
                      aria-label={`Close session ${s.id.slice(0, 8)}`}
                      className="ml-1 flex h-5 w-5 items-center justify-center rounded border border-white/[0.1] bg-white/[0.05] text-[9px] text-text-muted hover:bg-viz-red/20 hover:text-viz-red"
                    >
                      <X className="h-2.5 w-2.5" aria-hidden />
                    </button>
                  </div>
                );
              })}
              {!loading && sessions.length === 0 && (
                <div className="flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 text-[10px] text-text-muted">
                  <span>No sessions.</span>
                  {info?.supported && (
                    <button
                      type="button"
                      onClick={() => void createSession()}
                      disabled={creating}
                      className="font-medium text-viz-green underline underline-offset-2 hover:text-neon-green disabled:opacity-50"
                    >
                      Start one
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setAiOpen((v) => !v)}
                aria-label={aiOpen ? "Hide AI assistant" : "Show AI assistant"}
                aria-expanded={aiOpen}
                aria-controls="terminal-ai-panel"
                title="AI Terminal Assistant"
                className={cn(
                  "ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded border text-text-secondary",
                  aiOpen
                    ? "border-viz-purple/50 bg-viz-purple/15 text-viz-purple"
                    : "border-white/[0.1] bg-white/[0.03] hover:text-viz-purple"
                )}
              >
                <ShieldAlert className="h-4 w-4" aria-hidden />
              </button>
            </div>

            {/* Terminal viewport */}
            <div
              className={cn(
                "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-black-deep",
                fullscreen && "fixed inset-0 z-[80] h-screen w-screen rounded-none"
              )}
            >
              {loading ? (
                <div className="flex h-full flex-col items-center justify-center text-[11px] text-text-muted">
                  {info?.supported === false
                    ? "PTY unavailable on this host."
                    : "Starting terminal…"}
                </div>
              ) : noPty ? (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <p className="font-medium text-viz-orange">
                    Live terminal sessions unsupported
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Windows PTY support (pywinpty) is required for real PTY sessions.
                  </p>
                </div>
              ) : activeSession ? (
                <TerminalSession
                  key={activeSession.id}
                  session={activeSession}
                  shell={activeSession.shell as TerminalShell}
                  cwd={activeSession.cwd}
                  fullscreen={fullscreen}
                  onToggleFullscreen={setFullscreen}
                  onExit={() => void refresh()}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-[11px] text-text-muted">
                  <span>Select or create a session to begin.</span>
                  {info?.supported && (
                    <button
                      type="button"
                      onClick={() => void createSession()}
                      disabled={creating}
                      className="rounded border border-viz-green/40 bg-viz-green/10 px-3 py-1.5 text-[11px] font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
                    >
                      <Plus className="mr-1 inline h-3 w-3" aria-hidden />
                      New session
                    </button>
                  )}
                </div>
              )}
            </div>
          </main>
        </PageWrapper>

        {!fullscreen && (
          <footer className="z-40 flex h-9 shrink-0 items-center justify-between gap-3 border-t border-white/[0.06] bg-black-deep/95 px-3 text-[10px] font-mono text-text-secondary sm:px-4">
            <div className="flex min-w-0 items-center gap-2 overflow-hidden sm:gap-3">
              <span className="hidden sm:inline">Backend: {BACKEND_LABEL}</span>
              <span
                className={cn(
                  "shrink-0",
                  info?.supported ? "text-viz-green" : "text-viz-orange"
                )}
              >
                · {info?.supported ? "PTY ready" : "PTY offline"}
              </span>
              {activeSession && (
                <>
                  <span className="shrink-0">· {activeSession.shell}</span>
                  <span className="truncate text-text-muted">
                    · {activeSession.cwd}
                  </span>
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void refresh()}
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
                aria-label="Refresh"
              >
                <RefreshCw className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                disabled={!activeSession}
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05] disabled:opacity-40"
                aria-label="Fullscreen"
              >
                <Maximize2 className="h-3 w-3" aria-hidden />
              </button>
            </div>
          </footer>
        )}
      </div>

      {/* AI Assistant side panel — mounted only while open so it never
          intercepts pointer input over the terminal. */}
      {aiOpen && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[1px]"
            onClick={() => setAiOpen(false)}
            aria-hidden="true"
          />
          <div
            id="terminal-ai-panel"
            className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-[420px] flex-col shadow-2xl"
          >
            <AIAssistantPanel
              open={aiOpen}
              onClose={() => setAiOpen(false)}
              sessionId={activeSession?.id ?? null}
              shell={activeSession?.shell ?? selectedShell}
              cwd={activeSession?.cwd ?? null}
            />
          </div>
        </>
      )}
    </div>
  );
}
