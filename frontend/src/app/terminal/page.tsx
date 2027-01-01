"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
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
import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { AIAssistantPanel } from "@/components/terminal/AIAssistantPanel";
import { cn } from "@/lib/utils";
import { Plus, Maximize2, RefreshCw, ShieldAlert, Terminal as TerminalIcon, X } from "lucide-react";

const TerminalSession = dynamic(() => import("@/components/terminal/TerminalSession").then((mod) => mod.TerminalSession), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full flex items-center justify-center text-text-muted text-[11px]">
      Loading terminal…
    </div>
  ),
});

const BACKEND_LABEL = (
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000"
).replace(/^https?:\/\//, "");

export default function TerminalPage() {
  const router = useRouter();
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  // Initial session comes from ?session=... read client-side after mount.
  // (Reading searchParams prop synchronously breaks Next 16 prerendering.)

  const [info, setInfo] = useState<TerminalInfo | null>(null);
  const [sessions, setSessions] = useState<BackendSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      const session = new URLSearchParams(window.location.search).get("session");
      if (session) setActiveId(session);
    }, 0);
    return () => clearTimeout(id);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [selectedShell, setSelectedShell] = useState<TerminalShell>("powershell");
  const sessionsRef = useRef<Set<string>>(new Set());

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? null,
    [sessions, activeId]
  );

  // Shell options from info.
  const shellOptions = useMemo<{ id: TerminalShell; label: string }[]>(
    () => {
      if (!info) return [];
      const map: Record<string, string> = {};
      info.shells.forEach((s) => {
        map[s.id] = s.label;
      });
      return Object.entries(map).map(([id, label]) => ({
        id: id as TerminalShell,
        label,
      }));
    },
    [info]
  );

  const fetchInfo = useCallback(async () => {
    try {
      const data = await getTerminalInfo();
      setInfo(data);
      if (data.shells.length && !selectedShell) {
        setSelectedShell(data.shells[0].id as TerminalShell);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load terminal info.");
    }
  }, [selectedShell]);

  const fetchSessions = useCallback(async () => {
    try {
      const data = await getTerminalSessions(false, 50);
      const list = data.sessions;
      setSessions(list);
      list.forEach((s) => sessionsRef.current.add(s.id));
      // Auto-select the initial session if provided, else the newest.
      if (!activeId) {
        const newest = list[0];
        if (newest) setActiveId(newest.id);
      } else if (!list.some((s) => s.id === activeId)) {
        // Initial session id no longer exists; pick newest.
        const newest = list[0];
        if (newest) setActiveId(newest.id);
        else setActiveId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not list terminal sessions.");
    }
  }, [activeId]);

  // Load info + sessions on mount.
  useEffect(() => {
    let mounted = true;
    (async () => {
      await fetchInfo();
      await fetchSessions();
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [fetchInfo, fetchSessions]);

  const refresh = useCallback(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const createSession = useCallback(async () => {
    setError(null);
    try {
      const created = await createTerminalSession({
        shell: selectedShell,
        cwd: null,
      });
      setSessions((prev) => [created, ...prev]);
      setActiveId(created.id);
      sessionsRef.current.add(created.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create terminal session."
      );
    }
  }, [selectedShell]);

  const closeSession = useCallback(
    async (id: string) => {
      try {
        await closeTerminalSession(id);
      } catch {
        // Ignore close errors; remove from UI regardless.
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
      sessionsRef.current.delete(id);
      if (activeId === id) {
        const remaining = sessions.filter((s) => s.id !== id);
        setActiveId(remaining.length ? remaining[0].id : null);
      }
    },
    [activeId, sessions]
  );

  const handleSelectSession = useCallback((id: string) => {
    setActiveId(id);
    setAiOpen(false);
  }, []);

  const shellLabel = shellOptions.find((s) => s.id === selectedShell)?.label ?? selectedShell;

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
          "relative flex min-w-0 flex-1 flex-col overflow-y-auto",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Terminal"
          sectionSubtitle="Integrated local PTY terminal · PowerShell / CMD"
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="min-h-0 flex-1">
          <ContentArea className="space-y-3">
            {/* Terminal header bar */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TerminalIcon className="h-5 w-5 text-viz-cyan" aria-hidden />
                  <div>
                    <h1 className="text-sm font-semibold tracking-tight text-text-primary">Integrated Terminal</h1>
                    <p className="text-[10px] text-text-muted">
                      Real local PTY sessions · browser never executes shell
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedShell}
                    onChange={(e) => setSelectedShell(e.target.value as TerminalShell)}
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
                    onClick={createSession}
                    disabled={loading || !info?.supported}
                    className="flex items-center gap-1.5 rounded border border-viz-green/40 bg-viz-green/10 px-3 py-1.5 text-[11px] font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    New session
                  </button>
                  <button
                    type="button"
                    onClick={refresh}
                    className="flex h-8 w-8 items-center justify-center rounded border border-white/[0.1] bg-white/[0.03] text-text-secondary hover:text-viz-cyan"
                  >
                    <span className="sr-only">Refresh sessions</span>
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

              {!info?.supported && (
                <div className="rounded-md border border-viz-orange/30 bg-viz-orange/[0.06] px-3 py-2">
                  <p className="text-[10px] text-viz-orange">
                    Live PTY sessions are not supported on this host (Windows ConPTY required).
                  </p>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-md border border-viz-red/30 bg-viz-red/[0.06] px-3 py-2">
                  <p className="text-[10px] text-viz-red">{error}</p>
                </div>
              )}
            </div>

            {/* Session tabs */}
            <div className="flex shrink-0 overflow-x-auto border-b border-white/[0.08] pb-1 gap-1 scrollbar-hide sm:no-overflow" data-testid="terminal-tabs">
              {sessions.map((s) => {
                const isActive = s.id === activeId;
                const statusDot = s.status === "running" ? "bg-neon-green" : "bg-text-muted";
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
                      className={cn("h-1.5 w-1.5 rounded-full shrink-0", statusDot)}
                    />
                    <span className="truncate max-w-[140px] font-mono">{s.id.slice(0, 12)}…</span>
                    <span className={cn("text-[9px]", s.status === "running" ? "text-neon-green" : "text-text-muted")}>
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
              {sessions.length === 0 && (
                <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 text-[10px] text-text-muted">
                  No sessions. Create one to start.
                </div>
              )}
              <button
                type="button"
                onClick={() => setAiOpen((v) => !v)}
                aria-label={aiOpen ? "Hide AI assistant" : "Show AI assistant"}
                className="ml-auto flex shrink-0 items-center justify-center w-8 h-8 rounded border border-white/[0.1] bg-white/[0.03] text-text-secondary hover:text-viz-purple"
              >
                <ShieldAlert className="h-4 w-4" aria-hidden />
              </button>
            </div>

            {/* Terminal viewport */}
            <div
              className={cn(
                "flex-1 min-h-0 relative overflow-hidden bg-black-deep",
                fullscreen ? "fixed inset-0 z-50 h-screen w-screen" : ""
              )}
            >
              {loading && !activeSession ? (
                <div className="flex h-full flex-col items-center justify-center text-text-muted text-[11px]">
                  {info?.supported ? "Loading terminal…" : "PTY unavailable on this host."}
                </div>
              ) : !info?.supported ? (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <p className="text-viz-orange font-medium">Live terminal sessions unsupported</p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Windows ConPTY (pywinpty) is required for real PTY sessions.
                  </p>
                </div>
              ) : activeSession ? (
                <TerminalSession
                  session={activeSession}
                  shell={activeSession.shell as TerminalShell}
                  cwd={activeSession.cwd}
                  fullscreen={fullscreen}
                  onToggleFullscreen={setFullscreen}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center text-text-muted text-[11px]">
                  Select or create a session to begin.
                </div>
              )}
            </div>
          </ContentArea>
        </PageWrapper>

        {fullscreen ? null : (
          <div className="fixed bottom-0 left-0 right-0 h-12 border-t border-white/[0.06] bg-black-deep/90 backdrop-blur flex items-center justify-between px-4 z-40">
            <div className="flex items-center gap-3 text-[10px] font-mono text-text-secondary">
              <span>Backend: {BACKEND_LABEL}</span>
              <span className="text-viz-green">· PTY ready</span>
              {activeSession && (
                <>
                  <span>· {activeSession.shell}</span>
                  <span>· {activeSession.cwd}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refresh}
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
                aria-label="Refresh"
              >
                <RefreshCw className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
                aria-label="Fullscreen"
              >
                <Maximize2 className="h-3 w-3" aria-hidden />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* AI Assistant side panel */}
      <div
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex w-[420px] flex-col transition-transform duration-300 ease-out",
          aiOpen ? "translate-x-0" : "translate-x-full",
          "md:translate-x-0"
        )}
      >
        <button
          type="button"
          onClick={() => setAiOpen(false)}
          aria-label="Close AI assistant"
          className="absolute left-0 top-1/2 -translate-y-1/2 -ml-8 rounded-l-lg border-r border-white/[0.08] bg-[#05090f] px-3 py-4 text-text-secondary hover:text-viz-purple"
        >
          <span className="sr-only">Close assistant</span>
          <ShieldAlert className="h-4 w-4" aria-hidden />
        </button>
        <AIAssistantPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          sessionId={activeSession?.id ?? null}
          shell={activeSession?.shell ?? selectedShell}
          cwd={activeSession?.cwd ?? null}
        />
      </div>
    </div>
  );
}
