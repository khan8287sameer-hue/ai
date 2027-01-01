"use client";

/**
 * Intelligence Center orchestrator.
 *
 * Layout:
 *   1. AI Neural Orchestration Matrix  — always live
 *   2. Workspace Network Topology      — live, or labelled synthetic preview
 *   3. Global Threat Globe             — live (empty until verified feed) or preview
 *   4. Spectral Analytics Suite        — always live (lazy ECharts chunk)
 *   5. Security Posture & Integrity    — always live
 *
 * Preview mode never alters the neural matrix, analytics or security panels.
 */

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity,
  BadgeCheck,
  BrainCircuit,
  Database,
  Gauge,
  Globe2,
  Layers,
  LoaderCircle,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  VizAiGraph,
  VizOverview,
  VizThreats,
  VizTopology,
  VizWindow,
} from "@/lib/visualizations";
import {
  VIZ_WINDOWS,
  getVizAiGraph,
  getVizOverview,
  getVizThreats,
  getVizTopology,
} from "@/lib/visualizations";
import { formatDateTime } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import {
  type MemoryInfoLike,
  readHeapMemory,
  useFps,
  usePrefersReducedMotion,
  useWebGLSupport,
} from "./hooks";
import { NeuralMatrix } from "./neural-matrix";
import { TopologyExplorer } from "./topology-explorer";
import { ThreatGlobe } from "./threat-globe";
import { SecurityTelemetry } from "./security-telemetry";
import { LiveDot, VizPill } from "./viz-ui";

const AnalyticsPanel = dynamic(() => import("./analytics-panel"), {
  ssr: false,
  loading: () => (
    <div
      data-testid="analytics-loading"
      className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-viz-blue/25 bg-white/[0.02] p-8 text-center"
      role="status"
    >
      <LoaderCircle
        className="h-5 w-5 animate-spin text-viz-cyan"
        aria-hidden="true"
      />
      <div>
        <p className="text-sm font-medium text-text-primary">
          Loading spectral analytics engine…
        </p>
        <p className="mt-1 text-[11px] text-text-muted">
          ECharts is loaded on demand in a separate client chunk.
        </p>
      </div>
    </div>
  ),
});

type Mode = "live" | "preview";

function toErrorMessage(reason: unknown, fallback: string): string {
  if (reason instanceof Error && reason.message) return reason.message;
  if (typeof reason === "string" && reason) return reason;
  return fallback;
}

interface PerfCellProps {
  label: string;
  value: string;
  tone?: "default" | "cyan" | "purple" | "orange" | "green";
  testId: string;
  title?: string;
}

function PerfCell({
  label,
  value,
  tone = "default",
  testId,
  title,
}: PerfCellProps) {
  const color =
    tone === "cyan"
      ? "text-viz-cyan"
      : tone === "purple"
        ? "text-viz-purple"
        : tone === "orange"
          ? "text-viz-orange"
          : tone === "green"
            ? "text-neon-green"
            : "text-text-primary";
  return (
    <div
      className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-black/25 px-2.5 py-1.5"
      title={title}
    >
      <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted">
        {label}
      </span>
      <span
        className={cn("truncate font-mono text-[11px] tabular-nums", color)}
        data-testid={testId}
      >
        {value}
      </span>
    </div>
  );
}

export function IntelligenceCenter() {
  const [mode, setMode] = useState<Mode>("live");
  const previewMode = mode === "preview";
  const [vizWindow, setVizWindow] = useState<VizWindow>("7d");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [paused, setPaused] = useState(false);

  const [overview, setOverview] = useState<VizOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [aiGraph, setAiGraph] = useState<VizAiGraph | null>(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [aiError, setAiError] = useState<string | null>(null);

  const [topology, setTopology] = useState<VizTopology | null>(null);
  const [topologyLoading, setTopologyLoading] = useState(true);
  const [topologyError, setTopologyError] = useState<string | null>(null);

  const [threats, setThreats] = useState<VizThreats | null>(null);
  const [threatsLoading, setThreatsLoading] = useState(true);
  const [threatsError, setThreatsError] = useState<string | null>(null);

  // Preview datasets are built client-side against one stable "now" timestamp
  // (set after mount to avoid SSR/client hydration drift).
  const [demoNowMs, setDemoNowMs] = useState(0);
  const [heap, setHeap] = useState<MemoryInfoLike | null | undefined>(undefined);

  const prefersReduced = usePrefersReducedMotion();
  const webglSupported = useWebGLSupport();
  const fps = useFps(!paused && !prefersReduced);

  useEffect(() => {
    const id = window.setTimeout(() => setDemoNowMs(Date.now()), 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const measure = () => setHeap(readHeapMemory());
    const first = window.setTimeout(measure, 0);
    const interval = window.setInterval(measure, 3000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, []);

  // Always-live endpoints: overview (analytics + security) and AI graph.
  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      setOverviewLoading(true);
      setOverviewError(null);
      setAiLoading(true);
      setAiError(null);

      const [overviewResult, aiResult] = await Promise.allSettled([
        getVizOverview(vizWindow, ctrl.signal),
        getVizAiGraph(vizWindow, ctrl.signal),
      ]);
      if (ctrl.signal.aborted) return;

      if (overviewResult.status === "fulfilled") {
        setOverview(overviewResult.value);
      } else {
        setOverviewError(
          toErrorMessage(overviewResult.reason, "Failed to load overview")
        );
      }
      setOverviewLoading(false);

      if (aiResult.status === "fulfilled") {
        setAiGraph(aiResult.value);
      } else {
        setAiError(
          toErrorMessage(aiResult.reason, "Failed to load AI neural graph")
        );
      }
      setAiLoading(false);
    })();
    return () => ctrl.abort();
  }, [vizWindow, refreshNonce]);

  // Live-only topology + threat endpoints. Skipped in preview mode (preview
  // datasets are generated locally and never mixed with live responses).
  useEffect(() => {
    if (previewMode) return;
    const ctrl = new AbortController();
    void (async () => {
      setTopologyLoading(true);
      setTopologyError(null);
      setThreatsLoading(true);
      setThreatsError(null);

      const [topologyResult, threatsResult] = await Promise.allSettled([
        getVizTopology(vizWindow, ctrl.signal),
        getVizThreats(vizWindow, ctrl.signal),
      ]);
      if (ctrl.signal.aborted) return;

      if (topologyResult.status === "fulfilled") {
        setTopology(topologyResult.value);
      } else {
        setTopologyError(
          toErrorMessage(topologyResult.reason, "Failed to load topology")
        );
      }
      setTopologyLoading(false);

      if (threatsResult.status === "fulfilled") {
        setThreats(threatsResult.value);
      } else {
        setThreatsError(
          toErrorMessage(threatsResult.reason, "Failed to load threat status")
        );
      }
      setThreatsLoading(false);
    })();
    return () => ctrl.abort();
  }, [vizWindow, refreshNonce, previewMode]);

  const retryAll = () => setRefreshNonce((n) => n + 1);

  const liveErrorCount = useMemo(() => {
    const list = [overviewError, aiError];
    if (!previewMode) list.push(topologyError, threatsError);
    return list.filter(Boolean).length;
  }, [
    overviewError,
    aiError,
    topologyError,
    threatsError,
    previewMode,
  ]);

  const anyLoading =
    overviewLoading ||
    aiLoading ||
    (!previewMode && (topologyLoading || threatsLoading));

  const connectionTone: "live" | "orange" | "cyan" = liveErrorCount > 0
    ? "orange"
    : anyLoading
      ? "cyan"
      : "live";
  const connectionLabel =
    liveErrorCount > 0
      ? `Degraded · ${liveErrorCount} endpoint${liveErrorCount === 1 ? "" : "s"} failed`
      : anyLoading
        ? "Syncing local endpoints…"
        : previewMode
          ? "Connected · live backend + preview overlays"
          : `Connected · ${(process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000").replace(/^https?:\/\//, "")}`;

  const sourceLabel = overview
    ? previewMode
      ? "Live SQLite + synthetic preview layers (topology, threats)"
      : overview.data_source
    : overviewLoading
      ? "Connecting to local database…"
      : "unavailable";

  const lastUpdated = overview?.generated_at ?? aiGraph?.generated_at ?? null;

  const perf = {
    fps:
      paused || prefersReduced
        ? "Paused"
        : fps === null
          ? "measuring…"
          : `${fps} fps`,
    heap:
      heap === undefined
        ? "measuring…"
        : heap === null
          ? "N/A in this browser"
          : `${(heap.usedJSHeapSize / 1048576).toFixed(0)} / ${(
              heap.jsHeapSizeLimit / 1048576
            ).toFixed(0)} MB`,
    webgl:
      webglSupported === null
        ? "detecting…"
        : webglSupported
          ? "Available · 3D ready"
          : "Unavailable · 2D fallback",
    motion: prefersReduced
      ? "Reduced-motion OS setting"
      : paused
        ? "Paused by user"
        : "Animating in-view panels",
  };

  const neuralKey = `neural:${vizWindow}:${aiGraph?.generated_at ?? "none"}`;
  const topologyKey = `topology:${previewMode ? "preview" : "live"}:${vizWindow}:${
    previewMode ? demoNowMs : topology?.generated_at ?? "none"
  }`;
  const threatKey = `threat:${previewMode ? "preview" : "live"}:${vizWindow}:${
    previewMode ? demoNowMs : threats?.generated_at ?? "none"
  }`;

  return (
    <div className="space-y-5" data-testid="intelligence-center">
      {/* ================================================================== */}
      {/* Command HUD                                                         */}
      {/* ================================================================== */}
      <section
        className="viz-hero viz-scanlines relative overflow-hidden rounded-2xl border border-white/[0.08] p-4 sm:p-6"
        data-testid="intel-hud"
        aria-labelledby="intel-hud-title"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-32 h-72 w-72 rounded-full bg-viz-cyan/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 top-0 h-72 w-72 rounded-full bg-viz-purple/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-1/3 h-40 w-72 rounded-full bg-viz-magenta/[0.06] blur-3xl"
        />

        <div className="relative flex flex-col gap-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.24em] text-viz-cyan">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-viz-cyan/35 bg-viz-cyan/10">
                  <Radar className="h-3 w-3" aria-hidden="true" />
                </span>
                elevyn.log · Cyber Intelligence Command Center
                <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-px font-mono text-[9px] tracking-[0.14em] text-text-muted">
                  SECTOR 01
                </span>
              </p>
              <h1
                id="intel-hud-title"
                className="mt-2 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl"
              >
                Intelligence{" "}
                <span className="bg-gradient-to-r from-viz-cyan via-viz-purple to-viz-magenta bg-clip-text text-transparent">
                  Command Center
                </span>
              </h1>
              <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-text-secondary sm:text-[13px]">
                Five live-capable intelligence surfaces over the local elevyn.log
                workspace: neural orchestration, workspace topology, global
                threat geography, spectral analytics and security posture. Every
                live mark traces to persisted local records or runtime state —
                synthetic data appears only inside clearly-labelled preview
                layers.
              </p>
            </div>

            {/* Primary controls */}
            <div className="flex shrink-0 flex-col gap-2.5 xl:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex rounded-lg border border-white/10 bg-black/40 p-0.5"
                  role="group"
                  aria-label="Data mode"
                  data-testid="intel-mode-toggle"
                >
                  <button
                    type="button"
                    onClick={() => setMode("live")}
                    aria-pressed={!previewMode}
                    data-testid="intel-mode-live"
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                      !previewMode
                        ? "bg-neon-green/15 text-neon-green shadow-[inset_0_0_0_1px_rgba(0,255,136,0.25)]"
                        : "text-text-secondary hover:text-text-primary"
                    )}
                  >
                    <LiveDot tone={!previewMode ? "live" : "off"} />
                    Live
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("preview")}
                    aria-pressed={previewMode}
                    data-testid="intel-mode-preview"
                    title="Load clearly-labelled synthetic datasets for topology and threat geography only"
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                      previewMode
                        ? "bg-viz-orange/15 text-viz-orange shadow-[inset_0_0_0_1px_rgba(255,176,32,0.3)]"
                        : "text-text-secondary hover:text-text-primary"
                    )}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Illustrative Preview
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  aria-pressed={paused}
                  data-testid="intel-pause-toggle"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                    paused
                      ? "border-viz-orange/40 bg-viz-orange/10 text-viz-orange"
                      : "border-white/10 bg-black/40 text-text-secondary hover:border-viz-cyan/35 hover:text-viz-cyan"
                  )}
                >
                  {paused ? (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {paused ? "Resume animations" : "Pause animations"}
                </button>

                <button
                  type="button"
                  onClick={retryAll}
                  data-testid="intel-refresh"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-viz-cyan/35 hover:text-viz-cyan"
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      anyLoading && "animate-spin motion-reduce:animate-none"
                    )}
                    aria-hidden="true"
                  />
                  Refresh
                </button>
              </div>

              {/* Window selector */}
              <div
                className="inline-flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Time window"
                data-testid="intel-window-toggle"
              >
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                  Window
                </span>
                {VIZ_WINDOWS.map((w) => {
                  const active = vizWindow === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setVizWindow(w.id)}
                      aria-pressed={active}
                      title={w.long}
                      data-testid={`intel-window-${w.id}`}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-colors",
                        active
                          ? "border-viz-cyan/45 bg-viz-cyan/12 text-viz-cyan"
                          : "border-white/10 bg-black/30 text-text-secondary hover:border-white/20 hover:text-text-primary"
                      )}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Status strip */}
          <div
            className="flex flex-wrap items-center gap-2"
            data-testid="intel-status-strip"
          >
            <VizPill tone={connectionTone} data-testid="intel-connection">
              {liveErrorCount > 0 ? (
                <WifiOff className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Wifi className="h-3 w-3" aria-hidden="true" />
              )}
              {connectionLabel}
            </VizPill>
            <VizPill tone="neutral" data-testid="intel-source" title={sourceLabel}>
              <Database className="h-3 w-3 text-viz-cyan" aria-hidden="true" />
              {previewMode
                ? "Source: live SQLite + synthetic preview overlays"
                : `Source: ${sourceLabel}`}
            </VizPill>
            <VizPill
              tone={previewMode ? "orange" : "green"}
              data-testid="intel-data-layer"
            >
              {previewMode ? (
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              ) : (
                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
              )}
              {previewMode
                ? "Preview: Topology + Globe synthetic · 3 panels live"
                : "All 5 surfaces live data"}
            </VizPill>
            <VizPill tone="cyan" data-testid="intel-last-updated">
              Updated {formatDateTime(lastUpdated)}
            </VizPill>
            {previewsActiveBadge(webglSupported)}
          </div>

          {/* Preview banner */}
          {previewMode && (
            <div
              role="status"
              data-testid="intel-preview-banner"
              className="flex flex-col gap-2 rounded-xl border border-viz-orange/35 bg-viz-orange/[0.07] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="flex items-start gap-2 text-xs leading-relaxed text-viz-orange">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold">
                    Illustrative Preview is ON.
                  </strong>{" "}
                  Workspace Topology and the Global Threat Globe now display
                  clearly-watermarked synthetic datasets so every interaction can
                  be explored. The AI Neural Matrix, Spectral Analytics Suite and
                  Security Posture panel remain live and untouched. No synthetic
                  event is ever presented as live telemetry.
                </span>
              </p>
              <button
                type="button"
                onClick={() => setMode("live")}
                data-testid="intel-preview-exit"
                className="shrink-0 self-start rounded-md border border-viz-orange/45 bg-black/30 px-3 py-1.5 text-xs font-medium text-viz-orange transition-colors hover:bg-viz-orange/15 sm:self-auto"
              >
                Return to Live
              </button>
            </div>
          )}

          {/* Performance HUD */}
          <div data-testid="intel-perf-hud">
            <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              <Gauge className="h-3.5 w-3.5 text-viz-purple" aria-hidden="true" />
              Render telemetry · tuned for integrated GPUs
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <PerfCell
                label="Frame rate"
                value={perf.fps}
                tone="green"
                testId="intel-fps"
                title="Measured from a lightweight requestAnimationFrame probe while animations are allowed"
              />
              <PerfCell
                label="JS heap"
                value={perf.heap}
                tone="purple"
                testId="intel-heap"
                title="performance.memory (Chromium-based browsers only)"
              />
              <PerfCell
                label="WebGL"
                value={perf.webgl}
                tone={webglSupported === false ? "orange" : "cyan"}
                testId="intel-webgl"
                title="Three.js 3D topology is only offered when WebGL is available; otherwise the 2D canvas fallback is used"
              />
              <PerfCell
                label="Motion"
                value={perf.motion}
                tone={prefersReduced || paused ? "orange" : "green"}
                testId="intel-motion"
                title="prefers-reduced-motion pauses every canvas loop; offscreen panels pause via IntersectionObserver"
              />
              <PerfCell
                label="Renderers"
                value="Canvas 2D · ECharts · Three.js lazy"
                testId="intel-renderers"
                title="Heavy libraries are lazily loaded: ECharts for analytics, Three.js only when 3D topology is opened"
              />
            </div>
          </div>

          {/* Section jump nav */}
          <nav
            aria-label="Intelligence sections"
            className="flex flex-wrap items-center gap-1.5"
          >
            {[
              { href: "#neural-matrix", label: "01 Neural Matrix", icon: BrainCircuit },
              { href: "#topology-explorer", label: "02 Topology", icon: Layers },
              { href: "#threat-globe", label: "03 Threat Globe", icon: Globe2 },
              { href: "#analytics-suite", label: "04 Analytics", icon: Activity },
              { href: "#security-telemetry", label: "05 Security", icon: ShieldCheck },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:border-viz-cyan/35 hover:text-viz-cyan"
              >
                <item.icon className="h-3 w-3" aria-hidden="true" />
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      {/* ================================================================== */}
      {/* 01 — AI Neural Orchestration Matrix (always live)                   */}
      {/* ================================================================== */}
      <NeuralMatrix
        key={neuralKey}
        data={aiGraph}
        loading={aiLoading}
        error={aiError}
        onRetry={retryAll}
        paused={paused}
        reducedMotion={prefersReduced}
      />

      {/* ================================================================== */}
      {/* 02 — Workspace Network Topology                                     */}
      {/* ================================================================== */}
      <TopologyExplorer
        key={topologyKey}
        liveData={topology}
        loading={topologyLoading}
        error={topologyError}
        onRetry={retryAll}
        window={vizWindow}
        previewMode={previewMode}
        demoNowMs={demoNowMs}
        paused={paused}
        reducedMotion={prefersReduced}
        webglSupported={webglSupported}
      />

      {/* ================================================================== */}
      {/* 03 — Global Threat Globe                                            */}
      {/* ================================================================== */}
      <ThreatGlobe
        key={threatKey}
        liveData={threats}
        loading={threatsLoading}
        error={threatsError}
        onRetry={retryAll}
        window={vizWindow}
        previewMode={previewMode}
        nowMs={demoNowMs}
        paused={paused}
        reducedMotion={prefersReduced}
        onEnablePreview={() => setMode("preview")}
      />

      {/* ================================================================== */}
      {/* 04 — Spectral Analytics Suite (lazy ECharts, always live)           */}
      {/* ================================================================== */}
      <AnalyticsPanel
        overview={overview}
        loading={overviewLoading}
        error={overviewError}
        onRetry={retryAll}
        window={vizWindow}
        paused={paused}
        reducedMotion={prefersReduced}
      />

      {/* ================================================================== */}
      {/* 05 — Security Posture & Telemetry Integrity (always live)           */}
      {/* ================================================================== */}
      <SecurityTelemetry
        overview={overview}
        loading={overviewLoading}
        error={overviewError}
        onRetry={retryAll}
        window={vizWindow}
        previewMode={previewMode}
      />

      <footer className="flex flex-col items-start justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-3 text-[11px] text-text-muted sm:flex-row sm:items-center">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-neon-green" aria-hidden="true" />
          Local-first · 127.0.0.1 only · no CDN, telemetry or fabricated events
        </span>
        <span className="tabular-nums">
          elevyn.log Intelligence Center · window {vizWindow} ·{" "}
          {previewMode ? "preview overlays active" : "live mode"}
        </span>
      </footer>
    </div>
  );
}

function previewsActiveBadge(webglSupported: boolean | null) {
  return (
    <VizPill
      tone={webglSupported === false ? "orange" : "neutral"}
      data-testid="intel-webgl-pill"
    >
      <Layers className="h-3 w-3" aria-hidden="true" />
      {webglSupported === false
        ? "WebGL unavailable · 2D fallback"
        : "2D + 3D + ECharts"}
    </VizPill>
  );
}

export default IntelligenceCenter;
