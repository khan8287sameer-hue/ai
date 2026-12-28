/**
 * Canvas 2D graph helpers shared by the neural matrix, topology explorer and
 * the lightweight dashboard Command Deck canvas. Pure layout + draw helpers;
 * no React dependencies so they stay easy to reason about and test in-browser.
 */

import { categoryColor, colorWithAlpha, truncate } from "@/lib/viz-theme";

export interface LayoutNodeInput {
  id: string;
  label: string;
  category: string;
  weight?: number;
}

export interface LayoutEdgeInput {
  id: string;
  source: string;
  target: string;
}

export interface NodeGeometry {
  x: number;
  y: number;
  r: number;
}

export interface LayoutResult {
  width: number;
  height: number;
  center: { x: number; y: number };
  positions: Map<string, NodeGeometry>;
}

export interface Viewport {
  tx: number;
  ty: number;
  scale: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function nodeRadius(weight: number | undefined, isCore = false): number {
  if (isCore) return 23;
  const w = Math.max(1, weight ?? 1);
  return clamp(5.5, 4.6 + Math.sqrt(w) * 2.7, 17);
}

// ---------------------------------------------------------------------------
// Layouts (deterministic: no random jitter, stable across renders/reloads)
// ---------------------------------------------------------------------------

interface NeuralRing {
  categories: string[];
  radius: number;
  start: number;
  label: "always" | "auto" | "hover";
}

const NEURAL_RINGS: NeuralRing[] = [
  { categories: ["model"], radius: 0.3, start: -Math.PI / 2, label: "always" },
  {
    categories: ["knowledge", "memory", "skill"],
    radius: 0.46,
    start: -Math.PI / 2 + Math.PI / 5,
    label: "always",
  },
  {
    categories: ["agent"],
    radius: 0.53,
    start: -Math.PI / 2 + Math.PI / 7,
    label: "always",
  },
  {
    categories: ["tool"],
    radius: 0.75,
    start: -Math.PI / 2 + Math.PI / 9,
    label: "auto",
  },
  {
    categories: ["task", "conversation", "project"],
    radius: 0.88,
    start: -Math.PI / 2,
    label: "always",
  },
];

export const NEURAL_RING_META = NEURAL_RINGS;

/**
 * Concentric orbit layout for the AI neural matrix.
 * Core in the middle, models -> subsystem hubs -> agents -> tools -> tasks on
 * increasing orbits. Every node gets a stable, deterministic position.
 */
export function layoutNeural(
  nodes: LayoutNodeInput[],
  width: number,
  height: number
): LayoutResult {
  const center = { x: width / 2, y: height / 2 };
  const baseR = Math.max(54, Math.min(width, height) / 2 - 42);
  const positions = new Map<string, NodeGeometry>();

  for (const node of nodes) {
    if (node.id === "core" || node.category === "core") {
      positions.set(node.id, { x: center.x, y: center.y, r: 23 });
    }
  }

  const ringIndexFor = (category: string): number => {
    const idx = NEURAL_RINGS.findIndex((r) => r.categories.includes(category));
    return idx === -1 ? NEURAL_RINGS.length - 1 : idx;
  };

  NEURAL_RINGS.forEach((ring, ringIdx) => {
    const ringNodes = nodes.filter(
      (n) =>
        !(n.id === "core" || n.category === "core") &&
        ringIndexFor(n.category) === ringIdx
    );
    if (ringNodes.length === 0) return;
    // Keep category grouping tidy: sort by category then weight desc then id.
    const ordered = [...ringNodes].sort((a, b) => {
      const catA = ring.categories.indexOf(a.category);
      const catB = ring.categories.indexOf(b.category);
      if (catA !== catB) return catA - catB;
      const w = (b.weight ?? 1) - (a.weight ?? 1);
      if (w !== 0) return w;
      return a.id.localeCompare(b.id);
    });
    const radius = baseR * ring.radius;
    const count = ordered.length;
    const step = (Math.PI * 2) / count;
    ordered.forEach((node, i) => {
      const angle = ring.start + i * step;
      positions.set(node.id, {
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
        r: nodeRadius(node.weight),
      });
    });
  });

  // Any nodes not placed (should not happen) fall back to the outer ring.
  const missing = nodes.filter((n) => !positions.has(n.id));
  missing.forEach((node, i) => {
    const angle = (i / Math.max(1, missing.length)) * Math.PI * 2;
    positions.set(node.id, {
      x: center.x + Math.cos(angle) * baseR * 0.88,
      y: center.y + Math.sin(angle) * baseR * 0.88,
      r: nodeRadius(node.weight),
    });
  });

  return { width, height, center, positions };
}

interface ClusterAnchor {
  x: number;
  y: number;
}

/**
 * Cluster-ring layout for the workspace topology.
 * The core sits at the centre; each category gets an anchor around an ellipse
 * with its records arranged in a golden-angle spiral. A short deterministic
 * relaxation pass removes overlaps and keeps clusters cohesive.
 */
export function layoutTopology(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
  width: number,
  height: number
): LayoutResult {
  const center = { x: width / 2, y: height / 2 };
  const positions = new Map<string, NodeGeometry>();
  const anchors = new Map<string, ClusterAnchor>();

  const coreNode = nodes.find((n) => n.id === "core");
  if (coreNode) {
    positions.set("core", { x: center.x, y: center.y, r: 24 });
  }

  const groups = new Map<string, LayoutNodeInput[]>();
  for (const node of nodes) {
    if (node.id === "core") continue;
    const list = groups.get(node.category) ?? [];
    list.push(node);
    groups.set(node.category, list);
  }
  const orderedGroups = [...groups.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return a[0].localeCompare(b[0]);
  });

  const rx = Math.max(70, Math.min(width * 0.36, width / 2 - 78));
  const ry = Math.max(52, Math.min(height * 0.36, height / 2 - 62));
  const clusterCount = orderedGroups.length;

  const categoryOrder = new Map<string, number>();
  orderedGroups.forEach(([category], idx) => categoryOrder.set(category, idx));

  orderedGroups.forEach(([category, list], idx) => {
    const angle =
      -Math.PI / 2 +
      (clusterCount > 0 ? (idx / clusterCount) * Math.PI * 2 : 0);
    const anchor = {
      x: center.x + Math.cos(angle) * rx,
      y: center.y + Math.sin(angle) * ry * 0.92,
    };
    anchors.set(category, anchor);
    const sorted = [...list].sort((a, b) => {
      const w = (b.weight ?? 1) - (a.weight ?? 1);
      return w !== 0 ? w : a.id.localeCompare(b.id);
    });
    const count = sorted.length;
    const compact = count > 24 ? 0.72 : count > 12 ? 0.86 : 1;
    const spacing = (19 + Math.min(8, count)) * compact;
    sorted.forEach((node, i) => {
      const r = nodeRadius(node.weight);
      if (count === 1) {
        positions.set(node.id, { x: anchor.x, y: anchor.y, r });
        return;
      }
      const localR = spacing * (0.62 + Math.sqrt(i + 0.35) * 1.08);
      const theta = i * 2.399963229728653 + idx * 0.7;
      positions.set(node.id, {
        x: anchor.x + Math.cos(theta) * localR * 1.08,
        y: anchor.y + Math.sin(theta) * localR * 0.86,
        r,
      });
    });
  });

  // Deterministic relaxation (grid-free, bounded iterations).
  const ids = nodes.map((n) => n.id).filter((id) => positions.has(id));
  const edgePairs = edges
    .map((e) => ({ s: e.source, t: e.target }))
    .filter((e) => positions.has(e.s) && positions.has(e.t));
  const iterations = ids.length > 260 ? 8 : 16;
  const pad = 18;

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < ids.length; i++) {
      const a = positions.get(ids[i])!;
      if (ids[i] === "core") continue;
      const anchor = anchors.get(
        nodes.find((n) => n.id === ids[i])?.category ?? ""
      );
      // Keep clusters together.
      if (anchor) {
        a.x += (anchor.x - a.x) * 0.014;
        a.y += (anchor.y - a.y) * 0.014;
      }
      // Repel overlapping nodes.
      for (let j = 0; j < ids.length; j++) {
        if (i === j) continue;
        const b = positions.get(ids[j])!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minDist = a.r + b.r + 9;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        if (dist < 0.001) {
          // Deterministic separation for coincident nodes.
          a.x += ((j % 3) - 1) * 3 + 2;
          a.y += ((i % 3) - 1) * 3 + 1;
          continue;
        }
        const push = ((minDist - dist) / dist) * 0.5;
        a.x += dx * push;
        a.y += dy * push;
        if (ids[j] !== "core") {
          b.x -= dx * push * 0.6;
          b.y -= dy * push * 0.6;
        }
      }
    }
    // Gentle edge attraction for long edges.
    for (const pair of edgePairs) {
      const a = positions.get(pair.s)!;
      const b = positions.get(pair.t)!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > 96 && pair.s !== "core" && pair.t !== "core") {
        const pull = (dist - 96) * 0.012;
        a.x += (dx / dist) * pull;
        a.y += (dy / dist) * pull;
        b.x -= (dx / dist) * pull;
        b.y -= (dy / dist) * pull;
      }
    }
    // Clamp inside the canvas.
    for (const id of ids) {
      const p = positions.get(id)!;
      if (id === "core") {
        p.x = center.x;
        p.y = center.y;
        continue;
      }
      p.x = clamp(p.x, pad + p.r, width - pad - p.r);
      p.y = clamp(p.y, pad + p.r, height - pad - p.r);
    }
  }

  return { width, height, center, positions };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

export function edgeControlPoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
  center: { x: number; y: number },
  bend: number
): { x: number; y: number } {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return {
    x: mx + (center.x - mx) * bend,
    y: my + (center.y - my) * bend,
  };
}

export function quadPoint(
  a: { x: number; y: number },
  c: { x: number; y: number },
  b: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * a.x + 2 * mt * t * c.x + t * t * b.x,
    y: mt * mt * a.y + 2 * mt * t * c.y + t * t * b.y,
  };
}

export function edgeCurve(
  source: { x: number; y: number },
  target: { x: number; y: number },
  center: { x: number; y: number },
  isCoreEdge: boolean
): { a: { x: number; y: number }; c: { x: number; y: number }; b: { x: number; y: number } } {
  const c = isCoreEdge
    ? { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 }
    : edgeControlPoint(source, target, center, 0.2);
  return { a: source, c, b: target };
}

/** Point along a multi-edge route at progress 0..1. */
export function routePoint(
  routeEdges: Array<{ source: string; target: string; id: string }>,
  positions: Map<string, NodeGeometry>,
  center: { x: number; y: number },
  progress: number,
  edgeById: Map<string, LayoutEdgeInput>
): { x: number; y: number } | null {
  if (routeEdges.length === 0) return null;
  const clamped = clamp(progress, 0, 1);
  const scaled = clamped * routeEdges.length;
  const idx = Math.min(routeEdges.length - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const edge = edgeById.get(routeEdges[idx].id) ?? routeEdges[idx];
  const s = positions.get(edge.source);
  const t = positions.get(edge.target);
  if (!s || !t) return null;
  const curve = edgeCurve(
    s,
    t,
    center,
    edge.source === "core" || edge.target === "core"
  );
  return quadPoint(curve.a, curve.c, curve.b, localT);
}

/**
 * Derive the pulse route for a real topology event from real edges only.
 * Returns edge ids from the core to the event node (or [] when unmapped).
 */
export function resolveTopologyRoute(
  nodeId: string | null | undefined,
  edges: LayoutEdgeInput[]
): string[] {
  if (!nodeId || nodeId === "core") return [];
  const direct = edges.find(
    (e) => e.source === "core" && e.target === nodeId
  );
  if (direct) return [direct.id];
  const parent = edges.find((e) => e.target === nodeId);
  if (!parent) return [];
  const grand = edges.find(
    (e) => e.source === "core" && e.target === parent.source
  );
  return grand ? [grand.id, parent.id] : [parent.id];
}

// ---------------------------------------------------------------------------
// Viewport transforms + hit testing
// ---------------------------------------------------------------------------

export function screenToWorld(
  sx: number,
  sy: number,
  viewport: Viewport
): { x: number; y: number } {
  return {
    x: (sx - viewport.tx) / viewport.scale,
    y: (sy - viewport.ty) / viewport.scale,
  };
}

export function fitViewport(
  width: number,
  height: number,
  layout: LayoutResult
): Viewport {
  if (width <= 0 || height <= 0 || layout.width <= 0) {
    return { tx: 0, ty: 0, scale: 1 };
  }
  const scale = Math.min(width / layout.width, height / layout.height);
  return {
    tx: (width - layout.width * scale) / 2,
    ty: (height - layout.height * scale) / 2,
    scale,
  };
}

export function findNodeAt(
  wx: number,
  wy: number,
  layout: LayoutResult,
  visible?: Set<string>,
  hitPadding = 5
): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const [id, pos] of layout.positions) {
    if (visible && !visible.has(id)) continue;
    const d = Math.hypot(wx - pos.x, wy - pos.y);
    if (d <= pos.r + hitPadding && d < bestDist) {
      best = id;
      bestDist = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

const glowCache = new Map<string, HTMLCanvasElement>();

/** Pre-rendered radial glow sprite per color (cheap to blit every frame). */
export function getGlowSprite(color: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = glowCache.get(color);
  if (cached) return cached;
  const sprite = document.createElement("canvas");
  const size = 96;
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, colorWithAlpha(color, 0.85));
  grad.addColorStop(0.22, colorWithAlpha(color, 0.38));
  grad.addColorStop(0.5, colorWithAlpha(color, 0.11));
  grad.addColorStop(1, colorWithAlpha(color, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  glowCache.set(color, sprite);
  return sprite;
}

export interface DrawNodeOptions {
  selected?: boolean;
  hovered?: boolean;
  dimmed?: boolean;
  flash?: number; // 0..1 expanding flash ring
  time?: number;
  showLabel?: boolean;
  label?: string;
  radiusBoost?: number;
  emphasis?: number; // 0..1 halo multiplier
}

export function drawGlowNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  options: DrawNodeOptions = {}
): void {
  const {
    selected = false,
    hovered = false,
    dimmed = false,
    flash = 0,
    time = 0,
    showLabel = false,
    label = "",
    radiusBoost = 0,
    emphasis = 0.72,
  } = options;
  const r = radius + radiusBoost;
  const alpha = dimmed ? 0.22 : 1;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Halo (additive for a luminous but restrained glow).
  const sprite = getGlowSprite(color);
  if (sprite) {
    const haloR = r * (3.6 + emphasis * 1.6);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (dimmed ? 0.12 : 0.78) * emphasis;
    ctx.drawImage(sprite, x - haloR, y - haloR, haloR * 2, haloR * 2);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha;
  }

  // Flash ring when a real recorded event arrives.
  if (flash > 0) {
    const ringR = r + 4 + (1 - flash) * 22;
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = colorWithAlpha(color, flash * 0.8);
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Node body.
  const grad = ctx.createRadialGradient(
    x - r * 0.32,
    y - r * 0.32,
    r * 0.1,
    x,
    y,
    r
  );
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.28, colorWithAlpha(color, 0.98));
  grad.addColorStop(1, colorWithAlpha(color, 0.72));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = colorWithAlpha(color, 0.9);
  ctx.stroke();

  // Selection / hover rings.
  if (selected || hovered) {
    ctx.beginPath();
    ctx.arc(x, y, r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = selected
      ? colorWithAlpha(color, 0.95)
      : colorWithAlpha(color, 0.55);
    ctx.lineWidth = selected ? 1.6 : 1.2;
    if (selected) {
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -(time * 0.02) % 8;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (showLabel && label) {
    drawLabel(ctx, x, y + r + 11, truncate(label, 16), color);
  }

  ctx.restore();
}

/** Pill-shaped label with dark backing for legibility over edges. */
export function drawLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  options: { align?: CanvasTextAlign; muted?: boolean; fontSize?: number; maxWidth?: number } = {}
): void {
  if (!text) return;
  const { align = "center", muted = false, fontSize = 10.5 } = options;
  ctx.save();
  ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  // Dark halo keeps labels legible when they overlap edges or other nodes.
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(5, 8, 12, 0.9)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = muted ? "rgba(154,164,181,0.95)" : colorWithAlpha(color, 0.98);
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Small rounded pill used for canvas tooltips. */
export function drawCanvasTooltip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lines: Array<{ text: string; color?: string; bold?: boolean }>,
  bounds: { width: number; height: number }
): void {
  if (lines.length === 0) return;
  ctx.save();
  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  let maxW = 0;
  for (const line of lines) {
    ctx.font = `${line.bold ? 600 : 400} 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    maxW = Math.max(maxW, ctx.measureText(line.text).width);
  }
  const padX = 10;
  const lineH = 16;
  const w = maxW + padX * 2;
  const h = lines.length * lineH + 12;
  let bx = x + 14;
  let by = y + 14;
  if (bx + w > bounds.width - 6) bx = x - w - 14;
  if (by + h > bounds.height - 6) by = y - h - 14;
  bx = Math.max(6, bx);
  by = Math.max(6, by);

  ctx.fillStyle = "rgba(7,10,15,0.94)";
  ctx.strokeStyle = "rgba(34,228,255,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 6);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    ctx.font = `${line.bold ? 600 : 400} 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillStyle = line.color ?? "#dbe4f0";
    ctx.fillText(line.text, bx + padX, by + 13 + i * lineH);
  });
  ctx.restore();
}

/**
 * Draw a graph edge with an optional active glow. Returns curve data for
 * particle interpolation.
 */
export function drawGraphEdge(
  ctx: CanvasRenderingContext2D,
  edge: LayoutEdgeInput,
  positions: Map<string, NodeGeometry>,
  center: { x: number; y: number },
  color: string,
  options: {
    active?: boolean;
    dimmed?: boolean;
    selected?: boolean;
    colorTarget?: string;
    lineWidth?: number;
  } = {}
): void {
  const s = positions.get(edge.source);
  const t = positions.get(edge.target);
  if (!s || !t) return;
  const isCoreEdge = edge.source === "core" || edge.target === "core";
  const curve = edgeCurve(s, t, center, isCoreEdge);
  const { active = false, dimmed = false, selected = false } = options;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(curve.a.x, curve.a.y);
  ctx.quadraticCurveTo(curve.c.x, curve.c.y, curve.b.x, curve.b.y);
  if (dimmed) {
    ctx.strokeStyle = "rgba(148,163,184,0.10)";
    ctx.lineWidth = 0.8;
  } else if (active || selected) {
    if (options.colorTarget) {
      const grad = ctx.createLinearGradient(
        curve.a.x,
        curve.a.y,
        curve.b.x,
        curve.b.y
      );
      grad.addColorStop(0, colorWithAlpha(color, selected ? 0.85 : 0.42));
      grad.addColorStop(1, colorWithAlpha(options.colorTarget, 0.72));
      ctx.strokeStyle = grad;
    } else {
      ctx.strokeStyle = colorWithAlpha(color, 0.7);
    }
    ctx.lineWidth = selected ? 2.2 : options.lineWidth ?? 1.5;
  } else {
    ctx.strokeStyle = colorWithAlpha(color, 0.2);
    ctx.lineWidth = options.lineWidth ?? 1;
  }
  ctx.stroke();
  ctx.restore();
}

export { categoryColor };
