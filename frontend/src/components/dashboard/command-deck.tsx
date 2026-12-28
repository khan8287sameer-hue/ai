"use client";

/**
 * Dashboard Command Deck hero.
 *
 * Lightweight Canvas 2D + SVG — intentionally no ECharts or Three.js on the
 * home route. Fetches /api/visualizations/overview + /ai-graph (7d window)
 * and renders only real local data:
 *   - Canvas: the real AI neural graph; particles replay recorded events only.
 *   - SVG: three live status rings (tool completion, enabled agents/skills).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BrainCircuit,
  Database,
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { VizAiGraph, VizOverview } from "@/lib/visualizations";
import { getVizAiGraph, getVizOverview } from "@/lib/visualizations";
import {
  ACTIVITY_TYPE_COLORS,
  categoryColor,
  colorWithAlpha,
  formatCompactNumber,
} from "@/lib/viz-theme";
import {
  configureCanvas,
  useElementSize,
  useInView,
  usePrefersReducedMotion,
} from "@/components/visualizations/hooks";
import {
  clamp,
  drawGlowNode,
  drawGraphEdge,
  getGlowSprite,
  layoutNeural,
  routePoint,
} from "@/components/visualizations/graph-utils";

const MAX_PULSES = 6;

interface Pulse {
  edges: string[];
  color: string;
  startedAt: number;
  duration: number;
}

interface CommandDeckData {
  overview: VizOverview;
  aiGraph: VizAiGraph;
}

function toErrorMessage(reason: unknown): string {
  return reason instanceof Error && reason.message
    ? reason.message
    : "Visualization endpoints did not respond";
}

// ---------------------------------------------------------------------------
// SVG status ring
// ---------------------------------------------------------------------------

function StatusRing({
  label,
  value,
  fraction,
  color,
  testId,
  animate,
}: {
  label: string;
  value: number;
  fraction: string;
  color: string;
  testId: string;
  animate: boolean;
}) {
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const pct = clamp(value, 0, 100);
  const dash = (pct / 100) * circumference;
  return (
    <div
      className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg border border-white/[0.06] bg-black/25 px-2 py-2.5"
      data-testid={testId}
    >
      <div className="relative h-[64px] w-[64px]">
        <svg
          viewBox="0 0 64 64"
          className="h-full w-full"
          role="img"
          aria-label={`${label}: ${pct.toFixed(0)} percent (${fraction})`}
        >
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="5"
          />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference - dash}`}
            transform="rotate(-90 32 32)"
            style={{
              filter: `drop-shadow(0 0 4px ${colorWithAlpha(color, 0.45)})`,
              transition: animate ? "stroke-dasharray 700ms cubic-bezier(0.22,1,0.36,1)" : "none",
            }}
          />
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums"
          style={{ color }}
        >
          {pct.toFixed(0)}%
        </span>
      </div>
      <div className="min-w-0 text-center">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
          {label}
        </p>
        <p className="mt-0.5 truncate text-[10px] tabular-nums text-text-muted">
          {fraction}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Command Deck
// ---------------------------------------------------------------------------

export function CommandDeck() {
  const [data, setData] = useState<CommandDeckData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [paused, setPaused] = useState(false);

  const prefersReduced = usePrefersReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const inView = useInView(wrapRef);

  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      setLoading(true);
      setError(null);
      const [ov, ai] = await Promise.allSettled([
        getVizOverview("7d", ctrl.signal),
        getVizAiGraph("7d", ctrl.signal),
      ]);
      if (ctrl.signal.aborted) return;
      if (ov.status === "fulfilled" && ai.status === "fulfilled") {
        setData({ overview: ov.value, aiGraph: ai.value });
      } else {
        const reason =
          ov.status === "rejected"
            ? ov.reason
            : ai.status === "rejected"
              ? ai.reason
              : null;
        setError(toErrorMessage(reason));
      }
      setLoading(false);
    })();
    return () => ctrl.abort();
  }, [nonce]);

  const aiGraph = data?.aiGraph ?? null;
  const overview = data?.overview ?? null;

  const nodes = useMemo(() => aiGraph?.nodes ?? [], [aiGraph]);
  const edges = useMemo(() => aiGraph?.edges ?? [], [aiGraph]);
  const edgeById = useMemo(
    () => new Map(edges.map((e) => [e.id, e] as const)),
    [edges]
  );
  const nodeById = useMemo(
    () => new Map(nodes.map((n) => [n.id, n] as const)),
    [nodes]
  );
  const categoryIndex = useMemo(() => {
    const map = new Map<string, number>();
    let i = 0;
    for (const n of nodes) if (!map.has(n.category)) map.set(n.category, i++);
    return map;
  }, [nodes]);

  const eventsWithRoute = useMemo(() => {
    if (!aiGraph) return [];
    return aiGraph.events
      .filter((e) => Array.isArray(e.route) && e.route.length > 0)
      .sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
  }, [aiGraph]);

  const layout = useMemo(() => {
    if (nodes.length === 0 || size.width < 40 || size.height < 40) return null;
    return layoutNeural(nodes, size.width, size.height);
  }, [nodes, size.width, size.height]);

  const hasPulses = eventsWithRoute.length > 0 && edges.length > 0;
  const animateAllowed = inView && !paused && !prefersReduced;
  const animating = animateAllowed && hasPulses && Boolean(layout);

  const drawRef = useRef<(now: number, animate: boolean) => void>(() => {});
  const animatingRef = useRef(false);
  const pulsesRef = useRef<Pulse[]>([]);
  const flashesRef = useRef<Map<string, number>>(new Map());
  const replayRef = useRef({ startedAt: 0, nextIndex: 0 });

  // Reset replay when data/layout changes and when the loop stops.
  useEffect(() => {
    replayRef.current = { startedAt: 0, nextIndex: 0 };
    pulsesRef.current = [];
    flashesRef.current.clear();
  }, [aiGraph, size.width, size.height, animating]);

  // -------------------------------------------------------------------------
  // Draw frame (only called from effects / rAF / handlers, never in render)
  // -------------------------------------------------------------------------
  const drawFrame = (now: number, animate: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || !layout || size.width < 2 || size.height < 2) return;
    const ctx = configureCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    const { center, positions } = layout;
    const W = size.width;
    const H = size.height;

    // Backdrop.
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(
      center.x,
      center.y,
      8,
      center.x,
      center.y,
      Math.max(W, H) * 0.68
    );
    bg.addColorStop(0, "#0b1826");
    bg.addColorStop(0.55, "#060c14");
    bg.addColorStop(1, "#03060a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Deterministic starfield specks.
    ctx.fillStyle = "rgba(148, 197, 255, 0.16)";
    for (let i = 0; i < 34; i++) {
      const sx = ((i * 97 + 13) % 100) / 100;
      const sy = ((i * 53 + 29) % 100) / 100;
      const drift = animate ? Math.sin(now * 0.0004 + i) * 1.2 : 0;
      ctx.fillRect(sx * W + drift, sy * H, 1.2, 1.2);
    }

    // Orbit guides.
    const baseR = Math.max(54, Math.min(W, H) / 2 - 42);
    [0.46, 0.75, 0.88].forEach((frac) => {
      ctx.beginPath();
      ctx.arc(center.x, center.y, baseR * frac, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(148,163,184,0.075)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Real-event pulse playback along recorded routes.
    const pulses = pulsesRef.current;
    for (let i = pulses.length - 1; i >= 0; i--) {
      if (now - pulses[i].startedAt > pulses[i].duration) pulses.splice(i, 1);
    }
    for (const [id, at] of flashesRef.current) {
      if (now - at > 900) flashesRef.current.delete(id);
    }
    if (animate && eventsWithRoute.length > 0) {
      const replay = replayRef.current;
      if (replay.startedAt === 0) replay.startedAt = now;
      const total = eventsWithRoute.length;
      const interval = total <= 8 ? 1100 : Math.max(420, Math.round(9000 / total));
      const cycle = total * interval + 2200;
      const elapsed = Math.max(0, now - replay.startedAt) % cycle;
      const idx = Math.floor(elapsed / interval);
      if (idx >= total) {
        replay.nextIndex = 0;
      } else {
        if (idx < replay.nextIndex) replay.nextIndex = idx;
        while (replay.nextIndex <= idx && replay.nextIndex < total) {
          const ev = eventsWithRoute[replay.nextIndex];
          const route = (ev.route ?? []).filter((id) => {
            const edge = edgeById.get(id);
            return (
              edge && positions.has(edge.source) && positions.has(edge.target)
            );
          });
          if (route.length > 0) {
            pulses.push({
              edges: route,
              color: ACTIVITY_TYPE_COLORS[ev.type] ?? "#22e4ff",
              startedAt: now,
              duration: 900 + route.length * 520,
            });
            if (pulses.length > MAX_PULSES) {
              pulses.splice(0, pulses.length - MAX_PULSES);
            }
            if (ev.node_id) flashesRef.current.set(ev.node_id, now);
          }
          replay.nextIndex += 1;
        }
      }
    }

    // Edges.
    for (const edge of edges) {
      if (!positions.has(edge.source) || !positions.has(edge.target)) continue;
      const sNode = nodeById.get(edge.source);
      const tNode = nodeById.get(edge.target);
      const sColor = categoryColor(
        sNode?.category ?? "",
        categoryIndex.get(sNode?.category ?? "") ?? 0
      );
      const tColor = categoryColor(tNode?.category ?? "", 0);
      drawGraphEdge(ctx, edge, positions, center, sColor, {
        active: edge.active,
        colorTarget: tColor,
        lineWidth: edge.active ? 1.3 : 0.9,
      });
    }

    // Pulses (real recorded events only).
    if (animate) {
      ctx.save();
      for (const pulse of pulses) {
        const rawT = (now - pulse.startedAt) / pulse.duration;
        if (rawT < 0 || rawT > 1) continue;
        const t = 1 - Math.pow(1 - rawT, 1.35);
        const routeEdges = pulse.edges
          .map((id) => edgeById.get(id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e));
        const head = routePoint(routeEdges, positions, center, t, edgeById);
        if (!head) continue;
        const sprite = getGlowSprite(pulse.color);
        ctx.globalCompositeOperation = "lighter";
        for (let k = 0; k < 3; k++) {
          const trailT = t - k * 0.05;
          if (trailT < 0) break;
          const pt =
            k === 0
              ? head
              : routePoint(routeEdges, positions, center, trailT, edgeById);
          if (!pt) break;
          const radius = k === 0 ? 13 : 10 - k * 2;
          ctx.globalAlpha = k === 0 ? 0.95 : 0.35 / (k + 0.7);
          if (sprite) {
            ctx.drawImage(sprite, pt.x - radius, pt.y - radius, radius * 2, radius * 2);
          }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
      ctx.restore();
    }

    // Nodes.
    const showLabels = nodes.length <= 16;
    for (const n of nodes) {
      const pos = positions.get(n.id);
      if (!pos) continue;
      const color = categoryColor(n.category, categoryIndex.get(n.category) ?? 0);
      const flashAt = flashesRef.current.get(n.id);
      const flash = flashAt ? 1 - clamp((now - flashAt) / 900, 0, 1) : 0;
      const isCore = n.id === "core" || n.category === "core";
      drawGlowNode(ctx, pos.x, pos.y, pos.r * 0.9, color, {
        flash,
        time: now,
        emphasis: isCore ? 0.9 : 0.62,
        showLabel: showLabels && (isCore || n.category !== "core"),
        label: isCore ? "core" : n.label,
      });
    }
  };

  // Publish latest draw closure + animation flag; static redraw when idle.
  useEffect(() => {
    animatingRef.current = animating;
    drawRef.current = drawFrame;
    if (!animating) drawFrame(performance.now(), false);
  });

  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    const loop = (now: number) => {
      if (!animatingRef.current) return;
      drawRef.current(now, true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  // ---- Derived KPI values ------------------------------------------------
  const kpis = useMemo(() => {
    if (!overview) return [];
    const c = overview.counts;
    const activeModels = overview.runtime.active_models.length;
    return [
      {
        id: "events",
        label: "Recorded events · 7d",
        value: formatCompactNumber(overview.activity.total),
        hint: `${overview.activity.meta.window_total} in window · local feed`,
        color: "#22e4ff",
      },
      {
        id: "conversations",
        label: "Conversations",
        value: formatCompactNumber(c.conversations),
        hint: `${formatCompactNumber(c.messages)} messages stored`,
        color: "#4f8cff",
      },
      {
        id: "knowledge",
        label: "Knowledge docs",
        value: formatCompactNumber(c.knowledge_documents),
        hint: `${formatCompactNumber(overview.knowledge.total_characters)} characters indexed`,
        color: "#e879f9",
      },
      {
        id: "models",
        label: "Runtime models",
        value: formatCompactNumber(overview.runtime.models.length),
        hint: overview.runtime.ollama_connected
          ? `${activeModels} running · Ollama connected`
          : "Ollama disconnected",
        color: "#00ff88",
      },
      {
        id: "api",
        label: "API operations",
        value: formatCompactNumber(overview.security.surface.total_routes),
        hint: `${overview.security.surface.mutating_routes} mutating · ${overview.security.surface.areas.length} areas`,
        color: "#ffb020",
      },
      {
        id: "repos",
        label: "Git repositories",
        value: formatCompactNumber(overview.git.total),
        hint:
          overview.git.total === 0
            ? "none registered yet"
            : `${overview.git.dirty} dirty · ${overview.git.clean} clean`,
        color: "#a78bfa",
      },
    ];
  }, [overview]);

  const rings = useMemo(() => {
    if (!overview) return null;
    const t = overview.tools;
    const a = overview.agents;
    const s = overview.skills;
    const denom = Math.max(t.executions, t.completed + t.failed + t.pending);
    return [
      {
        id: "tools",
        label: "Tools done",
        value: denom > 0 ? (t.completed / denom) * 100 : 0,
        fraction: `${t.completed}/${denom} runs`,
        color: "#ffb020",
      },
      {
        id: "agents",
        label: "Agents on",
        value: a.total > 0 ? (a.enabled / a.total) * 100 : 0,
        fraction: `${a.enabled}/${a.total} configs`,
        color: "#a78bfa",
      },
      {
        id: "skills",
        label: "Skills on",
        value: s.total > 0 ? (s.enabled / s.total) * 100 : 0,
        fraction: `${s.enabled}/${s.total} configs`,
        color: "#2dd4bf",
      },
    ];
  }, [overview]);

  const snapshotSource = overview ? overview.data_source : "connecting";

  return (
    <section
      className="viz-hero viz-scanlines relative overflow-hidden rounded-2xl border border-white/[0.08] p-4 sm:p-6"
      data-testid="command-deck"
      aria-labelledby="command-deck-title"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 -top-28 h-64 w-64 rounded-full bg-viz-cyan/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 top-10 h-64 w-64 rounded-full bg-viz-purple/10 blur-3xl"
      />

      <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)] lg:items-stretch">
        {/* Left: narrative + KPIs + CTA */}
        <div className="flex min-w-0 flex-col">
          <p className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-viz-cyan">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-viz-cyan/35 bg-viz-cyan/10">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
            </span>
            Command Deck · Live Workspace Intelligence
          </p>
          <h2
            id="command-deck-title"
            className="mt-2 text-xl font-bold tracking-tight text-text-primary sm:text-2xl"
          >
            See your local AI workspace{" "}
            <span className="bg-gradient-to-r from-neon-green via-viz-cyan to-viz-purple bg-clip-text text-transparent">
              in motion.
            </span>
          </h2>
          <p className="mt-2 max-w-xl text-xs leading-relaxed text-text-secondary sm:text-[13px]">
            Real records, real relationships. The neural graph replays recorded
            activity across models, memory, knowledge, agents and simulated
            tools, while live SVG rings summarise completion and configuration
            ratios from the same local database.
          </p>

          {/* KPI chips */}
          <div
            className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3"
            data-testid="command-deck-kpis"
          >
            {loading && !overview
              ? Array.from({ length: 6 }, (_, i) => (
                  <div
                    key={i}
                    className="min-w-0 rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2.5"
                    aria-hidden="true"
                  >
                    <div className="h-2.5 w-20 animate-pulse rounded bg-white/10 motion-reduce:animate-none" />
                    <div className="mt-2 h-5 w-12 animate-pulse rounded bg-white/10 motion-reduce:animate-none" />
                    <div className="mt-1.5 h-2 w-24 animate-pulse rounded bg-white/[0.07] motion-reduce:animate-none" />
                  </div>
                ))
              : kpis.map((kpi) => (
                  <div
                    key={kpi.id}
                    data-testid={`command-kpi-${kpi.id}`}
                    className="min-w-0 rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2.5 transition-colors hover:border-white/15"
                  >
                    <p className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                      {kpi.label}
                    </p>
                    <p
                      className="mt-0.5 truncate text-xl font-semibold tabular-nums"
                      style={{ color: kpi.color }}
                    >
                      {kpi.value}
                    </p>
                    <p
                      className="mt-0.5 truncate text-[10px] text-text-muted"
                      title={kpi.hint}
                    >
                      {kpi.hint}
                    </p>
                  </div>
                ))}
            {error && !overview && (
              <div
                className="col-span-full flex flex-wrap items-center justify-between gap-2 rounded-lg border border-viz-orange/30 bg-viz-orange/[0.06] px-3 py-2 text-[11px] text-viz-orange"
                role="status"
                data-testid="command-deck-error"
              >
                <span>
                  Command Deck telemetry unavailable: {error}. Existing
                  dashboard panels below are unaffected.
                </span>
                <button
                  type="button"
                  onClick={() => setNonce((n) => n + 1)}
                  data-testid="command-deck-retry"
                  className="inline-flex items-center gap-1 rounded border border-viz-orange/40 px-2 py-1 font-medium transition-colors hover:bg-viz-orange/10"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* CTA */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Link
              href="/intelligence"
              data-testid="command-deck-cta"
              className="group inline-flex items-center gap-2 rounded-lg border border-viz-cyan/45 bg-gradient-to-r from-viz-cyan/20 via-viz-blue/15 to-viz-purple/20 px-4 py-2.5 text-xs font-semibold text-text-primary transition-all hover:border-viz-cyan/70 hover:from-viz-cyan/25 hover:to-viz-purple/25 sm:text-sm"
            >
              <BrainCircuit
                className="h-4 w-4 text-viz-cyan"
                aria-hidden="true"
              />
              Open Intelligence Center
              <ArrowRight
                className="h-4 w-4 text-viz-cyan transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-text-muted">
              <ShieldCheck
                className="h-3.5 w-3.5 text-neon-green"
                aria-hidden="true"
              />
              Live local data · 127.0.0.1 only · no synthetic live events
            </span>
          </div>

          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-3 w-3 text-viz-cyan" aria-hidden="true" />
              Source: <span className="font-mono">{snapshotSource}</span>
            </span>
            <span>
              ECharts + Three.js stay off this route — loaded only inside the
              Intelligence Center.
            </span>
          </p>
        </div>

        {/* Right: neural canvas + SVG status rings */}
        <div className="flex min-w-0 flex-col gap-2.5">
          <div
            ref={wrapRef}
            className="relative h-[300px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#03060a] sm:h-[360px]"
            data-testid="command-deck-stage"
          >
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={
                aiGraph
                  ? `Live neural pulse canvas showing ${nodes.length} real nodes and ${edges.length} relationships with ${eventsWithRoute.length} replayable recorded event${eventsWithRoute.length === 1 ? "" : "s"}.`
                  : "Neural pulse canvas loading live workspace data."
              }
              data-testid="command-deck-canvas"
              className="block h-full w-full"
            />

            {/* Top-left live chip */}
            <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-neon-green/25 bg-black/70 px-2 py-1 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-neon-green backdrop-blur-sm">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-neon-green opacity-60 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-neon-green" />
                </span>
                Live neural pulse
              </span>
              {aiGraph && (
                <span className="rounded-md border border-white/10 bg-black/65 px-2 py-1 text-[9.5px] font-medium tabular-nums text-text-secondary backdrop-blur-sm">
                  {nodes.length} nodes · {edges.length} edges ·{" "}
                  {eventsWithRoute.length} replay event
                  {eventsWithRoute.length === 1 ? "" : "s"}
                </span>
              )}
            </div>

            {/* Pause / play */}
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              data-testid="command-deck-pause"
              aria-pressed={paused}
              aria-label={paused ? "Resume neural pulse animation" : "Pause neural pulse animation"}
              title={
                prefersReduced
                  ? "prefers-reduced-motion is active — animations are already static"
                  : paused
                    ? "Resume neural pulse animation"
                    : "Pause neural pulse animation"
              }
              className="absolute right-2.5 top-2.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-black/65 text-text-secondary backdrop-blur-sm transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan"
            >
              {paused ? (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {loading && !aiGraph && (
              <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-[#03060a]/70 text-[11px] text-text-secondary backdrop-blur-[1px]">
                <LoaderCircle
                  className="h-4 w-4 animate-spin text-viz-cyan"
                  aria-hidden="true"
                />
                Mapping real neural relationships…
              </div>
            )}

            {data && aiGraph && eventsWithRoute.length === 0 && (
              <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 rounded-md border border-white/10 bg-black/65 px-2.5 py-1.5 text-center text-[10px] leading-relaxed text-text-secondary backdrop-blur-sm">
                No recorded AI activity events in the last 7 days — the pulse
                stays idle instead of simulating one.
              </div>
            )}

            {data && aiGraph && eventsWithRoute.length > 0 && (
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 hidden items-center gap-1.5 rounded-md border border-white/[0.07] bg-black/65 px-2 py-1 text-[9.5px] text-text-secondary backdrop-blur-sm sm:flex">
                <span className="h-1.5 w-5 rounded-full bg-gradient-to-r from-transparent via-viz-cyan to-white" />
                Particle = recorded event on its real route
              </div>
            )}
          </div>

          {/* SVG status rings */}
          <div
            className="grid grid-cols-3 gap-2"
            data-testid="command-deck-rings"
          >
            {(rings ?? []).map((ring) => (
              <StatusRing
                key={ring.id}
                label={ring.label}
                value={ring.value}
                fraction={ring.fraction}
                color={ring.color}
                testId={`command-ring-${ring.id}`}
                animate={!prefersReduced}
              />
            ))}
            {!rings &&
              ["tools", "agents", "skills"].map((id) => (
                <div
                  key={id}
                  className="flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-lg border border-white/[0.06] bg-black/25 px-2 py-2.5"
                  aria-hidden="true"
                >
                  <div className="h-[64px] w-[64px] animate-pulse rounded-full bg-white/[0.05] motion-reduce:animate-none" />
                  <div className="h-2 w-14 animate-pulse rounded bg-white/10 motion-reduce:animate-none" />
                </div>
              ))}
          </div>
          {overview && (
            <p className="text-[10px] leading-relaxed text-text-muted">
              Rings reflect real configuration/execution ratios from{" "}
              <code className="font-mono text-text-secondary">/api/visualizations/overview</code>{" "}
              (7-day window · generated {new Date(overview.generated_at).toLocaleTimeString("en-GB")}). Zero denominators render as 0%.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default CommandDeck;
