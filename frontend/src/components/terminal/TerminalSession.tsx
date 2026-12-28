"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  type TerminalShell,
  terminalWsUrl,
  createTerminalSession,
  writeTerminalInput,
  resizeTerminalSession,
  cancelTerminalInput,
  type TerminalSession as BackendSession,
} from "@/lib/terminal";
import { cn } from "@/lib/utils";
import {
  ChevronDown,
  Copy,
  Maximize2,
  Minimize2,
  Plus,
  Power,
  RotateCcw,
} from "lucide-react";

interface TerminalSessionProps {
  /** Existing backend session to attach to. If omitted, a new session is created on mount. */
  session?: BackendSession;
  /** Shell to use when creating a new session. */
  shell?: TerminalShell;
  /** Initial working directory (only used when creating a new session). */
  cwd?: string | null;
  /** Callback fired when the underlying backend session terminates. */
  onExit?: (sessionId: string) => void;
  /** Callback fired whenever PTY output arrives (used by the AI panel to read output). */
  onOutput?: (data: string) => void;
  /** Whether the terminal is currently fullscreen. */
  fullscreen?: boolean;
  /** Callback to request entering/exiting fullscreen. */
  onToggleFullscreen?: (fullscreen: boolean) => void;
}

const DEFAULT_COLS = 100;
const DEFAULT_ROWS = 28;

/**
 * TerminalSession renders a single xterm.js PTY session connected to the
 * elevyn.log backend over WebSocket. It owns the backend session lifecycle:
 * creates on mount (when no existing session is passed) and closes on unmount.
 *
 * xterm.js and its fit addon are imported at module level; the component is
 * client-only and must be rendered with `next/dynamic({ ssr: false })` from
 * pages that may be pre-rendered on the server.
 */
export function TerminalSession({
  session: initialSession,
  shell = "powershell",
  cwd,
  onExit,
  onOutput,
  fullscreen = false,
  onToggleFullscreen,
}: TerminalSessionProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectFnRef = useRef<((sid: string) => void) | null>(null);
  const outputBufferRef = useRef<string>("");

  const [session, setSession] = useState<BackendSession | null>(initialSession ?? null);
  const [connecting, setConnecting] = useState(!initialSession);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ------------------------------------------------------------------
  // WebSocket + PTY lifecycle
  // ------------------------------------------------------------------

  const connectWebSocket = useCallback(
    (sid: string) => {
      const url = terminalWsUrl(sid);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        setError(null);
        // Send any buffered pending input (none at connect time).
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            data?: string;
            session?: BackendSession;
            message?: string;
            level?: string;
            code?: string;
            reason?: string;
          };
          if (msg.type === "snapshot") {
            if (msg.data) {
              termRef.current?.write(msg.data);
            }
            if (msg.session) setSession(msg.session);
          } else if (msg.type === "output" && msg.data) {
            termRef.current?.write(msg.data);
            if (onOutput) onOutput(msg.data);
          } else if (msg.type === "notice") {
            // Render policy/block notices inline as styled output.
            const notice = `\r\n\x1b[33m[elevyn] ${msg.message || ""}\x1b[0m\r\n`;
            termRef.current?.write(notice);
            if (onOutput) onOutput(notice);
          } else if (msg.type === "exit") {
            setConnected(false);
            if (onExit && sessionIdRef.current) onExit(sessionIdRef.current);
          } else if (msg.type === "error") {
            setError(msg.message || "Terminal stream error.");
          }
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onerror = () => {
        setConnected(false);
        setError("WebSocket connection error.");
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        // Attempt reconnect for a short window while the session is expected live.
        if (sessionIdRef.current) {
          reconnectTimeoutRef.current = setTimeout(() => {
            if (!wsRef.current && sessionIdRef.current && connectFnRef.current) {
              setConnecting(true);
              connectFnRef.current(sessionIdRef.current!);
            }
          }, 2000);
        }
      };
    },
    [onExit, onOutput]
  );
  // Keep the ref in sync so the onclose handler can reconnect without
  // referencing the useCallback directly during render.
  useEffect(() => {
    connectFnRef.current = connectWebSocket;
  }, [connectWebSocket]);

  // Create a backend session when none was provided.
  useEffect(() => {
    if (initialSession) return;
    let mounted = true;
    (async () => {
      setConnecting(true);
      try {
        const created = await createTerminalSession({ shell, cwd: cwd ?? null });
        if (!mounted) return;
        setSession(created);
        sessionIdRef.current = created.id;
        connectWebSocket(created.id);
      } catch (err) {
        if (!mounted) return;
        setError(
          err instanceof Error ? err.message : "Could not create terminal session."
        );
        setConnecting(false);
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attach WebSocket when a session exists.
  useEffect(() => {
    if (!session?.id) return;
    sessionIdRef.current = session.id;
    connectWebSocket(session.id);
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.close();
        wsRef.current = null;
      }
    };
  }, [session?.id, connectWebSocket]);

  // Initialize xterm on mount.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"Geist Mono", monospace',
      theme: {
        background: "#050505",
        foreground: "#e5e5e5",
        cursor: "#00ff88",
        black: "#050505",
        red: "#ff5c6c",
        green: "#00ff88",
        yellow: "#facc15",
        blue: "#4f8cff",
        magenta: "#ff4fd8",
        cyan: "#22e4ff",
        white: "#e5e5e5",
        brightBlack: "#525252",
        brightRed: "#ff5c6c",
        brightGreen: "#00ff88",
        brightYellow: "#facc15",
        brightBlue: "#4f8cff",
        brightMagenta: "#ff4fd8",
        brightCyan: "#22e4ff",
        brightWhite: "#e5e5e5",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    fit.fit();

    termRef.current = term;
    fitAddonRef.current = fit;

    // Forward xterm input to the WebSocket (and hence to the PTY).
    const onData = (data: string) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      }
    };
    const dataDisposable = term.onData(onData);

    // Initial welcome banner if nothing has streamed yet.
    if (session) {
      const banner = `\r\n\x1b[36melevyn.log Integrated Terminal\x1b[0m \x1b[90m· shell: ${session.shell} · cwd: ${session.cwd}\x1b[0m\r\n\x1b[32mConnected to backend PTY session ${session.id}.\x1b[0m\r\n`;
      term.write(banner);
    }

    return () => {
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  // Fit xterm to its container whenever size/fullscreen changes.
  useEffect(() => {
    const fit = fitAddonRef.current;
    const term = termRef.current;
    if (fit && term && containerRef.current) {
      fit.fit();
    }
  }, [fullscreen]);

  // Resize the backend PTY when xterm reports a geometry change.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    const onResize = (size: { cols: number; rows: number }) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      void resizeTerminalSession(sid, size.cols, size.rows).catch(() => {});
    };
    const resizeDisposable = term.onResize(onResize);
    return () => {
      resizeDisposable.dispose();
    };
  }, []);

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  const handleClear = useCallback(() => {
    termRef.current?.clear();
  }, []);

  const handleCopy = useCallback(() => {
    // xterm selection is exposed via the browser selection; we copy the
    // current visible selection if present, otherwise the last output line.
    const selection = window.getSelection();
    const text = selection?.toString().trim() || outputBufferRef.current
      .split("\n")
      .filter(Boolean)
      .pop()?.trim() || "";
    if (text) {
      void navigator.clipboard.writeText(text);
    }
  }, []);

  const handleSendInterrupt = useCallback(() => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    void cancelTerminalInput(sid).catch(() => {});
  }, []);

  const handleReconnect = useCallback(() => {
    const sid = sessionIdRef.current;
    if (!sid || wsRef.current?.readyState === WebSocket.OPEN) return;
    setConnecting(true);
    connectWebSocket(sid);
  }, [connectWebSocket]);

  // Render output banner when session meta updates (e.g. after resize ack).
  useEffect(() => {
    if (!session || !termRef.current || !connected) return;
    const statusLine = `\r\n\x1b[90m[cwd: ${session.cwd} · ${session.shell} · ${session.status}]\x1b[0m\r\n`;
    termRef.current.write(statusLine);
  }, [session, connected]);

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  const isFullscreen = fullscreen;

  return (
    <div
      ref={containerRef}
      data-testid="terminal-session"
      className={cn(
        "term-panel flex flex-col h-full w-full border border-white/[0.08] rounded-lg overflow-hidden",
        isFullscreen && "fixed inset-0 z-50 h-screen w-screen bg-black-deep"
      )}
    >
      {/* Header */}
      <div className="term-panel-header flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="flex h-2 w-2 gap-1">
            <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-neon-green" : "bg-text-muted")} />
            <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-neon-green" : "bg-text-muted")} />
            <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-neon-green" : "bg-text-muted")} />
          </div>
          <span className="text-[10px] font-semibold tracking-wider text-text-secondary">
            {session?.shell?.toUpperCase() ?? shell.toUpperCase()}
          </span>
          {session && (
            <span className="ml-2 text-[10px] font-mono text-text-muted">
              · {session.id.slice(0, 8)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {connected ? (
            <button
              type="button"
              onClick={handleSendInterrupt}
              aria-label="Interrupt (Ctrl+C)"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
              disabled={!connected}
            >
              <Power className="h-3 w-3" aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear screen"
            className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy last output"
            className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
          >
            <Copy className="h-3 w-3" aria-hidden />
          </button>
          {!isFullscreen ? (
            <button
              type="button"
              onClick={() => onToggleFullscreen?.(true)}
              aria-label="Fullscreen"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
            >
              <Maximize2 className="h-3 w-3" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onToggleFullscreen?.(false)}
              aria-label="Exit fullscreen"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
            >
              <Minimize2 className="h-3 w-3" aria-hidden />
            </button>
          )}
          <button
            type="button"
            onClick={handleReconnect}
            aria-label={connected ? "Reconnect" : "Reconnecting…"}
            disabled={connected}
            className={cn(
              "term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs",
              connecting && "opacity-50 animate-pulse"
            )}
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="px-3 py-1 border-b border-white/[0.05] bg-viz-red/[0.06]">
          <p className="text-[10px] text-viz-red">
            {error}
            {!connected && (
              <button
                type="button"
                onClick={handleReconnect}
                className="ml-2 underline underline-offset-2 hover:text-viz-cyan"
              >
                Reconnect
              </button>
            )}
          </p>
        </div>
      )}

      {/* Terminal viewport */}
      <div
        className={cn(
          "term-viewport flex-1 min-h-0 relative",
          isFullscreen ? "h-full" : ""
        )}
      />

      {/* Status bar */}
      <div className="term-status-bar flex shrink-0 items-center justify-between px-3 py-1.5 border-t border-white/[0.06]">
        <div className="flex items-center gap-2.5 text-[10px]">
          <span
            className={cn(
              "term-status-indicator flex h-1.5 w-1.5 rounded-full shrink-0",
              connected
                ? "term-status-running"
                : session?.id
                ? "term-status-stopped"
                : "term-status-unsupported"
            )}
          />
          <span className="truncate font-mono text-text-secondary">
            {session ? `cwd: ${session.cwd}` : connecting ? "creating session…" : "disconnected"}
          </span>
          <span className="text-text-muted">· {session?.cols ?? DEFAULT_COLS}×{session?.rows ?? DEFAULT_ROWS}</span>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
          {connected ? "live" : "offline"}
          {session?.id && ` · ${session.id.slice(0, 8)}`}
        </div>
      </div>
    </div>
  );
}
