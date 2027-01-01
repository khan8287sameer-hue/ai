"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BrainCircuit,
  Crosshair,
  Info,
  Play,
  Radio,
  ShieldAlert,
  Workflow,
} from "lucide-react";
import type { VizAiGraph, VizGraphEvent, VizNode } from "@/lib/visualizations";
import {
  ACTIVITY_TYPE_COLORS,
  CATEGORY_COLORS,
  STATUS_COLORS,
  categoryColor,
  colorWithAlpha,
  relativeTimeFromNow,
  truncate,
} from "@/lib/viz-theme";
import {
  type Viewport,
  clamp,
  drawCanvasTooltip,
  drawGlowNode,
  drawGraphEdge,
  findNodeAt,
  fitViewport,
  getGlowSprite,
  layoutNeural,
  NEURAL_RING_META,
  routePoint,
  screenToWorld,
} from "./graph-utils";
import {
  configureCanvas,
  useElementSize,
  useInView,
  usePrefersReducedMotion,
} from "./hooks";
import {
  CanvasZoomControls,
  DetailRow,
  EmptyState,
  ErrorState,
  IntegrityNote,
  LiveDot,
  LoadingState,
  VizPanel,
  VizPill,
} from "./viz-ui";
import { cn } from "@/lib/utils";

interface NeuralMatrixProps {
  data: VizAiGraph | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  paused: boolean;
  reducedMotion?: boolean;
}

interface Pulse {
  edges: string[];
  color: string;
  startedAt: number;
  duration: number;
}

interface ReplayState {
  startedAt: number; // 0 = not started yet
  nextIndex: number;
  lastIndex: number;
}

interface ViewState extends Viewport {
  key: string;
}

const DEFAULT_VP: Viewport = { tx: 0, ty: 0, scale: 1 };
const MAX_PULSES = 18;
const ALWAYS_LABEL = new Set([
  "core",
  "model",
  "agent",
  "knowledge",
  "memory",
  "skill",
  "task",
  "conversation",
]);

function formatMetaValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  if (typeof value === "number")
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function metaLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * AI Neural Orchestration Matrix — always live.
 *
 * Nodes/edges come from real persisted records and runtime state. Animated
 * particles replay only recorded activity events (via backend-provided edge
 * routes). Without recorded events the replay stays idle; no synthetic agent
 * activity, delegation or agent-to-agent traffic is ever drawn.
 *
 * The parent remounts this component (via `key`) whenever the time window or
 * data snapshot changes, so viewport/selection start fresh per snapshot.
 */
export function NeuralMatrix({
  data,
  loading,
  error,
  onRetry,
  paused,
  reducedMotion: reducedMotionProp,
}: NeuralMatrixProps) {
  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? prefersReduced;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const inView = useInView(wrapRef);

  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });
  const [viewState, setViewState] = useState<ViewState | null>(null);
  const [replayPos, setReplayPos] = useState({ index: 0, total: 0, title: "" });

  // Mutable animation state — only read/written inside effects and handlers.
  const drawRef = useRef<(now: number, animate: boolean) => void>(() => {});
  const animatingRef = useRef(false);
  const zoomAtRef = useRef<(factor: number, sx?: number, sy?: number) => void>(
    () => {}
  );
  const pulsesRef = useRef<Pulse[]>([]);
  const flashesRef = useRef<Map<string, number>>(new Map());
  const replayRef = useRef<ReplayState>({ startedAt: 0, nextIndex: 0, lastIndex: -1 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    tx: number;
    ty: number;
    scale: number;
    viewKey: string;
    moved: boolean;
    pointerId: number;
  } | null>(null);

  const nodes = useMemo<VizNode[]>(() => data?.nodes ?? [], [data]);
  const edges = useMemo(() => data?.edges ?? [], [data]);
  const events = useMemo<VizGraphEvent[]>(() => data?.events ?? [], [data]);

  const nodeById = useMemo(() => {
    const map = new Map<string, VizNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const edgeById = useMemo(() => {
    const map = new Map(edges.map((e) => [e.id, e] as const));
    return map;
  }, [edges]);

  const categoryIndex = useMemo(() => {
    const map = new Map<string, number>();
    let i = 0;
    for (const n of nodes) {
      if (!map.has(n.category)) map.set(n.category, i++);
    }
    return map;
  }, [nodes]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of nodes) counts.set(n.category, (counts.get(n.category) ?? 0) + 1);
    return [...counts.entries()]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  }, [nodes]);

  const hiddenSet = useMemo(
    () => new Set(Object.keys(hidden).filter((k) => hidden[k])),
    [hidden]
  );

  const visibleSet = useMemo(() => {
    const set = new Set<string>();
    for (const n of nodes) if (!hiddenSet.has(n.category)) set.add(n.id);
    return set;
  }, [nodes, hiddenSet]);

  const eventsWithRoute = useMemo(
    () =>
      events
        .filter((e) => Array.isArray(e.route) && e.route.length > 0)
        .sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        ),
    [events]
  );

  const layout = useMemo(() => {
    if (!data || size.width < 40 || size.height < 40) return null;
    return layoutNeural(nodes, size.width, size.height);
  }, [data, nodes, size.width, size.height]);

  const baseViewport = useMemo(
    () =>
      layout
        ? fitViewport(size.width, size.height, layout)
        : DEFAULT_VP,
    [layout, size.width, size.height]
  );
  const viewKey = `${size.width}x${size.height}|${data?.generated_at ?? "none"}`;
  const vp: Viewport =
    viewState && viewState.key === viewKey ? viewState : baseViewport;

  const hasReplay = eventsWithRoute.length > 0 && edges.length > 0;
  const animating = inView && !paused && !reducedMotion && hasReplay;

  // Clear replay trails whenever the loop stops (pause / reduced motion / idle).
  useEffect(() => {
    replayRef.current = { startedAt: 0, nextIndex: 0, lastIndex: -1 };
    pulsesRef.current = [];
    if (!animating) flashesRef.current.clear();
  }, [animating]);

  useEffect(() => {
    animatingRef.current = animating;
  }, [animating]);

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;

  const zoomAt = (factor: number, sx?: number, sy?: number) => {
    const cx = sx ?? size.width / 2;
    const cy = sy ?? size.height / 2;
    const nextScale = clamp(vp.scale * factor, 0.45, 3.6);
    const wx = (cx - vp.tx) / vp.scale;
    const wy = (cy - vp.ty) / vp.scale;
    setViewState({
      scale: nextScale,
      tx: cx - wx * nextScale,
      ty: cy - wy * nextScale,
      key: viewKey,
    });
  };

  const resetView = () => {
    setViewState(null);
  };

  // Keep the latest zoom closure available to the native wheel listener.
  useEffect(() => {
    zoomAtRef.current = zoomAt;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAtRef.current(
        e.deltaY < 0 ? 1.12 : 1 / 1.12,
        e.clientX - rect.left,
        e.clientY - rect.top
      );
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  // -------------------------------------------------------------------------
  // Draw frame — executed only from effects / rAF / handlers, never in render.
  // -------------------------------------------------------------------------
  const drawFrame = (now: number, animate: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || !layout || size.width < 2 || size.height < 2) return;
    const ctx = configureCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    const { center, positions } = layout;

    // Background: deep space gradient + subtle vignette.
    ctx.clearRect(0, 0, size.width, size.height);
    const bg = ctx.createRadialGradient(
      size.width / 2,
      size.height / 2,
      Math.min(size.width, size.height) * 0.05,
      size.width / 2,
      size.height / 2,
      Math.max(size.width, size.height) * 0.72
    );
    bg.addColorStop(0, "#0b1622");
    bg.addColorStop(0.55, "#070d15");
    bg.addColorStop(1, "#04070b");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.save();
    ctx.translate(vp.tx, vp.ty);
    ctx.scale(vp.scale, vp.scale);

    // Concentric orbit guides for the rings that currently show nodes.
    const baseR = Math.max(54, Math.min(layout.width, layout.height) / 2 - 42);
    NEURAL_RING_META.forEach((ring, i) => {
      const hasVisible = nodes.some(
        (n) =>
          visibleSet.has(n.id) &&
          (ring.categories.includes(n.category) ||
            (i === NEURAL_RING_META.length - 1 &&
              !NEURAL_RING_META.some((r) => r.categories.includes(n.category))))
      );
      if (!hasVisible) return;
      ctx.beginPath();
      ctx.arc(center.x, center.y, baseR * ring.radius, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.09)";
      ctx.lineWidth = 1 / Math.max(0.75, vp.scale);
      ctx.setLineDash([3, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // ---- Real-event replay engine ----------------------------------------
    const pulses = pulsesRef.current;
    const flashes = flashesRef.current;
    for (let i = pulses.length - 1; i >= 0; i--) {
      if (now - pulses[i].startedAt > pulses[i].duration) pulses.splice(i, 1);
    }
    for (const [nodeId, at] of flashes) {
      if (now - at > 950) flashes.delete(nodeId);
    }

    if (animate && eventsWithRoute.length > 0) {
      const replay = replayRef.current;
      if (replay.startedAt === 0) replay.startedAt = now;
      const total = eventsWithRoute.length;
      const interval = total <= 12 ? 950 : Math.max(320, Math.round(11000 / total));
      const cycle = total * interval + 2400;
      const elapsed = Math.max(0, now - replay.startedAt) % cycle;
      const idx = Math.floor(elapsed / interval);
      if (idx >= total) {
        replay.nextIndex = 0;
      } else {
        if (idx < replay.nextIndex) replay.nextIndex = idx;
        while (replay.nextIndex <= idx && replay.nextIndex < total) {
          const ev = eventsWithRoute[replay.nextIndex];
          const route = (ev.route ?? []).filter((edgeId) => {
            const edge = edgeById.get(edgeId);
            return (
              edge && visibleSet.has(edge.source) && visibleSet.has(edge.target)
            );
          });
          if (route.length > 0) {
            pulses.push({
              edges: route,
              color: ACTIVITY_TYPE_COLORS[ev.type] ?? "#22e4ff",
              startedAt: now,
              duration: 850 + route.length * 430,
            });
            if (pulses.length > MAX_PULSES) {
              pulses.splice(0, pulses.length - MAX_PULSES);
            }
            if (ev.node_id) flashes.set(ev.node_id, now);
          }
          replay.nextIndex += 1;
        }
        if (replay.lastIndex !== idx) {
          replay.lastIndex = idx;
          setReplayPos({
            index: Math.min(replay.nextIndex, total),
            total,
            title: eventsWithRoute[Math.min(idx, total - 1)]?.title ?? "",
          });
        }
      }
    }

    // ---- Edges ------------------------------------------------------------
    const neighborIds = selectedId
      ? new Set<string>([
          selectedId,
          ...edges
            .filter((e) => e.source === selectedId || e.target === selectedId)
            .flatMap((e) => [e.source, e.target]),
        ])
      : null;

    for (const edge of edges) {
      if (!visibleSet.has(edge.source) || !visibleSet.has(edge.target)) continue;
      const sNode = nodeById.get(edge.source);
      const tNode = nodeById.get(edge.target);
      const sColor = categoryColor(
        sNode?.category ?? "",
        categoryIndex.get(sNode?.category ?? "") ?? 0
      );
      const tColor = categoryColor(tNode?.category ?? "", 0);
      const touchesSelected =
        selectedId !== null &&
        (edge.source === selectedId || edge.target === selectedId);
      const dimmed = selectedId !== null && !touchesSelected;
      drawGraphEdge(ctx, edge, positions, center, sColor, {
        active: edge.active && !dimmed,
        selected: touchesSelected,
        dimmed,
        colorTarget: tColor,
        lineWidth: edge.kind === "memory_context" ? 1.7 : 1.1,
      });
    }

    // ---- Real-event particles along recorded routes -----------------------
    if (animate) {
      ctx.save();
      for (const pulse of pulses) {
        const rawT = (now - pulse.startedAt) / pulse.duration;
        if (rawT < 0 || rawT > 1) continue;
        const t = 1 - Math.pow(1 - rawT, 1.35);
        const routeEdges = pulse.edges
          .map((id) => edgeById.get(id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e));
        if (routeEdges.length === 0) continue;
        const head = routePoint(routeEdges, positions, center, t, edgeById);
        if (!head) continue;
        const sprite = getGlowSprite(pulse.color);
        ctx.globalCompositeOperation = "lighter";
        for (let k = 0; k < 4; k++) {
          const trailT = t - k * 0.045;
          if (trailT < 0) break;
          const pt =
            k === 0
              ? head
              : routePoint(routeEdges, positions, center, trailT, edgeById);
          if (!pt) break;
          const radius = k === 0 ? 15 : 13 - k * 2.4;
          ctx.globalAlpha = k === 0 ? 0.95 : 0.4 / (k + 0.6);
          if (sprite) {
            ctx.drawImage(
              sprite,
              pt.x - radius,
              pt.y - radius,
              radius * 2,
              radius * 2
            );
          } else {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius * 0.25, 0, Math.PI * 2);
            ctx.fillStyle = pulse.color;
            ctx.fill();
          }
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
      ctx.restore();
    }

    // ---- Nodes ------------------------------------------------------------
    const visibleCount = visibleSet.size;
    const visibleTools = nodes.filter(
      (n) => n.category === "tool" && visibleSet.has(n.id)
    ).length;

    const orderedNodes = [...nodes]
      .filter((n) => visibleSet.has(n.id) && positions.has(n.id))
      .map((n) => {
        const selected = selectedId === n.id;
        const hovered = hoverId === n.id;
        const dimmed = neighborIds !== null && !neighborIds.has(n.id);
        return { n, selected, hovered, dimmed };
      })
      .sort((a, b) => {
        const score = (x: typeof a) =>
          x.selected ? 2 : x.hovered ? 2 : x.dimmed ? 0 : 1;
        return score(a) - score(b);
      });

    for (const { n, selected, hovered, dimmed } of orderedNodes) {
      const pos = positions.get(n.id);
      if (!pos) continue;
      const color = categoryColor(
        n.category,
        categoryIndex.get(n.category) ?? 0
      );
      const flashAt = flashes.get(n.id);
      const flash = flashAt ? 1 - clamp((now - flashAt) / 950, 0, 1) : 0;
      let showLabel = false;
      if (n.id === "core" || n.category === "core") showLabel = true;
      else if (selected || hovered) showLabel = true;
      else if (ALWAYS_LABEL.has(n.category) && visibleCount <= 80) showLabel = true;
      else if (n.category === "tool" && visibleTools <= 8) showLabel = true;
      else if (
        !ALWAYS_LABEL.has(n.category) &&
        n.category !== "tool" &&
        visibleCount <= 24
      )
        showLabel = true;

      drawGlowNode(ctx, pos.x, pos.y, pos.r, color, {
        selected,
        hovered,
        dimmed,
        flash,
        time: now,
        showLabel: showLabel && !dimmed,
        label: n.label,
        emphasis: selected || hovered ? 1 : 0.68,
        radiusBoost: selected || hovered ? 1.5 : 0,
      });
    }

    ctx.restore();

    // ---- Screen-space HUD overlays ---------------------------------------
    const hoveredNode = hoverId ? nodeById.get(hoverId) ?? null : null;
    if (hoveredNode && !dragRef.current) {
      const color = categoryColor(
        hoveredNode.category,
        categoryIndex.get(hoveredNode.category) ?? 0
      );
      const lines = [
        { text: truncate(hoveredNode.label, 34), color, bold: true },
        { text: truncate(hoveredNode.sublabel, 44), color: "#9aa4b5" },
        {
          text: `category ${hoveredNode.category} · degree ${
            hoveredNode.degree ?? 0
          } · events ${hoveredNode.recent_events}`,
          color: "#dbe4f0",
        },
      ];
      if (hoveredNode.category === "core") {
        const orchestrationAvailable =
          hoveredNode.metadata?.orchestration_engine === true;
        lines.push({
          text: orchestrationAvailable
            ? "orchestration engine: available"
            : "orchestration engine: not reported",
          color: orchestrationAvailable ? "#34d399" : "#ffb020",
        });
      }
      drawCanvasTooltip(ctx, hoverPos.x, hoverPos.y, lines, {
        width: size.width,
        height: size.height,
      });
    }

    // Bottom status strip (zoom) drawn on canvas for at-a-glance state.
    ctx.save();
    ctx.font =
      "600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(154,164,181,0.85)";
    ctx.fillText(
      `ZOOM ${vp.scale.toFixed(2)}×`,
      size.width - 12,
      size.height - 14
    );
    ctx.restore();
  };

  // Publish the latest draw closure + perform a static redraw when idle.
  useEffect(() => {
    drawRef.current = drawFrame;
    if (!animating) drawRef.current(performance.now(), false);
  });

  // Continuous rAF loop only while visible, unpaused, motion allowed, and
  // real events exist. Otherwise a single static frame is drawn per update.
  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    const loop = (now: number) => {
      drawRef.current(now, true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  // ---- Pointer interaction -------------------------------------------------
  const hitTest = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return null;
    const rect = canvas.getBoundingClientRect();
    const world = screenToWorld(clientX - rect.left, clientY - rect.top, vp);
    return findNodeAt(world.x, world.y, layout, visibleSet, 5);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      tx: vp.tx,
      ty: vp.ty,
      scale: vp.scale,
      viewKey,
      moved: false,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (drag) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;
      if (drag.moved) {
        setViewState({
          tx: drag.tx + dx,
          ty: drag.ty + dy,
          scale: drag.scale,
          key: drag.viewKey,
        });
        if (canvas) canvas.style.cursor = "grabbing";
        if (hoverId !== null) setHoverId(null);
      }
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    if (hit !== hoverId) setHoverId(hit);
    if (hit) {
      const rect = e.currentTarget.getBoundingClientRect();
      setHoverPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    if (canvas) canvas.style.cursor = hit ? "pointer" : "grab";
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag) return;
    if (!drag.moved) {
      setSelectedId(hitTest(e.clientX, e.clientY));
    }
    if (canvasRef.current) {
      canvasRef.current.style.cursor = hitTest(e.clientX, e.clientY)
        ? "pointer"
        : "grab";
    }
  };

  const handlePointerLeave = () => {
    if (!dragRef.current) setHoverId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const pan = 36;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomAt(1.15);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomAt(1 / 1.15);
    } else if (e.key === "0") {
      e.preventDefault();
      resetView();
    } else if (e.key === "Escape") {
      setSelectedId(null);
    } else if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown"
    ) {
      e.preventDefault();
      setViewState({
        scale: vp.scale,
        tx:
          vp.tx +
          (e.key === "ArrowLeft" ? pan : e.key === "ArrowRight" ? -pan : 0),
        ty:
          vp.ty +
          (e.key === "ArrowUp" ? pan : e.key === "ArrowDown" ? -pan : 0),
        key: viewKey,
      });
    }
  };

  const toggleCategory = (id: string) => {
    setHidden((prev) => ({ ...prev, [id]: !prev[id] }));
    if (selectedId) {
      const node = nodeById.get(selectedId);
      if (node && node.category === id && !hidden[id]) setSelectedId(null);
    }
  };

  const selectEventNode = (event: VizGraphEvent) => {
    if (!event.node_id) return;
    const node = nodeById.get(event.node_id);
    if (!node) return;
    if (hidden[node.category]) {
      setHidden((prev) => ({ ...prev, [node.category]: false }));
    }
    setSelectedId(node.id);
  };

  const replayPaused = !animating && hasReplay;
  const replayIdle = !hasReplay;
  const orchestration = data?.orchestration;

  return (
    <VizPanel
      id="neural-matrix"
      eyebrow="01 · Neural Orchestration"
      title="AI Neural Orchestration Matrix"
      subtitle="Live map of the local AI stack: models, subsystem hubs, configured agents, simulated tools, recent conversations and the central backend. Particles replay only recorded activity events from the selected window."
      icon={<BrainCircuit className="h-4.5 w-4.5" aria-hidden="true" />}
      accent="#a78bfa"
      badges={
        <>
          <VizPill tone="live" icon={<LiveDot />}>
            Live local database
          </VizPill>
          <VizPill tone="purple" title="Preview mode never changes this panel">
            Always live · no demo data
          </VizPill>
        </>
      }
    >
      {loading && !data ? (
        <LoadingState label="Aggregating live AI records…" />
      ) : error && !data ? (
        <ErrorState
          title="Neural graph unavailable"
          message={error}
          onRetry={onRetry}
          testId="neural-error"
        />
      ) : !data ? (
        <EmptyState title="No AI graph data" />
      ) : (
        <div className="space-y-3">
          {/* Legend + replay state */}
          <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter graph categories"
            >
              {categories.map((cat) => {
                const color = CATEGORY_COLORS[cat.id] ?? "#94a3b8";
                const active = !hidden[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    aria-pressed={active}
                    data-testid={`neural-legend-${cat.id}`}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all",
                      active
                        ? "border-white/15 bg-white/[0.05] text-text-primary"
                        : "border-white/[0.06] bg-transparent text-text-muted opacity-60"
                    )}
                    style={
                      active
                        ? { borderColor: colorWithAlpha(color, 0.4) }
                        : undefined
                    }
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: active ? color : "transparent",
                        boxShadow: active
                          ? `0 0 8px ${colorWithAlpha(color, 0.7)}`
                          : `inset 0 0 0 1px ${color}`,
                      }}
                    />
                    {cat.id}
                    <span className="tabular-nums text-text-muted">{cat.count}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {replayIdle ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-text-secondary">
                  <Info className="h-3 w-3 text-viz-cyan" aria-hidden="true" />
                  Replay idle — no recorded AI events in this window
                </span>
              ) : replayPaused ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-viz-orange/30 bg-viz-orange/[0.08] px-2.5 py-1 text-viz-orange"
                  data-testid="neural-replay-paused"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  Replay paused · {eventsWithRoute.length} recorded event
                  {eventsWithRoute.length === 1 ? "" : "s"}
                </span>
              ) : (
                <span
                  className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-viz-cyan/30 bg-viz-cyan/[0.07] px-2.5 py-1 text-viz-cyan"
                  data-testid="neural-replay-status"
                >
                  <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Replaying {replayPos.index || 1}/{eventsWithRoute.length}
                    {replayPos.title ? ` · ${truncate(replayPos.title, 34)}` : ""}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
            {/* Canvas */}
            <div className="min-w-0">
              <div
                ref={wrapRef}
                className="relative h-[400px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#05080d] sm:h-[460px] xl:h-[560px]"
              >
                <canvas
                  ref={canvasRef}
                  tabIndex={0}
                  role="img"
                  aria-label={`AI neural graph with ${nodes.length} nodes and ${edges.length} real relationships. Use arrow keys to pan, plus and minus to zoom, 0 to reset, Escape to deselect.`}
                  data-testid="neural-canvas"
                  className="block h-full w-full cursor-grab touch-none select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-viz-purple"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onPointerLeave={handlePointerLeave}
                  onKeyDown={handleKeyDown}
                />

                <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-neon-green/25 bg-black/65 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-neon-green backdrop-blur-sm">
                    <Radio className="h-3 w-3" aria-hidden="true" />
                    Live · recorded events only
                  </span>
                </div>

                <CanvasZoomControls
                  onZoomIn={() => zoomAt(1.2)}
                  onZoomOut={() => zoomAt(1 / 1.2)}
                  onReset={resetView}
                  canReset={viewState !== null && viewState.key === viewKey}
                  testIdPrefix="neural"
                />

                {/* Bottom-left overlay: replay legend */}
                <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden max-w-[70%] items-center gap-2 rounded-md border border-white/[0.07] bg-black/60 px-2.5 py-1.5 text-[10px] text-text-secondary backdrop-blur-sm sm:flex">
                  <span className="h-1.5 w-6 rounded-full bg-gradient-to-r from-transparent via-viz-cyan to-white" />
                  Particle = real recorded activity event along its real
                  relationship path
                </div>

                {nodes.length <= 4 && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-12 mx-auto max-w-md px-4 text-center">
                    <div className="rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-[11px] leading-relaxed text-text-secondary backdrop-blur-sm">
                      Live workspace is sparse right now. Every node shown is a
                      real record or runtime resource — no placeholder agents or
                      activity are invented.
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  Drag to pan · scroll or +/− to zoom · click a node or event to
                  inspect
                </span>
                <span className="tabular-nums">
                  {nodes.length} nodes · {edges.length} real edge
                  {edges.length === 1 ? "" : "s"} · {data.event_total} recorded
                  event
                  {data.event_total === 1 ? "" : "s"} in window
                </span>
                {data.truncated_agents ||
                data.truncated_tools ||
                data.truncated_conversations ? (
                  <span className="text-viz-orange">
                    Some lists truncated to keep the graph responsive
                  </span>
                ) : null}
              </div>
            </div>

            {/* Inspector */}
            <aside className="flex min-w-0 flex-col gap-3">
              <div
                className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                data-testid="neural-detail"
              >
                {selectedNode ? (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                          Selected node
                        </p>
                        <h3 className="mt-0.5 flex items-center gap-2 text-sm font-semibold text-text-primary">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: categoryColor(
                                selectedNode.category,
                                categoryIndex.get(selectedNode.category) ?? 0
                              ),
                            }}
                          />
                          <span className="break-words">{selectedNode.label}</span>
                        </h3>
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          {selectedNode.sublabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:text-text-primary"
                        aria-label="Clear selection"
                      >
                        Clear
                      </button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-text-secondary">
                      {selectedNode.description}
                    </p>
                    <dl>
                      <DetailRow label="Category">{selectedNode.category}</DetailRow>
                      <DetailRow label="Node id" mono>
                        {selectedNode.id}
                      </DetailRow>
                      <DetailRow label="Recent events">
                        {selectedNode.recent_events} in window
                      </DetailRow>
                      <DetailRow label="Degree">
                        {selectedNode.degree ?? 0} real relationships
                      </DetailRow>
                      {Object.entries(selectedNode.metadata ?? {})
                        .slice(0, 12)
                        .map(([key, value]) => (
                          <DetailRow key={key} label={metaLabel(key)}>
                            {formatMetaValue(value)}
                          </DetailRow>
                        ))}
                    </dl>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                      Inspector
                    </p>
                    <p className="text-sm font-medium text-text-primary">
                      Select a node to inspect
                    </p>
                    <p className="text-[11px] leading-relaxed text-text-secondary">
                      Click any node on the canvas or an event in the feed. The
                      inspector lists only persisted facts and runtime state for
                      that record.
                    </p>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2.5 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Nodes
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-purple">
                          {nodes.length}
                        </p>
                      </div>
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2.5 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Edges
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-cyan">
                          {edges.length}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {orchestration && (
                <div
                  className="rounded-lg border border-viz-orange/25 bg-viz-orange/[0.05] p-3"
                  data-testid="neural-orchestration-note"
                >
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-viz-orange">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    {orchestration.engine_implemented
                      ? "Orchestration engine active (jobs + task delegation)"
                      : "No orchestration engine reported"}
                  </p>
                  <dl className="mt-1.5">
                    <DetailRow label="Task delegation">
                      {orchestration.task_delegation.replace(/_/g, " ")}
                    </DetailRow>
                    <DetailRow label="Agent-to-agent msgs">
                      {orchestration.agent_to_agent_messages}
                      {orchestration.engine_implemented ? " · direct messaging not implemented" : " · not implemented"}
                    </DetailRow>
                    <DetailRow label="Events in window">
                      {orchestration.recorded_events_in_window}
                    </DetailRow>
                    <DetailRow label="Tool runs (simulated)">
                      {orchestration.recent_tool_executions}
                    </DetailRow>
                  </dl>
                  <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">
                    {orchestration.note}
                  </p>
                </div>
              )}

              <div
                className="flex min-h-0 flex-col rounded-lg border border-white/[0.07] bg-white/[0.02]"
                data-testid="neural-event-feed"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                    <Workflow className="h-3 w-3" aria-hidden="true" />
                    Recorded event feed
                  </p>
                  <span className="text-[10px] tabular-nums text-text-muted">
                    {events.length}
                    {events.length < (data.event_total ?? 0)
                      ? ` / ${data.event_total}`
                      : ""}
                  </span>
                </div>
                {events.length === 0 ? (
                  <p className="px-3 py-4 text-[11px] leading-relaxed text-text-secondary">
                    No recorded AI activity events in this window. Change the
                    window or create real activity — nothing is simulated here.
                  </p>
                ) : (
                  <ul className="viz-scroll max-h-[228px] space-y-1 overflow-y-auto p-1.5">
                    {events.map((event) => (
                      <li key={event.id}>
                        <button
                          type="button"
                          onClick={() => selectEventNode(event)}
                          data-testid={`neural-event-${event.id}`}
                          className={cn(
                            "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]",
                            selectedId && event.node_id === selectedId
                              ? "bg-white/[0.06]"
                              : ""
                          )}
                        >
                          <span
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                STATUS_COLORS[event.status] ?? "#94a3b8",
                            }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-medium text-text-primary">
                              {event.title}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                              <span
                                className="rounded-sm px-1 py-px font-medium uppercase tracking-wider"
                                style={{
                                  color:
                                    ACTIVITY_TYPE_COLORS[event.type] ?? "#94a3b8",
                                  backgroundColor: colorWithAlpha(
                                    ACTIVITY_TYPE_COLORS[event.type] ?? "#94a3b8",
                                    0.12
                                  ),
                                }}
                              >
                                {event.type}
                              </span>
                              <span>{relativeTimeFromNow(event.timestamp)}</span>
                              {!event.node_id && <span>· unmapped</span>}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <IntegrityNote tone="info">
                Memory hub: static top-5 prompt injection (not semantic RAG).
                Knowledge hub: SQLite FTS5 + hybrid RAG. Skills: registry
                records. Agents: used by orchestration jobs (see Runs).
              </IntegrityNote>
            </aside>
          </div>
        </div>
      )}
    </VizPanel>
  );
}
