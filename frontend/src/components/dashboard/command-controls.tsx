"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  CircleStop,
  Command,
  FolderKanban,
  MessageSquare,
  Pause,
  Play,
  Power,
  Radar,
  RefreshCw,
  ShieldCheck,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import type { SystemTelemetry } from "@/lib/dashboard";
import type { VizOverview } from "@/lib/visualizations";
import { cn } from "@/lib/utils";
import { DashPanel } from "./cmdk-ui";

export interface ControlActionResult {
  ok: boolean;
  message: string;
}

export interface CommandControlsProps {
  telemetry: SystemTelemetry | null;
  overview: VizOverview | null;
  paused: boolean;
  refreshing: boolean;
  approvalsCount: number;
  onStartOllama: () => Promise<ControlActionResult>;
  onStopOllama: () => Promise<ControlActionResult>;
  onRefresh: () => void;
  onPauseToggle: () => void;
  onOpenPalette: () => void;
  onOpenNotifications: () => void;
  onOpenApprovals: () => void;
}

const linkClass =
  "inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:bg-white/[0.055] hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50";

export function CommandControls({
  telemetry,
  overview,
  paused,
  refreshing,
  approvalsCount,
  onStartOllama,
  onStopOllama,
  onRefresh,
  onPauseToggle,
  onOpenPalette,
  onOpenNotifications,
  onOpenApprovals,
}: CommandControlsProps) {
  const [busy, setBusy] = useState<"start" | "stop" | null>(null);
  const [result, setResult] = useState<ControlActionResult | null>(null);

  const ollamaConnected = telemetry?.ollama.connected ?? false;
  const control = telemetry?.ollama.control;
  const exeAvailable = control?.executable_available ?? false;
  const managed = control?.managed_process ?? false;

  const runControl = async (kind: "start" | "stop") => {
    setBusy(kind);
    setResult(null);
    try {
      const res = kind === "start" ? await onStartOllama() : await onStopOllama();
      setResult(res);
    } catch (err) {
      setResult({
        ok: false,
        message: err instanceof Error ? err.message : "Runtime control request failed.",
      });
    } finally {
      setBusy(null);
    }
  };

  const startDisabled = busy !== null || ollamaConnected || !telemetry || !exeAvailable;
  const stopDisabled = busy !== null || !managed;

  return (
    <DashPanel
      testId="command-controls-panel"
      eyebrow="Operations"
      title="Command Controls"
      subtitle="Real actions against the local backend. Runtime controls are enabled only when the capability is available and explain why when disabled."
      icon={Command}
      accent="green"
      source="api/system/* + workspace routes"
      updatedAt={telemetry?.generated_at}
      status={telemetry ? "live" : "loading"}
      statusLabel={telemetry ? "controls ready" : "awaiting telemetry"}
      footer={
        <span>
          Ollama start launches the fixed command <code className="font-mono text-text-secondary">ollama serve</code>{" "}
          (PATH executable, no shell, no arguments). Stop only terminates a child process started by
          this backend — externally managed Ollama runtimes are never touched.
        </span>
      }
    >
      <div className="grid gap-3 lg:grid-cols-3">
        {/* Runtime controls */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
            <Power className="h-3 w-3 text-viz-green" aria-hidden />
            Local runtime
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="control-ollama-start"
              onClick={() => runControl("start")}
              disabled={startDisabled}
              title={
                ollamaConnected
                  ? "Ollama is already reachable"
                  : !exeAvailable
                    ? "Ollama executable not found on PATH"
                    : "Start ollama serve as a managed child process"
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-viz-green/40 bg-viz-green/10 px-3 py-2 text-xs font-medium text-viz-green transition-colors hover:bg-viz-green/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-green/50 disabled:cursor-not-allowed disabled:border-white/[0.08] disabled:bg-white/[0.03] disabled:text-text-muted"
            >
              <Play className="h-3.5 w-3.5" aria-hidden />
              {busy === "start" ? "Starting…" : ollamaConnected ? "Ollama running" : "Start Ollama"}
            </button>
            <button
              type="button"
              data-testid="control-ollama-stop"
              onClick={() => runControl("stop")}
              disabled={stopDisabled}
              title={
                managed
                  ? "Stop the Ollama process started by elevyn.log"
                  : "Only an Ollama process started by elevyn.log can be stopped here"
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:border-viz-red/40 hover:text-viz-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-red/50 disabled:cursor-not-allowed disabled:border-white/[0.07] disabled:text-text-muted/60"
            >
              <CircleStop className="h-3.5 w-3.5" aria-hidden />
              {busy === "stop" ? "Stopping…" : "Stop managed Ollama"}
            </button>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-text-muted">
            {!telemetry
              ? "Waiting for telemetry before enabling runtime controls."
              : ollamaConnected
                ? managed
                  ? `Running as backend-managed process PID ${control?.pid ?? "—"}.`
                  : "Running externally — stop is disabled so your existing runtime is never terminated."
                : exeAvailable
                  ? "Ollama is offline. Start it as a backend-managed child process."
                  : "Ollama is offline and no ollama executable was found on PATH."}
          </p>
          {result && (
            <p
              role={result.ok ? "status" : "alert"}
              data-testid="ollama-control-result"
              className={cn(
                "mt-2.5 flex items-start gap-1.5 rounded-md border px-2.5 py-2 text-[11px]",
                result.ok
                  ? "border-viz-green/30 bg-viz-green/[0.07] text-viz-green"
                  : "border-viz-orange/35 bg-viz-orange/[0.08] text-viz-orange"
              )}
            >
              {result.ok ? (
                <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              ) : (
                <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              )}
              <span>{result.message}</span>
            </p>
          )}
          <div className="mt-3 border-t border-white/[0.06] pt-2.5">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              <Bot className="h-3 w-3 text-viz-purple" aria-hidden />
              Agent task
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-text-muted">
              Launch and monitor orchestrated agent jobs in the{" "}
              <Link href="/runs" className="text-viz-cyan hover:underline">
                Runs workspace
              </Link>
              , and manage agent profiles in{" "}
              <Link href="/agents" className="text-viz-cyan hover:underline">
                Agents
              </Link>
              .
            </p>
          </div>
        </div>

        {/* Workspace navigation */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
            <Radar className="h-3 w-3 text-viz-cyan" aria-hidden />
            Launch workspace
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <Link href="/chat" data-testid="control-launch-chat" className={linkClass}>
              <MessageSquare className="h-3.5 w-3.5 text-viz-green" aria-hidden />
              Coding workspace
            </Link>
            <Link href="/terminal" data-testid="control-open-terminal" className={linkClass}>
              <SquareTerminal className="h-3.5 w-3.5 text-viz-green" aria-hidden />
              Terminal
            </Link>
            <Link href="/intelligence" data-testid="control-open-intelligence" className={linkClass}>
              <ShieldCheck className="h-3.5 w-3.5 text-viz-cyan" aria-hidden />
              Intelligence Center
            </Link>
            <Link href="/knowledge" data-testid="control-open-knowledge" className={linkClass}>
              <BookOpen className="h-3.5 w-3.5 text-viz-purple" aria-hidden />
              Knowledge Base
            </Link>
            <Link href="/projects" className={linkClass}>
              <FolderKanban className="h-3.5 w-3.5 text-viz-blue" aria-hidden />
              Projects
            </Link>
            <Link href="/activity" data-testid="control-open-activity" className={linkClass}>
              <Activity className="h-3.5 w-3.5 text-viz-orange" aria-hidden />
              Activity history
            </Link>
          </div>
          <p className="mt-2.5 text-[10.5px] leading-relaxed text-text-muted">
            Security and workspace telemetry live in the Intelligence Center and{" "}
            <Link href="/security" className="text-viz-cyan hover:underline">
              Security Center
            </Link>
            . Background operations:{" "}
            <Link href="/runs" className="text-viz-cyan hover:underline">
              cancel jobs in Runs
            </Link>
            .
          </p>
        </div>

        {/* Dashboard operations */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
            <Command className="h-3 w-3 text-viz-magenta" aria-hidden />
            Dashboard operations
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="control-refresh"
              onClick={onRefresh}
              disabled={refreshing}
              className={linkClass}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} aria-hidden />
              {refreshing ? "Refreshing…" : "Refresh data"}
            </button>
            <button
              type="button"
              data-testid="control-pause"
              onClick={onPauseToggle}
              aria-pressed={paused}
              className={cn(
                linkClass,
                paused && "border-viz-orange/40 bg-viz-orange/10 text-viz-orange hover:border-viz-orange/50 hover:text-viz-orange"
              )}
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
              {paused ? "Resume live updates" : "Pause live updates & motion"}
            </button>
            <button type="button" onClick={onOpenPalette} className={linkClass}>
              <Command className="h-3.5 w-3.5 text-viz-cyan" aria-hidden />
              Command palette
            </button>
            <button type="button" onClick={onOpenNotifications} className={linkClass}>
              <Bell className="h-3.5 w-3.5 text-viz-orange" aria-hidden />
              Notifications
            </button>
            <button
              type="button"
              data-testid="control-open-approvals"
              onClick={onOpenApprovals}
              className={linkClass}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-viz-magenta" aria-hidden />
              Approval requests
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-white/[0.08] px-1 font-mono text-[10px] font-bold text-text-secondary">
                {approvalsCount}
              </span>
            </button>
          </div>
          <div className="mt-3 rounded-lg border border-white/[0.05] bg-black/25 px-2.5 py-2 text-[10.5px] leading-relaxed text-text-muted">
            <span className="font-medium text-text-secondary">Shortcuts:</span>{" "}
            <kbd className="rounded border border-white/10 bg-white/[0.04] px-1 font-mono text-[10px]">Ctrl K</kbd>{" "}
            palette ·{" "}
            <kbd className="rounded border border-white/10 bg-white/[0.04] px-1 font-mono text-[10px]">Esc</kbd>{" "}
            close overlays · fullscreen button on every panel. Pause freezes polling and dashboard
            motion; the backend sampler keeps recording uncancellable host telemetry.
            {overview && (
              <span className="mt-1 block font-mono text-[10px]">
                workspace window: {overview.window} · {overview.counts.conversations} conversation{overview.counts.conversations === 1 ? "" : "s"} stored
              </span>
            )}
          </div>
        </div>
      </div>
    </DashPanel>
  );
}
