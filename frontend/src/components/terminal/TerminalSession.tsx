"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  type TerminalShell,
  terminalWsUrl,
  createTerminalSession,
  resizeTerminalSession,
  cancelTerminalInput,
  type TerminalSession as BackendSession,
} from "@/lib/terminal";
import { cn } from "@/lib/utils";
import {
  Copy,
  Maximize2,
  Minimize2,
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
const RECONNECT_DELAY_MS = 1500;

// xterm.js emits terminal-generated replies (device attributes, cursor
// position reports, focus events, colour reports, ...) through the same
// `onData` event as keyboard input. The PTY forwards those replies into the
// shell's input buffer, where they appear as garbage text on the prompt line.
// Fallback patterns for hosts where xterm's internal user-input event is not
// available.
const TERMINAL_REPLY_PATTERNS: RegExp[] = [
  /^\x1b\[\?[0-9;]*c$/, // DA1
  /^\x1b\[>[0-9;]*c$/, // DA2
  /^\x1b\[\??[0-9]*n$/, // DSR / status report
  /^\x1b\[\??[0-9]+;[0-9]+R$/, // CSR / CPR
  /^\x1b\[\??[0-9]+;[0-9]+\$y$/, // DECRQM
  /^\x1b\[[468];[0-9]+;[0-9]+t$/, // window size report
  /^\x1b\][0-9]+;rgb:[0-9a-f/]+(?:\x07|\x1b\\)$/i, // OSC colour report
  /^\x1b[IO]$/, // focus in/out
  /^\x1bP[^\x1b]*\x1b\\$/, // DCS reply
];

interface XtermCoreService {
  onUserInput?: (listener: () => void) => { dispose(): void };
}

interface XtermWithCore extends Terminal {
  _core?: { coreService?: XtermCoreService };
}

/**
 * TerminalSession renders a single xterm.js PTY session connected to the
 * elevyn.log backend over WebSocket. It owns the backend session lifecycle:
 * creates on mount (when no existing session is passed) and keeps the
 * WebSocket alive with automatic reconnection while the session is running.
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
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(initialSession?.id ?? null);
  const pendingInputRef = useRef<string>("");
  const pendingOutputRef = useRef<string>("");
  const onExitRef = useRef(onExit);
  const onOutputRef = useRef(onOutput);
  const [session, setSession] = useState<BackendSession | null>(
    initialSession ?? null
  );
  const [connecting, setConnecting] = useState(!initialSession);
  const [connected, setConnected] = useState(false);
  const [exited, setExited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  useEffect(() => {
    onExitRef.current = onExit;
    onOutputRef.current = onOutput;
  }, [onExit, onOutput]);

  const writeToTerm = useCallback((data: string) => {
    const term = termRef.current;
    if (term) {
      term.write(data);
    } else {
      pendingOutputRef.current += data;
    }
  }, []);

  // ------------------------------------------------------------------
  // xterm.js lifecycle
  // ------------------------------------------------------------------

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      lineHeight: 1.25,
      fontFamily: '"Geist Mono", Consolas, "Courier New", monospace',
      scrollback: 5000,
      allowProposedApi: true,
      theme: {
        background: "#050505",
        foreground: "#e5e5e5",
        cursor: "#00ff88",
        cursorAccent: "#050505",
        selectionBackground: "rgba(0, 255, 136, 0.30)",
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
    term.open(viewport);
    termRef.current = term;
    fitAddonRef.current = fit;

    if (pendingOutputRef.current) {
      term.write(pendingOutputRef.current);
      pendingOutputRef.current = "";
    }

    // xterm.js fires `onData` for terminal-generated protocol replies as well
    // as genuine user input. Use the internal user-input signal (fired just
    // before `onData` for key presses, paste, IME and mouse reports) to avoid
    // forwarding device replies into the shell's command line.
    const coreService = (term as XtermWithCore)._core?.coreService;
    let userInputPending = false;
    let userInputDisposable: { dispose(): void } | null = null;
    if (coreService?.onUserInput) {
      userInputDisposable = coreService.onUserInput(() => {
        userInputPending = true;
      });
    }
    const hasUserInputSignal = userInputDisposable !== null;

    // Forward xterm input to the WebSocket. Input typed while the socket is
    // still opening is queued and flushed as soon as it connects.
    const dataDisposable = term.onData((data) => {
      if (hasUserInputSignal) {
        const fromUser = userInputPending;
        userInputPending = false;
        if (!fromUser) return;
      } else if (TERMINAL_REPLY_PATTERNS.some((pattern) => pattern.test(data))) {
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      } else {
        pendingInputRef.current += data;
      }
    });

    const resizeDisposable = term.onResize(({ cols, rows }) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      void resizeTerminalSession(sid, cols, rows).catch(() => {});
    });

    const fitNow = () => {
      try {
        fit.fit();
      } catch {
        // Viewport not measurable yet; ResizeObserver will retry.
      }
    };
    const raf = requestAnimationFrame(() => {
      fitNow();
      term.focus();
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        requestAnimationFrame(fitNow);
      });
      observer.observe(viewport);
    }

    const onWindowResize = () => fitNow();
    window.addEventListener("resize", onWindowResize);

    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", onWindowResize);
      userInputDisposable?.dispose();
      dataDisposable.dispose();
      resizeDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  // Refit when the terminal enters/leaves fullscreen.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        fitAddonRef.current?.fit();
      } catch {
        // ignore
      }
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [fullscreen]);

  // Escape exits fullscreen. Listen in the capture phase because xterm's
  // textarea key handler consumes Escape before it would bubble to window.
  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onToggleFullscreen?.(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [fullscreen, onToggleFullscreen]);

  // ------------------------------------------------------------------
  // Backend session creation (only when no session was supplied)
  // ------------------------------------------------------------------

  useEffect(() => {
    if (initialSession) return;
    let mounted = true;
    (async () => {
      setConnecting(true);
      try {
        const created = await createTerminalSession({
          shell,
          cwd: cwd ?? null,
        });
        if (!mounted) {
          // Avoid leaking a PTY if the component unmounted mid-creation.
          void import("@/lib/terminal").then(({ closeTerminalSession }) =>
            closeTerminalSession(created.id).catch(() => {})
          );
          return;
        }
        sessionIdRef.current = created.id;
        setSession(created);
      } catch (err) {
        if (!mounted) return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not create terminal session."
        );
        setConnecting(false);
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------
  // WebSocket connection + reconnect for the active session
  // ------------------------------------------------------------------

  useEffect(() => {
    const sid = session?.id;
    if (!sid) return;
    sessionIdRef.current = sid;

    let disposed = false;
    let exitedLocally = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const flushPendingInput = () => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (pendingInputRef.current) {
        const queued = pendingInputRef.current;
        pendingInputRef.current = "";
        ws.send(JSON.stringify({ type: "input", data: queued }));
      }
    };

    const connect = () => {
      if (disposed || exitedLocally) return;
      setConnecting(true);
      let ws: WebSocket;
      try {
        ws = new WebSocket(terminalWsUrl(sid));
      } catch (err) {
        setConnecting(false);
        setError(
          err instanceof Error ? err.message : "Could not open terminal stream."
        );
        return;
      }
      socket = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) {
          ws.close();
          return;
        }
        setConnecting(false);
        setConnected(true);
        setExited(false);
        setError(null);
        flushPendingInput();
        termRef.current?.focus();
      };

      ws.onmessage = (event) => {
        if (disposed) return;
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
            if (msg.session) setSession(msg.session);
            // Each subscription starts with the server-side bounded output
            // ring. Resetting avoids duplicating output after a reconnect.
            termRef.current?.reset();
            pendingOutputRef.current = "";
            if (msg.data) writeToTerm(msg.data);
          } else if (msg.type === "output" && msg.data) {
            writeToTerm(msg.data);
            onOutputRef.current?.(msg.data);
          } else if (msg.type === "notice") {
            const notice = `\r\n\x1b[33m[elevyn] ${msg.message || ""}\x1b[0m\r\n`;
            writeToTerm(notice);
            onOutputRef.current?.(notice);
          } else if (msg.type === "exit") {
            exitedLocally = true;
            setConnected(false);
            setConnecting(false);
            setExited(true);
            if (msg.session) setSession(msg.session);
            if (sessionIdRef.current) onExitRef.current?.(sessionIdRef.current);
            clearRetry();
          } else if (msg.type === "error") {
            setError(msg.message || "Terminal stream error.");
          }
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onerror = () => {
        if (disposed || wsRef.current !== ws) return;
        setConnected(false);
        setError("Terminal connection error. Retrying…");
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (disposed || exitedLocally) return;
        setConnected(false);
        setConnecting(true);
        clearRetry();
        retryTimer = setTimeout(() => {
          if (!disposed && !exitedLocally && !wsRef.current) connect();
        }, RECONNECT_DELAY_MS);
      };
    };

    connect();

    return () => {
      disposed = true;
      clearRetry();
      const ws = socket ?? wsRef.current;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [session?.id, reconnectNonce, writeToTerm]);

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  const focusTerminal = useCallback(() => {
    termRef.current?.focus();
  }, []);

  const handleClear = useCallback(() => {
    termRef.current?.clear();
    termRef.current?.focus();
  }, []);

  const handleCopy = useCallback(() => {
    const term = termRef.current;
    let text = term?.getSelection() ?? "";
    if (!text && term) {
      const buffer = term.buffer.active;
      for (let i = buffer.length - 1; i >= 0; i -= 1) {
        const line = buffer.getLine(i)?.translateToString(true)?.trim();
        if (line) {
          text = line;
          break;
        }
      }
    }
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {});
    }
    term?.focus();
  }, []);

  const handleSendInterrupt = useCallback(() => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    void cancelTerminalInput(sid).catch(() => {});
    termRef.current?.focus();
  }, []);

  const handleReconnect = useCallback(() => {
    if (exited) return;
    setError(null);
    setReconnectNonce((n) => n + 1);
  }, [exited]);

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  return (
    <div
      ref={rootRef}
      data-testid="terminal-session"
      className={cn(
        "term-panel flex h-full w-full min-h-0 flex-col overflow-hidden rounded-lg border border-white/[0.08]",
        fullscreen && "fixed inset-0 z-[90] h-screen w-screen rounded-none bg-black-deep"
      )}
      onMouseDown={(e) => {
        // Keep keyboard focus on xterm unless the user is clicking a toolbar
        // button or selecting text inside the viewport.
        const target = e.target as HTMLElement | null;
        if (target?.closest("button")) return;
        focusTerminal();
      }}
    >
      {/* Header */}
      <div className="term-panel-header flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="flex h-2 gap-1">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                connected
                  ? "bg-neon-green"
                  : connecting
                    ? "animate-pulse bg-viz-orange"
                    : "bg-text-muted"
              )}
            />
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                connected ? "bg-neon-green" : "bg-text-muted"
              )}
            />
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                connected ? "bg-neon-green" : "bg-text-muted"
              )}
            />
          </div>
          <span className="text-[10px] font-semibold tracking-wider text-text-secondary">
            {session?.shell?.toUpperCase() ?? shell.toUpperCase()}
          </span>
          {session && (
            <span className="ml-1 font-mono text-[10px] text-text-muted">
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
              title="Interrupt (Ctrl+C)"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
            >
              <Power className="h-3 w-3" aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear screen"
            title="Clear screen"
            className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy selection or last line"
            title="Copy selection or last line"
            className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
          >
            <Copy className="h-3 w-3" aria-hidden />
          </button>
          {!fullscreen ? (
            <button
              type="button"
              onClick={() => onToggleFullscreen?.(true)}
              aria-label="Fullscreen"
              title="Fullscreen"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
            >
              <Maximize2 className="h-3 w-3" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onToggleFullscreen?.(false)}
              aria-label="Exit fullscreen"
              title="Exit fullscreen (Esc)"
              className="term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05]"
            >
              <Minimize2 className="h-3 w-3" aria-hidden />
            </button>
          )}
          <button
            type="button"
            onClick={handleReconnect}
            aria-label={connected ? "Reconnect" : "Reconnect now"}
            title={connected ? "Connected" : "Reconnect now"}
            disabled={connected || exited || connecting}
            className={cn(
              "term-toolbar-btn flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-xs hover:bg-white/[0.05] disabled:opacity-40",
              connecting && !connected && "animate-pulse"
            )}
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="shrink-0 border-b border-white/[0.05] bg-viz-red/[0.06] px-3 py-1">
          <p className="text-[10px] text-viz-red">
            {error}
            {!connected && !exited && (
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

      {/* Terminal viewport — xterm.js mounts into this dedicated element. */}
      <div
        ref={viewportRef}
        data-testid="terminal-viewport"
        className={cn(
          "term-viewport relative min-h-0 flex-1 overflow-hidden",
          fullscreen && "flex-1"
        )}
      />

      {/* Status bar */}
      <div className="term-status-bar flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.06] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2.5 text-[10px]">
          <span
            className={cn(
              "term-status-indicator flex h-1.5 w-1.5 shrink-0 rounded-full",
              connected
                ? "term-status-running"
                : exited
                  ? "term-status-stopped"
                  : "term-status-unsupported"
            )}
          />
          <span className="truncate font-mono text-text-secondary">
            {session
              ? `cwd: ${session.cwd}`
              : connecting
                ? "creating session…"
                : "disconnected"}
          </span>
          <span className="shrink-0 text-text-muted">
            · {session?.cols ?? DEFAULT_COLS}×{session?.rows ?? DEFAULT_ROWS}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-text-muted">
          {exited
            ? `exited${session?.exit_code !== null && session?.exit_code !== undefined ? ` (${session.exit_code})` : ""}`
            : connected
              ? "live"
              : connecting
                ? "connecting"
                : "offline"}
          {session?.id && ` · ${session.id.slice(0, 8)}`}
        </div>
      </div>
    </div>
  );
}
