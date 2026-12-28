"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Box,
  Boxes,
  Clock,
  Crosshair,
  History,
  Info,
  LoaderCircle,
  Network,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  VizGraphEvent,
  VizNode,
  VizTopology,
  VizWindow,
} from "@/lib/visualizations";
import { buildDemoTopology, DEMO_TOPOLOGY_NOTE } from "@/lib/viz-demo";
import {
  ACTIVITY_TYPE_COLORS,
  CATEGORY_COLORS,
  STATUS_COLORS,
  categoryColor,
  colorWithAlpha,
  formatShortTime,
  relativeTimeFromNow,
  truncate,
} from "@/lib/viz-theme";
import {
  type Viewport,
  clamp,
  drawCanvasTooltip,
  drawGlowNode,
  drawGraphEdge,
  edgeCurve,
  findNodeAt,
  fitViewport,
  getGlowSprite,
  layoutTopology,
  quadPoint,
  resolveTopologyRoute,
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
  DemoWatermark,
  DetailRow,
  EmptyState,
  ErrorState,
  IntegrityNote,
  LiveDot,
  LiveWatermark,
  LoadingState,
  VizPanel,
  VizPill,
} from "./viz-ui";
import { cn } from "@/lib/utils";

const Topology3D = dynamic(() => import("./topology-3d"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#04070c] text-[11px] text-text-secondary">
      <LoaderCircle className="h-4 w-4 animate-spin text-viz-cyan" aria-hidden="true" />
      Initializing WebGL scene…
    </div>
  ),
});

interface TopologyExplorerProps {
  liveData: VizTopology | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  window: VizWindow;
  previewMode: boolean;
  demoNowMs: number;
  paused: boolean;
  reducedMotion?: boolean;
  webglSupported: boolean | null;
}

interface ManualPulse {
  edges: string[];
  color: string;
  startedAt: number;
  duration: number;
}

interface ViewState extends Viewport {
  key: string;
}

const DEFAULT_VP: Viewport = { tx: 0, ty: 0, scale: 1 };
const MAX_SCENE_PARTICLES = 120;
const WEBGL_FALLBACK_MESSAGE =
  "WebGL is unavailable in this browser — using the 2D canvas renderer.";

function formatMetaValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function metaLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function hashUnit(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

/**
 * Workspace system topology. Live mode renders only real persisted records,
 * runtime models and registered repositories. Preview mode swaps in a clearly
 * watermarked synthetic dataset for interface demonstration.
 *
 * The parent remounts this component (via `key`) whenever the mode, window or
 * data snapshot changes.
 */
export function TopologyExplorer({
  liveData,
  loading,
  error,
  onRetry,
  window: vizWindow,
  previewMode,
  demoNowMs,
  paused,
  reducedMotion: reducedMotionProp,
  webglSupported,
}: TopologyExplorerProps) {
  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? prefersReduced;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const inView = useInView(wrapRef);

  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });
  const [viewState, setViewState] = useState<ViewState | null>(null);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [webglMessage, setWebglMessage] = useState<string | null>(null);
  const [showAllEvents, setShowAllEvents] = useState(false);

  // Build the illustrative preview dataset only when preview mode is active.
  const demoData = useMemo(
    () =>
      previewMode && demoNowMs > 0
        ? buildDemoTopology(vizWindow, demoNowMs)
        : null,
    [previewMode, vizWindow, demoNowMs]
  );

  const data = previewMode ? demoData : liveData;
  const isDemo = previewMode || Boolean(data?.is_demo);
  const effectiveViewMode: "2d" | "3d" =
    viewMode === "3d" && webglSupported === false ? "2d" : viewMode;

  const nodes = useMemo<VizNode[]>(() => data?.nodes ?? [], [data]);
  const edges = useMemo(() => data?.edges ?? [], [data]);
  const events = useMemo<VizGraphEvent[]>(() => data?.events ?? [], [data]);

  const nodeById = useMemo(() => {
    const map = new Map<string, VizNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const edgeById = useMemo(
    () => new Map(edges.map((e) => [e.id, e] as const)),
    [edges]
  );

  const categoryIndex = useMemo(() => {
    const map = new Map<string, number>();
    let i = 0;
    for (const n of nodes) if (!map.has(n.category)) map.set(n.category, i++);
    return map;
  }, [nodes]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of nodes) counts.set(n.category, (counts.get(n.category) ?? 0) + 1);
    return [...counts.entries()]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  }, [nodes]);

  const normalizedQuery = query.trim().toLowerCase();

  const visibleIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of nodes) {
      if (hidden[n.category]) continue;
      if (normalizedQuery) {
        const haystack = `${n.label} ${n.sublabel} ${n.category} ${n.id}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) continue;
      }
      set.add(n.id);
    }
    return set;
  }, [nodes, hidden, normalizedQuery]);

  const visibleEdges = useMemo(
    () => edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target)),
    [edges, visibleIds]
  );

  const activeEdgeCount = useMemo(
    () => visibleEdges.filter((e) => e.active && e.recent_events > 0).length,
    [visibleEdges]
  );

  const layout = useMemo(() => {
    if (!data || size.width < 40 || size.height < 40) return null;
    return layoutTopology(nodes, edges, size.width, size.height);
  }, [data, nodes, edges, size.width, size.height]);

  const baseViewport = useMemo(
    () => (layout ? fitViewport(size.width, size.height, layout) : DEFAULT_VP),
    [layout, size.width, size.height]
  );
  const viewKey = `${size.width}x${size.height}|${effectiveViewMode}|${data?.generated_at ?? "none"}`;
  const vp: Viewport =
    viewState && viewState.key === viewKey ? viewState : baseViewport;

  const hasActiveEdges = activeEdgeCount > 0 && visibleEdges.length > 0;
  const animating =
    effectiveViewMode === "2d" &&
    inView &&
    !paused &&
    !reducedMotion &&
    hasActiveEdges &&
    Boolean(layout);

  // Refs used by effects/handlers only.
  const drawRef = useRef<(now: number, animate: boolean) => void>(() => {});
  const animatingRef = useRef(false);
  const zoomAtRef = useRef<(factor: number, sx?: number, sy?: number) => void>(
    () => {}
  );
  const pulsesRef = useRef<ManualPulse[]>([]);
  const flashesRef = useRef<Map<string, number>>(new Map());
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

  useEffect(() => {
    animatingRef.current = animating;
  }, [animating]);

  useEffect(() => {
    if (!animating) {
      pulsesRef.current = [];
      flashesRef.current.clear();
    }
  }, [animating]);

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;

  const zoomAt = (factor: number, sx?: number, sy?: number) => {
    const cx = sx ?? size.width / 2;
    const cy = sy ?? size.height / 2;
    const nextScale = clamp(vp.scale * factor, 0.45, 3.8);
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
  // 2D draw frame — executed only from effects / rAF / handlers.
  // -------------------------------------------------------------------------
  const drawFrame = (now: number, animate: boolean) => {
    if (effectiveViewMode !== "2d") return;
    const canvas = canvasRef.current;
    if (!canvas || !layout || size.width < 2 || size.height < 2) return;
    const ctx = configureCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    const { center, positions } = layout;

    // Background.
    ctx.clearRect(0, 0, size.width, size.height);
    const bg = ctx.createRadialGradient(
      size.width * 0.5,
      size.height * 0.48,
      Math.min(size.width, size.height) * 0.04,
      size.width * 0.5,
      size.height * 0.5,
      Math.max(size.width, size.height) * 0.74
    );
    if (isDemo) {
      bg.addColorStop(0, "#151022");
      bg.addColorStop(0.55, "#0a0c15");
      bg.addColorStop(1, "#04060a");
    } else {
      bg.addColorStop(0, "#0a1522");
      bg.addColorStop(0.55, "#070d15");
      bg.addColorStop(1, "#04070b");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.width, size.height);

    // Screen-space dot grid for the "tactical map" feel.
    ctx.save();
    ctx.fillStyle = "rgba(148, 163, 184, 0.11)";
    for (let gx = 20; gx < size.width; gx += 32) {
      for (let gy = 20; gy < size.height; gy += 32) {
        ctx.fillRect(gx, gy, 1, 1);
      }
    }
    ctx.restore();

    ctx.save();
    ctx.translate(vp.tx, vp.ty);
    ctx.scale(vp.scale, vp.scale);

    // Selection neighbourhood for emphasis.
    const neighborIds = selectedId
      ? new Set<string>([
          selectedId,
          ...edges
            .filter((e) => e.source === selectedId || e.target === selectedId)
            .flatMap((e) => [e.source, e.target]),
        ])
      : null;
    const hoverNeighbors = hoverId
      ? new Set<string>([
          hoverId,
          ...edges
            .filter((e) => e.source === hoverId || e.target === hoverId)
            .flatMap((e) => [e.source, e.target]),
        ])
      : null;

    // ---- Edges ------------------------------------------------------------
    for (const edge of visibleEdges) {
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
      const touchesHover =
        hoverId !== null && (edge.source === hoverId || edge.target === hoverId);
      const dimmed = selectedId !== null && !touchesSelected;
      const active = edge.active && edge.recent_events > 0 && !dimmed;
      drawGraphEdge(ctx, edge, positions, center, sColor, {
        active: active || touchesHover,
        selected: touchesSelected,
        dimmed,
        colorTarget: tColor,
        lineWidth: active ? 1.6 : 0.9,
      });

      // Static directional chevron on active edges (source -> target).
      if (active) {
        const s = positions.get(edge.source);
        const t = positions.get(edge.target);
        if (s && t) {
          const curve = edgeCurve(
            s,
            t,
            center,
            edge.source === "core" || edge.target === "core"
          );
          const p = quadPoint(curve.a, curve.c, curve.b, 0.56);
          const p2 = quadPoint(curve.a, curve.c, curve.b, 0.6);
          const ang = Math.atan2(p2.y - p.y, p2.x - p.x);
          const sizeA = 5.2;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.moveTo(sizeA, 0);
          ctx.lineTo(-sizeA * 0.75, sizeA * 0.62);
          ctx.lineTo(-sizeA * 0.75, -sizeA * 0.62);
          ctx.closePath();
          ctx.fillStyle = colorWithAlpha(tColor, 0.78);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // ---- Looping particles on active (real-event-backed) edges -----------
    if (animate) {
      let drawn = 0;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const edge of visibleEdges) {
        if (drawn >= MAX_SCENE_PARTICLES) break;
        if (!edge.active || edge.recent_events <= 0) continue;
        if (
          neighborIds &&
          !(edge.source === selectedId || edge.target === selectedId)
        ) {
          continue;
        }
        const sNode = nodeById.get(edge.source);
        const color = categoryColor(
          sNode?.category ?? "",
          categoryIndex.get(sNode?.category ?? "") ?? 0
        );
        const sprite = getGlowSprite(color);
        const s = positions.get(edge.source);
        const t = positions.get(edge.target);
        if (!s || !t) continue;
        const curve = edgeCurve(
          s,
          t,
          center,
          edge.source === "core" || edge.target === "core"
        );
        const count = clamp(Math.round(edge.recent_events / 2), 1, 3);
        const base = hashUnit(edge.id);
        for (let k = 0; k < count && drawn < MAX_SCENE_PARTICLES; k++, drawn++) {
          const progress = (now * 0.00013 + k / count + base) % 1;
          const pt = quadPoint(curve.a, curve.c, curve.b, progress);
          const head = quadPoint(
            curve.a,
            curve.c,
            curve.b,
            Math.max(0, progress - 0.025)
          );
          ctx.globalAlpha = 0.34;
          if (sprite) {
            ctx.drawImage(sprite, pt.x - 12, pt.y - 12, 24, 24);
          }
          ctx.globalAlpha = 0.45;
          ctx.beginPath();
          ctx.moveTo(head.x, head.y);
          ctx.lineTo(pt.x, pt.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.4;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.9, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }

    // ---- Manually triggered event pulses (event history click) ------------
    const manual = pulsesRef.current;
    for (let i = manual.length - 1; i >= 0; i--) {
      if (now - manual[i].startedAt > manual[i].duration) manual.splice(i, 1);
    }
    if (animate) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const pulse of manual) {
        const rawT = (now - pulse.startedAt) / pulse.duration;
        if (rawT < 0 || rawT > 1) continue;
        const t = 1 - Math.pow(1 - rawT, 1.4);
        const routeEdges = pulse.edges
          .map((id) => edgeById.get(id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e));
        const pt = routePoint(routeEdges, positions, center, t, edgeById);
        if (!pt) continue;
        const sprite = getGlowSprite(pulse.color);
        ctx.globalAlpha = 1;
        if (sprite) {
          ctx.drawImage(sprite, pt.x - 19, pt.y - 19, 38, 38);
        }
        const head = routePoint(
          routeEdges,
          positions,
          center,
          Math.max(0, t - 0.08),
          edgeById
        );
        if (head) {
          const grad = ctx.createLinearGradient(head.x, head.y, pt.x, pt.y);
          grad.addColorStop(0, colorWithAlpha(pulse.color, 0));
          grad.addColorStop(1, colorWithAlpha(pulse.color, 0.85));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 3;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(head.x, head.y);
          ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    // ---- Nodes ------------------------------------------------------------
    const flashes = flashesRef.current;
    for (const [id, at] of flashes) {
      if (now - at > 950) flashes.delete(id);
    }
    const visibleNodeCount = visibleIds.size;
    const ordered = [...nodes]
      .filter((n) => visibleIds.has(n.id) && positions.has(n.id))
      .map((n) => ({
        n,
        selected: selectedId === n.id,
        hovered: hoverId === n.id,
        dimmed: neighborIds !== null && !neighborIds.has(n.id),
      }))
      .sort((a, b) => {
        const score = (x: typeof a) =>
          x.selected ? 2 : x.hovered ? 2 : x.dimmed ? 0 : 1;
        return score(a) - score(b);
      });

    for (const { n, selected, hovered, dimmed } of ordered) {
      const pos = positions.get(n.id);
      if (!pos) continue;
      const color = categoryColor(n.category, categoryIndex.get(n.category) ?? 0);
      const flashAt = flashes.get(n.id);
      const flash = flashAt ? 1 - clamp((now - flashAt) / 950, 0, 1) : 0;
      const important =
        n.id === "core" ||
        [
          "core",
          "model",
          "agent",
          "project",
          "git",
          "gateway",
          "firewall",
          "switch",
        ].includes(n.category) ||
        (n.degree ?? 0) >= 4 ||
        n.weight >= 4;
      const showLabel =
        !dimmed &&
        (selected ||
          hovered ||
          n.id === "core" ||
          visibleNodeCount <= 20 ||
          (visibleNodeCount <= 60 && important));
      drawGlowNode(ctx, pos.x, pos.y, pos.r, color, {
        selected,
        hovered,
        dimmed,
        flash,
        time: now,
        showLabel,
        label: n.label,
        emphasis: selected || hovered ? 1 : hoverNeighbors?.has(n.id) ? 0.85 : 0.66,
        radiusBoost: selected || hovered ? 1.5 : 0,
      });
    }

    ctx.restore();

    // ---- Screen-space tooltip + HUD ---------------------------------------
    const hoveredNode = hoverId ? nodeById.get(hoverId) ?? null : null;
    if (hoveredNode && !dragRef.current) {
      const color = categoryColor(
        hoveredNode.category,
        categoryIndex.get(hoveredNode.category) ?? 0
      );
      const lines = [
        { text: truncate(hoveredNode.label, 34), color, bold: true },
        { text: truncate(hoveredNode.sublabel, 46), color: "#9aa4b5" },
        {
          text: `category ${hoveredNode.category} · edges ${
            hoveredNode.degree ?? 0
          } · events ${hoveredNode.recent_events}`,
          color: "#dbe4f0",
        },
      ];
      if (isDemo) {
        lines.push({ text: "synthetic preview node", color: "#ffb020" });
      }
      drawCanvasTooltip(ctx, hoverPos.x, hoverPos.y, lines, {
        width: size.width,
        height: size.height,
      });
    }

    ctx.save();
    ctx.font =
      "600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(154,164,181,0.85)";
    ctx.fillText(`ZOOM ${vp.scale.toFixed(2)}×`, size.width - 12, size.height - 14);
    ctx.restore();
  };

  // Publish latest draw closure + static frame when idle.
  useEffect(() => {
    drawRef.current = drawFrame;
    if (!animating && effectiveViewMode === "2d") {
      drawRef.current(performance.now(), false);
    }
  });

  // rAF loop only while in view, unpaused, motion allowed, with active edges.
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

  // ---- Pointer interaction (2D) -------------------------------------------
  const hitTest = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return null;
    const rect = canvas.getBoundingClientRect();
    const world = screenToWorld(clientX - rect.left, clientY - rect.top, vp);
    return findNodeAt(world.x, world.y, layout, visibleIds, 5);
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
    if (effectiveViewMode !== "2d") return;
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

  // ---- Filter + selection helpers -----------------------------------------
  const toggleCategory = (id: string) => {
    setHidden((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const ensureNodeVisible = (node: VizNode) => {
    if (hidden[node.category]) {
      setHidden((prev) => ({ ...prev, [node.category]: false }));
    }
    if (normalizedQuery) {
      const haystack = `${node.label} ${node.sublabel} ${node.category} ${node.id}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) setQuery("");
    }
  };

  const selectEvent = (event: VizGraphEvent) => {
    setSelectedEventId(event.id);
    if (!event.node_id) return;
    const node = nodeById.get(event.node_id);
    if (!node) return;
    ensureNodeVisible(node);
    setSelectedId(node.id);
    if (animatingRef.current) {
      flashesRef.current.set(node.id, performance.now());
      const route = resolveTopologyRoute(node.id, edges);
      if (route.length > 0) {
        pulsesRef.current.push({
          edges: route,
          color: ACTIVITY_TYPE_COLORS[event.type] ?? "#22e4ff",
          startedAt: performance.now(),
          duration: 1300,
        });
        if (pulsesRef.current.length > 10) {
          pulsesRef.current.splice(0, pulsesRef.current.length - 10);
        }
      }
    }
  };

  const switch3D = () => {
    if (webglSupported === false) {
      setWebglMessage(WEBGL_FALLBACK_MESSAGE);
      return;
    }
    setWebglMessage(null);
    setHoverId(null);
    setViewMode("3d");
  };

  const handle3DFailure = (message: string) => {
    setWebglMessage(`${message} Fallback: 2D canvas renderer.`);
    setViewMode("2d");
  };

  const showLoading = !data && (loading || (previewMode && demoNowMs === 0));
  const visibleEvents = showAllEvents ? events : events.slice(0, 60);
  const noticeMessage =
    webglSupported === false && viewMode === "3d"
      ? WEBGL_FALLBACK_MESSAGE
      : webglMessage;

  return (
    <VizPanel
      id="topology-explorer"
      eyebrow="02 · Workspace Fabric"
      title="Workspace Network Topology"
      subtitle={
        isDemo
          ? "Interactive preview of an illustrative network fabric. 2D canvas + 3D WebGL layers, live search, category filters, relationship inspector and event history."
          : "Interactive graph of real workspace records: projects, conversations and messages, memory, knowledge, skills, configured agents, simulated tools, runtime models and Git repositories — wired by their real relationships."
      }
      icon={<Network className="h-4.5 w-4.5" aria-hidden="true" />}
      accent={isDemo ? "#ffb020" : "#22e4ff"}
      badges={
        isDemo ? (
          <>
            <VizPill tone="demo" icon={<ShieldAlert className="h-3 w-3" aria-hidden="true" />}>
              Illustrative preview dataset
            </VizPill>
            <VizPill tone="neutral">Synthetic · not live telemetry</VizPill>
          </>
        ) : (
          <>
            <VizPill tone="live" icon={<LiveDot />}>
              Live local database
            </VizPill>
            <VizPill tone="cyan">{vizWindow} window</VizPill>
          </>
        )
      }
      footer={
        isDemo ? (
          DEMO_TOPOLOGY_NOTE
        ) : (
          <>
            Nodes are persisted records, installed runtime models and registered
            repositories. Edges are real relationships (project membership,
            configured model/tool references, recorded tool/agent activity) — not
            network-scan or host inventory data.
          </>
        )
      }
    >
      {showLoading && !data ? (
        <LoadingState
          label={
            previewMode
              ? "Preparing illustrative preview dataset…"
              : "Building topology from live records…"
          }
        />
      ) : error && !data && !previewMode ? (
        <ErrorState
          title="Topology unavailable"
          message={error}
          onRetry={onRetry}
          testId="topology-error"
        />
      ) : !data ? (
        <EmptyState title="No topology data" />
      ) : (
        <div className="space-y-3">
          {/* Toolbar: search + renderer toggle */}
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-sm">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search nodes, sublabels, categories…"
                aria-label="Search topology nodes"
                data-testid="topology-search"
                className="h-9 w-full rounded-lg border border-white/10 bg-black/30 pl-8 pr-8 text-xs text-text-primary placeholder:text-text-muted focus:border-viz-cyan/50 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  data-testid="topology-search-clear"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted transition-colors hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {query && (
                <span
                  className="text-[11px] text-text-secondary"
                  data-testid="topology-match-count"
                >
                  {visibleIds.size} matching node{visibleIds.size === 1 ? "" : "s"}
                </span>
              )}
              <div
                className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5"
                role="group"
                aria-label="Topology renderer"
              >
                <button
                  type="button"
                  onClick={() => {
                    setWebglMessage(null);
                    setViewMode("2d");
                  }}
                  aria-pressed={effectiveViewMode === "2d"}
                  data-testid="topology-mode-2d"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                    effectiveViewMode === "2d"
                      ? "bg-viz-cyan/15 text-viz-cyan"
                      : "text-text-secondary hover:text-text-primary"
                  )}
                >
                  <Box className="h-3.5 w-3.5" aria-hidden="true" />
                  2D Canvas
                </button>
                <button
                  type="button"
                  onClick={switch3D}
                  aria-pressed={effectiveViewMode === "3d"}
                  disabled={webglSupported === false}
                  title={
                    webglSupported === false
                      ? "WebGL is unavailable — 2D canvas fallback active"
                      : "Render with Three.js WebGL (loaded on demand)"
                  }
                  data-testid="topology-mode-3d"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                    effectiveViewMode === "3d"
                      ? "bg-viz-purple/20 text-viz-purple"
                      : "text-text-secondary hover:text-text-primary",
                    webglSupported === false && "cursor-not-allowed opacity-40"
                  )}
                >
                  <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
                  3D WebGL
                </button>
              </div>
              <span
                className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-medium text-text-muted"
                data-testid="topology-renderer-status"
              >
                {effectiveViewMode === "3d"
                  ? "Three.js · lazy-loaded"
                  : webglSupported === false
                    ? "2D fallback · WebGL unavailable"
                    : "Canvas 2D"}
              </span>
            </div>
          </div>

          {noticeMessage && (
            <IntegrityNote tone="warn" testId="topology-webgl-notice">
              {noticeMessage}
            </IntegrityNote>
          )}

          {/* Category legend */}
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter topology categories"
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
                  data-testid={`topology-legend-${cat.id}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all",
                    active
                      ? "bg-white/[0.05] text-text-primary"
                      : "border-white/[0.06] bg-transparent text-text-muted opacity-60"
                  )}
                  style={
                    active ? { borderColor: colorWithAlpha(color, 0.4) } : undefined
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

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
            {/* Canvas / 3D stage */}
            <div className="min-w-0">
              <div
                ref={wrapRef}
                className="relative h-[420px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#04070b] sm:h-[480px] xl:h-[580px]"
                data-testid="topology-stage"
              >
                {isDemo ? (
                  <DemoWatermark />
                ) : (
                  <LiveWatermark>Live · real workspace records</LiveWatermark>
                )}

                {effectiveViewMode === "2d" ? (
                  <>
                    <canvas
                      ref={canvasRef}
                      tabIndex={0}
                      role="img"
                      aria-label={`Workspace topology with ${visibleIds.size} visible nodes and ${visibleEdges.length} relationships. Arrow keys pan, plus and minus zoom, 0 resets, Escape deselects.`}
                      data-testid="topology-canvas"
                      className="block h-full w-full cursor-grab touch-none select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-viz-cyan"
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      onPointerLeave={handlePointerLeave}
                      onKeyDown={handleKeyDown}
                    />
                    <CanvasZoomControls
                      onZoomIn={() => zoomAt(1.2)}
                      onZoomOut={() => zoomAt(1 / 1.2)}
                      onReset={resetView}
                      canReset={viewState !== null && viewState.key === viewKey}
                      testIdPrefix="topology"
                    />
                  </>
                ) : (
                  <div className="h-full w-full" data-testid="topology-3d-stage">
                    <Topology3D
                      data={data}
                      visibleIds={visibleIds}
                      selectedId={selectedId}
                      onSelect={(id) => setSelectedId(id)}
                      paused={paused}
                      reducedMotion={reducedMotion}
                      onFailure={handle3DFailure}
                    />
                  </div>
                )}

                {/* No-match overlay */}
                {normalizedQuery && visibleIds.size === 0 && (
                  <div
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/60 px-4 text-center backdrop-blur-sm"
                    data-testid="topology-no-match"
                  >
                    <p className="text-sm font-medium text-text-primary">
                      No nodes match “{truncate(query.trim(), 40)}”
                    </p>
                    <p className="max-w-sm text-xs text-text-secondary">
                      Search covers labels, sublabels, categories and node ids of
                      the currently loaded records.
                    </p>
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="mt-1 rounded-md border border-viz-cyan/40 bg-viz-cyan/10 px-3 py-1.5 text-xs font-medium text-viz-cyan transition-colors hover:bg-viz-cyan/20"
                    >
                      Clear search
                    </button>
                  </div>
                )}

                {/* Active-flow indicator */}
                <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden max-w-[72%] items-center gap-2 rounded-md border border-white/[0.07] bg-black/65 px-2.5 py-1.5 text-[10px] text-text-secondary backdrop-blur-sm sm:flex">
                  <span className="h-1.5 w-6 rounded-full bg-gradient-to-r from-transparent via-viz-cyan to-white" />
                  {activeEdgeCount > 0
                    ? previewMode
                      ? `Directional particles on ${activeEdgeCount} synthetic edge${
                          activeEdgeCount === 1 ? "" : "s"
                        } (illustrative dataset)`
                      : `Directional particles on ${activeEdgeCount} edge${
                          activeEdgeCount === 1 ? "" : "s"
                        } with recorded events in this window`
                    : previewMode
                      ? "No synthetic flows active in this window"
                      : "No edges have recorded events in this window — flows stay idle"}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  {effectiveViewMode === "3d"
                    ? "Drag to orbit · scroll to zoom · right-drag to pan · click a node to inspect"
                    : "Drag to pan · scroll or +/− to zoom · click a node or event to inspect"}
                </span>
                <span className="tabular-nums">
                  {visibleIds.size} of {nodes.length} nodes ·{" "}
                  {visibleEdges.length} edge{visibleEdges.length === 1 ? "" : "s"}{" "}
                  shown · {events.length} event{events.length === 1 ? "" : "s"} in
                  window
                </span>
              </div>
            </div>

            {/* Inspector + event history */}
            <aside className="flex min-w-0 flex-col gap-3">
              {data.truncated && data.truncated_categories.length > 0 && (
                <IntegrityNote tone="warn">
                  Truncated for performance:{" "}
                  {data.truncated_categories.join(", ")} exceeded display caps.
                  Totals are shown in the event counts; full lists remain in their
                  workspaces.
                </IntegrityNote>
              )}

              <div
                className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                data-testid="topology-detail"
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
                      <DetailRow label="Edges">
                        {selectedNode.degree ?? 0}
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
                      Click any node on the map or an event in the history feed.
                      Details come from the persisted record or runtime metadata.
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Nodes
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-cyan">
                          {nodes.length}
                        </p>
                      </div>
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Edges
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-purple">
                          {edges.length}
                        </p>
                      </div>
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Active
                        </p>
                        <p className="text-base font-semibold tabular-nums text-neon-green">
                          {activeEdgeCount}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {isDemo ? (
                <IntegrityNote tone="warn" testId="topology-demo-note">
                  <strong className="font-semibold">Preview mode:</strong>{" "}
                  {DEMO_TOPOLOGY_NOTE} Switch to Live for your actual local
                  workspace records.
                </IntegrityNote>
              ) : (
                data.not_available.map((item) => (
                  <IntegrityNote key={item.id} tone="warn" testId="topology-not-available">
                    <strong className="font-semibold">
                      Not available · {item.label}:
                    </strong>{" "}
                    {item.reason}
                  </IntegrityNote>
                ))
              )}

              {/* Event history */}
              <div
                className="flex min-h-0 flex-col rounded-lg border border-white/[0.07] bg-white/[0.02]"
                data-testid="topology-event-history"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                    <History className="h-3 w-3" aria-hidden="true" />
                    Event history
                  </p>
                  <span className="text-[10px] tabular-nums text-text-muted">
                    {events.length} in {vizWindow} window
                  </span>
                </div>
                {events.length === 0 ? (
                  <p className="px-3 py-4 text-[11px] leading-relaxed text-text-secondary">
                    No recorded events in this window. Nothing is simulated in
                    live mode.
                  </p>
                ) : (
                  <>
                    <ul className="viz-scroll max-h-[272px] space-y-1 overflow-y-auto p-1.5">
                      {visibleEvents.map((event) => {
                        const active = selectedEventId === event.id;
                        return (
                          <li key={event.id}>
                            <button
                              type="button"
                              onClick={() => selectEvent(event)}
                              data-testid={`topology-event-${event.id}`}
                              aria-expanded={active}
                              className={cn(
                                "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]",
                                active && "bg-white/[0.06] ring-1 ring-viz-cyan/25"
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
                                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-text-muted">
                                  <span
                                    className="rounded-sm px-1 py-px font-medium uppercase tracking-wider"
                                    style={{
                                      color:
                                        ACTIVITY_TYPE_COLORS[event.type] ??
                                        "#94a3b8",
                                      backgroundColor: colorWithAlpha(
                                        ACTIVITY_TYPE_COLORS[event.type] ?? "#94a3b8",
                                        0.12
                                      ),
                                    }}
                                  >
                                    {event.type}
                                  </span>
                                  <span>{relativeTimeFromNow(event.timestamp)}</span>
                                  <span className="inline-flex items-center gap-0.5">
                                    <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                    {formatShortTime(event.timestamp)}
                                  </span>
                                  {!event.node_id && <span>· unmapped</span>}
                                </span>
                                {active && (
                                  <span className="mt-1.5 block border-t border-white/[0.06] pt-1.5 text-[11px] leading-relaxed text-text-secondary">
                                    {event.description}
                                    {event.node_id && (
                                      <span className="mt-1 block font-mono text-[10px] text-viz-cyan">
                                        node: {event.node_id}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {events.length > 60 && (
                      <div className="border-t border-white/[0.06] px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setShowAllEvents((v) => !v)}
                          className="text-[11px] font-medium text-viz-cyan transition-colors hover:text-white"
                        >
                          {showAllEvents
                            ? "Show latest 60 events"
                            : `Show all ${events.length} events`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {!isDemo && (
                <IntegrityNote tone="info">
                  <span className="inline-flex items-start gap-1.5">
                    <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      This is a workspace record graph, not a network scanner.
                      Network hosts, ports and packet flows are not collected.
                    </span>
                  </span>
                </IntegrityNote>
              )}
            </aside>
          </div>
        </div>
      )}
    </VizPanel>
  );
}
