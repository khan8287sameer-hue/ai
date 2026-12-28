"use client";

import Link from "next/link";
import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Command,
  Cpu,
  Database,
  GitBranch,
  HardDrive,
  MemoryStick,
  MessageSquarePlus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import type { SystemPulse, SystemTelemetry } from "@/lib/dashboard";
import type { VizOverview } from "@/lib/visualizations";
import { cn } from "@/lib/utils";
import { formatClock, formatCompactNumber } from "@/lib/viz-theme";
import { formatUptime } from "./cmdk-ui";

export interface HeroProps {
  telemetry: SystemTelemetry | null;
  pulse: SystemPulse | null;
  overview: VizOverview | null;
  telemetryError: string | null;
  overviewError: string | null;
  loading: boolean;
  paused: boolean;
  refreshing: boolean;
  reducedMotion: boolean;
  attentionCount: number;
  approvalsCount: number;
  onPauseToggle: () => void;
  onRefresh: () => void;
  onOpenPalette: () => void;
  onOpenNotifications: () => void;
  onOpenApprovals: () => void;
}

function clampPct(value: number | null | undefined): number {
  if (value === null || value === undefined || Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function Ring({
  radius,
  percent,
  color,
  width = 8,
  dim = false,
  transition,
}: {
  radius: number;
  percent: number;
  color: string;
  width?: number;
  dim?: boolean;
  transition: boolean;
}) {
  const circ = 2 * Math.PI * radius;
  const dash = (clampPct(percent) / 100) * circ;
  return (
    <g transform="rotate(-90 180 180)">
      <circle
        cx="180"
        cy="180"
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.055)"
        strokeWidth={width}
      />
      <circle
        cx="180"
        cy="180"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circ}`}
        opacity={dim ? 0.35 : 0.95}
        style={{
          transition: transition ? "stroke-dasharray 700ms cubic-bezier(0.22,1,0.36,1)" : "none",
          filter: dim ? undefined : `drop-shadow(0 0 5px ${color}66)`,
        }}
      />
    </g>
  );
}

function LogoMark() {
  return (
    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-viz-green/35 bg-gradient-to-br from-viz-green/20 via-viz-cyan/10 to-transparent shadow-[0_0_28px_-6px_rgba(0,255,136,0.45)]">
      <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden>
        <defs>
          <linearGradient id="hero-logo-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#00ff88" />
            <stop offset="55%" stopColor="#22e4ff" />
            <stop offset="100%" stopColor="#4f8cff" />
          </linearGradient>
        </defs>
        <path
          d="M16 2.6 27.6 9.3v13.4L16 29.4 4.4 22.7V9.3L16 2.6Z"
          fill="none"
          stroke="url(#hero-logo-grad)"
          strokeWidth="1.5"
        />
        <path
          d="M11 10.5h10M11 16h7.5M11 21.5h10"
          fill="none"
          stroke="url(#hero-logo-grad)"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <circle cx="21.5" cy="16" r="1.9" fill="#00ff88" />
      </svg>
    </span>
  );
}

export function CommandHero({
  telemetry,
  pulse,
  overview,
  telemetryError,
  overviewError,
  loading,
  paused,
  refreshing,
  reducedMotion,
  attentionCount,
  approvalsCount,
  onPauseToggle,
  onRefresh,
  onOpenPalette,
  onOpenNotifications,
  onOpenApprovals,
}: HeroProps) {
  const cpu = telemetry?.cpu.percent ?? null;
  const ram = telemetry?.memory.percent ?? null;
  const disk = telemetry?.disk.percent ?? null;
  const gpu = telemetry?.gpu.supported ? telemetry.gpu.percent : null;
  const backendOk = Boolean(telemetry && !telemetryError);
  const degraded = Boolean(telemetryError || overviewError);
  const statusLabel = loading && !telemetry
    ? "Connecting"
    : degraded
      ? "Degraded"
      : backendOk
        ? "Systems nominal"
        : "Offline";
  const statusTone = loading && !telemetry
    ? "text-viz-cyan border-viz-cyan/30 bg-viz-cyan/10"
    : degraded
      ? "text-viz-orange border-viz-orange/35 bg-viz-orange/10"
      : backendOk
        ? "text-viz-green border-viz-green/35 bg-viz-green/10"
        : "text-viz-red border-viz-red/35 bg-viz-red/10";
  const activeModel = telemetry?.ollama.active_model ?? overview?.runtime.current_model ?? "—";
  const ollamaConnected = telemetry ? telemetry.ollama.connected : overview?.runtime.ollama_connected ?? null;
  const runningModels = telemetry?.ollama.running_models ?? overview?.runtime.active_models ?? [];
  const inFlight = overview?.streaming_messages ?? null;
  const transition = !paused && !reducedMotion;
  const counts = overview?.counts;
  const git = overview?.git;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    icon: typeof Activity;
    tone: string;
    testId: string;
  }> = [
    {
      label: "Conversations",
      value: counts ? formatCompactNumber(counts.conversations) : "—",
      sub: counts ? `${formatCompactNumber(counts.messages)} messages stored` : "waiting for local DB",
      icon: MessageSquarePlus,
      tone: "text-viz-cyan",
      testId: "hero-kpi-conversations",
    },
    {
      label: "Agents",
      value: counts ? formatCompactNumber(counts.agents) : "—",
      sub: overview ? `${overview.agents.enabled} enabled · config only` : "waiting for local DB",
      icon: Bot,
      tone: "text-viz-purple",
      testId: "hero-kpi-agents",
    },
    {
      label: "Tool runs",
      value: counts ? formatCompactNumber(counts.tool_executions) : "—",
      sub: overview ? `${overview.tools.completed} completed · simulated` : "waiting for local DB",
      icon: Wrench,
      tone: "text-viz-orange",
      testId: "hero-kpi-tool-runs",
    },
    {
      label: "Knowledge",
      value: counts ? formatCompactNumber(counts.knowledge_documents) : "—",
      sub: overview ? `${formatCompactNumber(overview.knowledge.total_characters)} chars indexed` : "waiting for local DB",
      icon: BookOpen,
      tone: "text-fuchsia-300",
      testId: "hero-kpi-knowledge",
    },
    {
      label: "Memory",
      value: counts ? formatCompactNumber(counts.memory_entries) : "—",
      sub: overview ? `${overview.memory.global} global · ${overview.memory.project_scoped} scoped` : "waiting for local DB",
      icon: Database,
      tone: "text-rose-300",
      testId: "hero-kpi-memory",
    },
    {
      label: "Repositories",
      value: counts ? formatCompactNumber(counts.git_repositories) : "—",
      sub: git ? (git.total > 0 ? `${git.clean} clean · ${git.dirty} dirty` : "none registered yet") : "waiting for local DB",
      icon: GitBranch,
      tone: "text-viz-green",
      testId: "hero-kpi-repos",
    },
  ];

  const legend = [
    {
      label: "CPU",
      value: cpu === null ? "—" : `${cpu.toFixed(0)}%`,
      sub: telemetry ? `${telemetry.cpu.logical_cores} logical cores` : "psutil",
      color: "#22e4ff",
      icon: Cpu,
    },
    {
      label: "Memory",
      value: ram === null ? "—" : `${ram.toFixed(0)}%`,
      sub: telemetry ? `${telemetry.memory.used_gib.toFixed(1)} / ${telemetry.memory.total_gib.toFixed(1)} GB` : "psutil",
      color: "#ff4fd8",
      icon: MemoryStick,
    },
    {
      label: "Disk",
      value: disk === null ? "—" : `${disk.toFixed(0)}%`,
      sub: telemetry ? `${telemetry.disk.used_gib.toFixed(0)} / ${telemetry.disk.total_gib.toFixed(0)} GB on ${telemetry.disk.path}` : "psutil",
      color: "#ffb020",
      icon: HardDrive,
    },
    {
      label: "GPU",
      value: telemetry ? (telemetry.gpu.supported ? (gpu === null ? "N/A" : `${gpu.toFixed(0)}%`) : "N/A") : "—",
      sub: telemetry ? (telemetry.gpu.supported ? "PDH GPU Engine counters" : "utilization unsupported here") : "probe pending",
      color: "#00ff88",
      icon: Zap,
    },
  ];

  return (
    <section
      data-testid="command-hero"
      className={cn(
        "dash-hero dash-hero-grid viz-scanlines relative overflow-hidden rounded-2xl border border-white/[0.07]",
        (paused || reducedMotion) && "dash-anim-paused"
      )}
    >
      <div className="dash-hero-beam" aria-hidden />
      <div className="relative grid gap-8 p-5 sm:p-7 xl:grid-cols-12 xl:gap-6 xl:p-9">
        {/* Left: identity + command bar */}
        <div className="flex min-w-0 flex-col xl:col-span-7">
          <div className="flex flex-wrap items-center gap-2.5">
            <LogoMark />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-semibold tracking-[0.28em] text-text-primary">
                ELEVYN.LOG
              </span>
              <span className="h-3 w-px bg-white/15" aria-hidden />
              <span className="text-[10px] font-semibold uppercase tracking-[0.28em] text-viz-cyan">
                AI Command Centre
              </span>
            </div>
            <span className="ml-auto hidden items-center gap-1 rounded-full border border-white/[0.08] bg-black/30 px-2 py-0.5 font-mono text-[10px] text-text-muted sm:inline-flex">
              <ShieldCheck className="h-3 w-3 text-viz-green" aria-hidden />
              local-first · loopback only
            </span>
          </div>

          <h1 className="dash-rise mt-6 max-w-2xl text-[2.15rem] font-semibold leading-[1.02] tracking-[-0.035em] text-text-primary sm:text-5xl xl:text-[3.4rem]">
            Command your local
            <span className="block bg-gradient-to-r from-viz-green via-viz-cyan to-viz-blue bg-clip-text text-transparent">
              intelligence.
            </span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-text-secondary sm:text-[15px]">
            One operating surface for your local models, telemetry, activity and
            agent configuration. Every signal below is measured from this machine or
            your local database — never fabricated.
          </p>

          {/* Live status strip */}
          <div className="mt-6 flex flex-wrap items-center gap-2 text-[11px]">
            <span
              data-testid="hero-status"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold uppercase tracking-[0.12em]",
                statusTone
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full bg-current",
                  !degraded && "dash-blink"
                )}
              />
              {statusLabel}
            </span>
            <span
              data-testid="hero-model"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/30 px-2.5 py-1 text-text-secondary"
            >
              <Sparkles className="h-3 w-3 text-viz-cyan" aria-hidden />
              <span className="text-text-muted">Provider</span>
              <span className="font-medium text-text-primary">
                {ollamaConnected === null ? "Ollama" : ollamaConnected ? "Ollama · connected" : "Ollama · offline"}
              </span>
              <span className="text-text-muted">/</span>
              <span className="max-w-[150px] truncate font-mono text-viz-cyan">{activeModel}</span>
            </span>
            <span
              data-testid="hero-uptime"
              title={telemetry ? `System booted ${telemetry.uptime.boot_time}` : undefined}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/30 px-2.5 py-1 text-text-secondary"
            >
              <Clock className="h-3 w-3 text-viz-purple" aria-hidden />
              <span className="text-text-muted">Backend up</span>
              <span className="font-mono tabular-nums text-text-primary">
                {telemetry ? formatUptime(telemetry.uptime.backend_seconds) : "—"}
              </span>
            </span>
            <span
              data-testid="hero-ops"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/30 px-2.5 py-1 text-text-secondary"
            >
              <Radio className="h-3 w-3 text-viz-green" aria-hidden />
              <span className="text-text-muted">In flight</span>
              <span className="font-mono tabular-nums text-text-primary">
                {inFlight === null ? "—" : inFlight}
              </span>
              <span className="text-text-muted">streams ·</span>
              <span className="font-mono tabular-nums text-text-primary">{runningModels.length}</span>
              <span className="text-text-muted">models loaded</span>
            </span>
          </div>

          {degraded && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-viz-orange/30 bg-viz-orange/[0.08] px-3 py-2 text-xs text-viz-orange"
            >
              <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                {telemetryError
                  ? `Telemetry endpoint failed: ${telemetryError}`
                  : `Database overview failed: ${overviewError}`}{" "}
                Showing only data that loaded.
              </span>
            </div>
          )}

          {/* Global command input (opens the palette) */}
          <button
            type="button"
            data-testid="hero-command-input"
            onClick={onOpenPalette}
            aria-label="Open global command palette to search local records or run commands"
            className="group mt-6 flex w-full items-center gap-3 rounded-xl border border-white/[0.09] bg-black/45 px-3.5 py-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all hover:border-viz-cyan/45 hover:bg-black/60 hover:shadow-[0_0_38px_-14px_rgba(34,228,255,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60 sm:px-4"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-viz-cyan/25 bg-viz-cyan/10 text-viz-cyan transition-colors group-hover:bg-viz-cyan/15">
              <Search className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-text-secondary">
              Search local records or run a command
              <span className="hidden text-text-muted sm:inline">
                {" "}— navigate, switch model, refresh, pause…
              </span>
            </span>
            <span className="hidden items-center gap-1 sm:inline-flex">
              <kbd className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                Ctrl
              </kbd>
              <kbd className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                K
              </kbd>
            </span>
            <Command className="h-4 w-4 shrink-0 text-text-muted sm:hidden" aria-hidden />
          </button>

          {/* Quick controls */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Link
              href="/chat"
              data-testid="hero-new-chat"
              className="inline-flex items-center gap-1.5 rounded-lg border border-viz-green/35 bg-viz-green/10 px-3 py-1.5 text-xs font-medium text-viz-green transition-colors hover:bg-viz-green/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-green/50"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
              New chat
            </Link>
            <Link
              href="/terminal"
              data-testid="hero-terminal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50"
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden />
              Terminal
            </Link>
            <button
              type="button"
              data-testid="hero-refresh"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} aria-hidden />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              data-testid="hero-pause"
              onClick={onPauseToggle}
              aria-pressed={paused}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-orange/50",
                paused
                  ? "border-viz-orange/40 bg-viz-orange/10 text-viz-orange hover:bg-viz-orange/20"
                  : "border-white/[0.09] bg-white/[0.03] text-text-primary hover:border-viz-orange/40 hover:text-viz-orange"
              )}
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
              {paused ? "Resume motion" : "Pause motion"}
            </button>
            <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" aria-hidden />
            <button
              type="button"
              data-testid="hero-notifications"
              onClick={onOpenNotifications}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden />
              Notifications
              {attentionCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-viz-orange px-1 font-mono text-[10px] font-bold text-black">
                  {attentionCount}
                </span>
              )}
            </button>
            <button
              type="button"
              data-testid="hero-approvals"
              onClick={onOpenApprovals}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              Approvals
              <span
                className={cn(
                  "ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold",
                  approvalsCount > 0 ? "bg-viz-magenta text-black" : "bg-white/[0.08] text-text-secondary"
                )}
              >
                {approvalsCount}
              </span>
            </button>
          </div>
        </div>

        {/* Right: live reactor */}
        <div className="relative flex min-w-0 flex-col items-center justify-center xl:col-span-5">
          <div className="relative flex w-full max-w-[420px] flex-col items-center">
            <div className="relative aspect-square w-full max-w-[330px] sm:max-w-[360px]" data-testid="hero-reactor">
              <div className="dash-scan-beam" aria-hidden />
              <svg
                viewBox="0 0 360 360"
                className="h-full w-full"
                role="img"
                aria-label={`Live resource reactor: CPU ${cpu === null ? "unavailable" : `${cpu}%`}, memory ${ram === null ? "unavailable" : `${ram}%`}, disk ${disk === null ? "unavailable" : `${disk}%`}, GPU ${telemetry?.gpu.supported ? (gpu === null ? "pending" : `${gpu}%`) : "unsupported"}`}
              >
                <defs>
                  <radialGradient id="reactor-core" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#22e4ff" stopOpacity="0.16" />
                    <stop offset="55%" stopColor="#4f8cff" stopOpacity="0.06" />
                    <stop offset="100%" stopColor="#04070b" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="reactor-sweep" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#22e4ff" stopOpacity="0" />
                    <stop offset="100%" stopColor="#22e4ff" stopOpacity="0.5" />
                  </linearGradient>
                </defs>
                <circle cx="180" cy="180" r="150" fill="url(#reactor-core)" />

                {/* outer tick ring */}
                <g className="dash-orbit-spin" opacity="0.75">
                  {Array.from({ length: 72 }).map((_, i) => {
                    const angle = (i / 72) * Math.PI * 2;
                    const major = i % 6 === 0;
                    const r1 = major ? 166 : 170;
                    const r2 = 174;
                    return (
                      <line
                        key={i}
                        x1={(180 + Math.cos(angle) * r1).toFixed(2)}
                        y1={(180 + Math.sin(angle) * r1).toFixed(2)}
                        x2={(180 + Math.cos(angle) * r2).toFixed(2)}
                        y2={(180 + Math.sin(angle) * r2).toFixed(2)}
                        stroke={major ? "rgba(34,228,255,0.55)" : "rgba(148,163,184,0.3)"}
                        strokeWidth={major ? 1.4 : 0.8}
                      />
                    );
                  })}
                </g>

                {/* orbit rings with satellites */}
                <g className="dash-orbit-spin-reverse">
                  <circle
                    cx="180"
                    cy="180"
                    r="158"
                    fill="none"
                    stroke="rgba(167,139,250,0.28)"
                    strokeWidth="1"
                    strokeDasharray="2 9"
                  />
                  <circle cx="338" cy="180" r="3" fill="#a78bfa" />
                  <circle cx="22" cy="180" r="1.8" fill="#22e4ff" />
                </g>
                <g className="dash-orbit-spin-fast">
                  <circle
                    cx="180"
                    cy="180"
                    r="146"
                    fill="none"
                    stroke="rgba(0,255,136,0.18)"
                    strokeWidth="1"
                  />
                  <circle cx="180" cy="34" r="2.4" fill="#00ff88" />
                </g>

                {/* data rings */}
                <Ring radius={132} percent={cpu ?? 0} color="#22e4ff" width={9} transition={transition} />
                <Ring radius={111} percent={ram ?? 0} color="#ff4fd8" width={8} transition={transition} />
                <Ring radius={92} percent={disk ?? 0} color="#ffb020" width={7} transition={transition} />
                <Ring
                  radius={74}
                  percent={telemetry?.gpu.supported ? gpu ?? 0 : 0}
                  color="#00ff88"
                  width={6}
                  dim={!telemetry?.gpu.supported}
                  transition={transition}
                />
              </svg>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[9px] font-semibold uppercase tracking-[0.3em] text-viz-cyan/80">
                  CPU load
                </span>
                <span
                  data-testid="hero-reactor-cpu"
                  className="mt-0.5 font-mono text-4xl font-semibold tabular-nums tracking-tight text-text-primary sm:text-[2.6rem]"
                >
                  {cpu === null ? "—" : `${cpu.toFixed(0)}%`}
                </span>
                <span className="mt-1 max-w-[110px] text-center text-[10px] leading-tight text-text-muted">
                  {telemetry
                    ? `${telemetry.cpu.logical_cores} threads · ${telemetry.cpu.frequency_mhz ? `${(telemetry.cpu.frequency_mhz / 1000).toFixed(1)} GHz` : "freq n/a"}`
                    : "telemetry pending"}
                </span>
                <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-black/40 px-2 py-0.5 font-mono text-[9px] text-text-muted">
                  <Activity className="h-2.5 w-2.5 text-viz-green" aria-hidden />
                  {telemetry ? `pid ${telemetry.process.pid} · ${telemetry.process.rss_mb.toFixed(0)} MB` : "no snapshot"}
                </span>
              </div>
            </div>

            <div className="mt-3 grid w-full grid-cols-2 gap-2">
              {legend.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-2"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color, boxShadow: `0 0 10px ${item.color}88` }}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                        {item.label}
                      </span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-text-primary">
                        {item.value}
                      </span>
                    </div>
                    <p className="truncate text-[10px] text-text-muted">{item.sub}</p>
                  </div>
                </div>
              ))}
            </div>
            <p
              data-testid="hero-telemetry-source"
              className="mt-2.5 text-center font-mono text-[10px] text-text-muted"
            >
              {telemetry
                ? `Measured ${formatClock(telemetry.generated_at)} · ${telemetry.data_source}${pulse ? ` · ${pulse.samples.length} history pts` : ""}`
                : telemetryError
                  ? "Telemetry source unreachable"
                  : "Waiting for first telemetry sample…"}
            </p>
          </div>
        </div>
      </div>

      {/* KPI strip */}
      <div className="relative mx-5 mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.07] sm:mx-7 sm:grid-cols-3 sm:mb-7 xl:mx-9 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <div key={kpi.label} data-testid={kpi.testId} className="min-w-0 bg-[#070b12]/95 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                {kpi.label}
              </span>
              <kpi.icon className={cn("h-3.5 w-3.5 shrink-0", kpi.tone)} aria-hidden />
            </div>
            <p className={cn("mt-1 font-mono text-2xl font-semibold tabular-nums leading-none tracking-tight", kpi.tone)}>
              {kpi.value}
            </p>
            <p className="mt-1.5 truncate text-[10px] text-text-muted">{kpi.sub}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
