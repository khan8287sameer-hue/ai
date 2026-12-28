"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  geoContains,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoProjection,
} from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import landTopo from "world-atlas/land-110m.json";
import {
  AlertTriangle,
  Crosshair,
  Globe2,
  Info,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  ThreatCategory,
  ThreatEvent,
  ThreatSeverity,
  VizThreats,
  VizWindow,
} from "@/lib/visualizations";
import {
  DEMO_THREAT_CATEGORY_LABELS,
  DEMO_THREATS_NOTE,
  buildDemoThreats,
  windowHours,
} from "@/lib/viz-demo";
import {
  SEVERITY_COLORS,
  THREAT_CATEGORY_COLORS,
  formatCompactNumber,
  formatDateTime,
  relativeTimeFromNow,
  truncate,
} from "@/lib/viz-theme";
import {
  clamp,
  drawCanvasTooltip,
  getGlowSprite,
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
  LiveWatermark,
  LoadingState,
  VizPanel,
  VizPill,
} from "./viz-ui";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Land mask dots (precomputed once from the local Natural Earth 110m file)
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;

interface LandDot {
  lon: number;
  lat: number;
  x: number;
  y: number;
  z: number;
}

let landDotsPromise: Promise<LandDot[]> | null = null;

function loadLandDots(): Promise<LandDot[]> {
  if (landDotsPromise) return landDotsPromise;
  landDotsPromise = new Promise((resolve) => {
    const run = () => {
      try {
        const topo = landTopo as unknown as Topology;
        const collection = topo.objects.land as GeometryCollection;
        const land = feature(topo, collection);
        const dots: LandDot[] = [];
        for (let lat = -58; lat <= 82; lat += 2.2) {
          const rowScale = Math.max(0.28, Math.cos(lat * DEG));
          const lonStep = 2.3 / rowScale;
          const phi = lat * DEG;
          const cosPhi = Math.cos(phi);
          const sinPhi = Math.sin(phi);
          for (let lon = -180; lon < 180; lon += lonStep) {
            if (!geoContains(land, [lon, lat])) continue;
            const lam = lon * DEG;
            dots.push({
              lon,
              lat,
              x: cosPhi * Math.cos(lam),
              y: cosPhi * Math.sin(lam),
              z: sinPhi,
            });
          }
        }
        resolve(dots);
      } catch {
        resolve([]);
      }
    };
    if (
      typeof window !== "undefined" &&
      typeof (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback ===
        "function"
    ) {
      (
        window as unknown as {
          requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback(run, { timeout: 500 });
    } else {
      window.setTimeout(run, 0);
    }
  });
  return landDotsPromise;
}

// Deterministic starfield for the space backdrop (screen-space fractions).
const STARS: Array<{ x: number; y: number; s: number; a: number }> = (() => {
  const out: Array<{ x: number; y: number; s: number; a: number }> = [];
  let seed = 20261228;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 90; i++) {
    out.push({
      x: rand(),
      y: rand(),
      s: rand() > 0.86 ? 1.6 : 1,
      a: 0.12 + rand() * 0.34,
    });
  }
  return out;
})();

const GRATICULE = geoGraticule10();
const ARC_SAMPLES = 40;

function toUnit(lon: number, lat: number): { x: number; y: number; z: number } {
  const phi = lat * DEG;
  const lam = lon * DEG;
  const c = Math.cos(phi);
  return { x: c * Math.cos(lam), y: c * Math.sin(lam), z: Math.sin(phi) };
}

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function severityRank(severity: ThreatSeverity): number {
  return severity === "critical" ? 3 : severity === "high" ? 2 : severity === "medium" ? 1 : 0;
}

function hashUnit(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

function regionSlug(region: string): string {
  return region.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function formatHoursShort(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0)}h`;
  return `${(hours / 24).toFixed(hours < 240 ? 1 : 0)}d`;
}

function regionCentroid(
  events: ThreatEvent[],
  region: string
): { lon: number; lat: number } | null {
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const event of events) {
    if (event.source.region !== region) continue;
    const u = toUnit(event.source.lon, event.source.lat);
    x += u.x;
    y += u.y;
    z += u.z;
    count += 1;
  }
  if (count === 0) return null;
  const len = Math.hypot(x, y, z) || 1;
  return {
    lon: Math.atan2(y / len, x / len) / DEG,
    lat: Math.asin(clamp(z / len, -1, 1)) / DEG,
  };
}

// ---------------------------------------------------------------------------
// Timeline histogram + scrubber (synced with the globe)
// ---------------------------------------------------------------------------

function ThreatTimeline({
  events,
  spanHours,
  cursor,
  selectedEvent,
  onCursorChange,
}: {
  events: ThreatEvent[];
  spanHours: number;
  cursor: number;
  selectedEvent: ThreatEvent | null;
  onCursorChange: (value: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const ageLimit = (spanHours * cursor) / 100;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width < 2 || size.height < 2) return;
    const ctx = configureCanvas(canvas, size.width, size.height);
    if (!ctx) return;
    const W = size.width;
    const H = size.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(6,10,16,0.9)";
    ctx.fillRect(0, 0, W, H);

    const bins = clamp(Math.floor(W / 13), 14, 48);
    const counts = new Array<number>(bins).fill(0);
    for (const event of events) {
      const idx = clamp(
        Math.floor((1 - event.hoursAgo / spanHours) * bins),
        0,
        bins - 1
      );
      counts[idx] += 1;
    }
    const maxCount = Math.max(1, ...counts);
    const binW = W / bins;
    const padTop = 7;
    const padBottom = 5;
    const chartH = H - padTop - padBottom;
    const grad = ctx.createLinearGradient(0, padTop, 0, H - padBottom);
    grad.addColorStop(0, "#a78bfa");
    grad.addColorStop(0.55, "#22e4ff");
    grad.addColorStop(1, "rgba(34,228,255,0.3)");

    for (let i = 0; i < bins; i++) {
      const h = counts[i] > 0 ? Math.max(3, (counts[i] / maxCount) * chartH) : 1.5;
      const binAge = (1 - (i + 0.5) / bins) * spanHours;
      ctx.fillStyle =
        counts[i] === 0
          ? "rgba(148,163,184,0.18)"
          : binAge > ageLimit + 1e-9
            ? "rgba(148,163,184,0.32)"
            : grad;
      const bx = i * binW + 1.5;
      const bw = Math.max(1, binW - 3);
      ctx.beginPath();
      ctx.roundRect(bx, H - padBottom - h, bw, h, [2, 2, 0, 0]);
      ctx.fill();
    }

    const xc = clamp((1 - ageLimit / spanHours) * W, 0.5, W - 0.5);
    // Dim the portion outside the active time cursor.
    ctx.fillStyle = "rgba(3,6,10,0.5)";
    ctx.fillRect(0, 0, xc, H);

    ctx.strokeStyle = "#22e4ff";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(xc, 0);
    ctx.lineTo(xc, H);
    ctx.stroke();
    ctx.fillStyle = "#22e4ff";
    ctx.beginPath();
    ctx.moveTo(xc - 4, 0);
    ctx.lineTo(xc + 4, 0);
    ctx.lineTo(xc, 5);
    ctx.closePath();
    ctx.fill();

    if (selectedEvent) {
      const xs = clamp((1 - selectedEvent.hoursAgo / spanHours) * W, 3, W - 3);
      ctx.strokeStyle = "rgba(255,176,32,0.9)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(xs, 2);
      ctx.lineTo(xs, H - 2);
      ctx.stroke();
      ctx.fillStyle = "#ffb020";
      ctx.beginPath();
      ctx.arc(xs, 9, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [events, spanHours, cursor, selectedEvent, size.width, size.height, ageLimit]);

  const setFromPointer = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = clamp(clientX - rect.left, 0, rect.width);
    const age = (1 - x / rect.width) * spanHours;
    onCursorChange(clamp(Math.round((age / spanHours) * 100), 0, 100));
  };

  return (
    <div className="space-y-2">
      <div
        ref={wrapRef}
        className="relative h-16 w-full overflow-hidden rounded-lg border border-white/[0.07] bg-[#060a10]"
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Threat event density histogram across the selected window, with a time cursor at ${cursor} percent.`}
          data-testid="threat-timeline"
          className="block h-full w-full cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setFromPointer(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) setFromPointer(e.clientX);
          }}
        />
        <span className="pointer-events-none absolute bottom-1 left-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-text-muted">
          ← older
        </span>
        <span className="pointer-events-none absolute bottom-1 right-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-text-muted">
          now
        </span>
      </div>
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
        <label
          htmlFor="threat-time-cursor"
          className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-text-secondary"
        >
          <Crosshair className="h-3 w-3 text-viz-cyan" aria-hidden="true" />
          Time cursor
        </label>
        <input
          id="threat-time-cursor"
          type="range"
          min={0}
          max={100}
          step={1}
          value={cursor}
          onChange={(e) => onCursorChange(Number(e.target.value))}
          data-testid="threat-time-cursor"
          aria-valuetext={`Showing the most recent ${formatHoursShort(ageLimit)} of the window`}
          className="viz-range h-1.5 w-full flex-1 cursor-pointer appearance-none rounded-full bg-white/10"
        />
        <span
          className="shrink-0 text-[11px] tabular-nums text-text-secondary sm:w-[178px] sm:text-right"
          data-testid="threat-cursor-label"
        >
          Most recent {formatHoursShort(ageLimit)}{" "}
          <span className="text-text-muted">of {formatHoursShort(spanHours)}</span>
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Threat Globe
// ---------------------------------------------------------------------------

interface ThreatGlobeProps {
  liveData: VizThreats | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  window: VizWindow;
  previewMode: boolean;
  nowMs: number;
  paused: boolean;
  reducedMotion?: boolean;
  onEnablePreview: () => void;
}

interface GlobeRotation {
  lon: number;
  lat: number;
}

interface MarkerHit {
  id: string;
  x: number;
  y: number;
  r: number;
}

interface Tween {
  fromLon: number;
  fromLat: number;
  toLon: number;
  toLat: number;
  start: number;
  dur: number;
}

const INITIAL_ROTATION: GlobeRotation = { lon: 18, lat: 16 };
const CATEGORY_ORDER: ThreatCategory[] = [
  "ransomware",
  "malware",
  "intrusion",
  "ddos",
  "botnet",
  "phishing",
  "scanning",
];
const SEVERITY_ORDER: ThreatSeverity[] = ["critical", "high", "medium", "low"];

export function ThreatGlobe({
  liveData,
  loading,
  error,
  onRetry,
  window: vizWindow,
  previewMode,
  nowMs,
  paused,
  reducedMotion: reducedMotionProp,
  onEnablePreview,
}: ThreatGlobeProps) {
  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? prefersReduced;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const inView = useInView(wrapRef);

  const [dotsReady, setDotsReady] = useState(false);
  const [hiddenCats, setHiddenCats] = useState<Record<string, boolean>>({});
  const [region, setRegion] = useState<string | null>(null);
  const [cursor, setCursor] = useState(100);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });
  const [viewDirty, setViewDirty] = useState(false);
  const [tweening, setTweening] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);

  // Refs used by the imperative draw loop.
  const dotsRef = useRef<LandDot[]>([]);
  const rotRef = useRef<GlobeRotation>({ ...INITIAL_ROTATION });
  const zoomRef = useRef(1);
  const tweenRef = useRef<Tween | null>(null);
  const markersRef = useRef<MarkerHit[]>([]);
  const animatingRef = useRef(false);
  const lastInteractRef = useRef(0);
  const lastFrameRef = useRef(0);
  const drawRef = useRef<(now: number, animate: boolean) => void>(() => {});
  const dragRef = useRef<{
    startX: number;
    startY: number;
    lon: number;
    lat: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLandDots().then((dots) => {
      if (cancelled) return;
      dotsRef.current = dots;
      setDotsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Dataset selection (never mixed) ------------------------------------
  const demoEvents = useMemo<ThreatEvent[]>(
    () => (previewMode && nowMs > 0 ? buildDemoThreats(nowMs) : []),
    [previewMode, nowMs]
  );
  const liveEvents = useMemo<ThreatEvent[]>(
    () => (liveData?.available ? liveData.verified_events : []),
    [liveData]
  );
  const isDemo = previewMode;
  const rawEvents = isDemo ? demoEvents : liveEvents;
  const unavailableLive = !isDemo && liveData !== null && !liveData.available;

  const baseWindowHours = windowHours(vizWindow);
  const maxAgeHours = rawEvents.reduce((max, e) => Math.max(max, e.hoursAgo), 0);
  const spanHours = Number.isFinite(baseWindowHours)
    ? baseWindowHours
    : Math.max(12, Math.ceil(maxAgeHours || 24));

  const windowEvents = useMemo(
    () =>
      rawEvents
        .filter((e) => e.hoursAgo <= spanHours + 1e-6)
        .sort((a, b) => a.hoursAgo - b.hoursAgo),
    [rawEvents, spanHours]
  );

  const ageLimit = (spanHours * cursor) / 100;

  const filtered = useMemo(
    () =>
      windowEvents.filter(
        (e) =>
          !hiddenCats[e.category] &&
          (!region || e.source.region === region) &&
          e.hoursAgo <= ageLimit + 1e-6
      ),
    [windowEvents, hiddenCats, region, ageLimit]
  );

  // Newest first for lists / tooltips.
  const filteredNewestFirst = useMemo(
    () => [...filtered].sort((a, b) => a.hoursAgo - b.hoursAgo),
    [filtered]
  );

  const categoryCounts = useMemo(() => {
    const map = new Map<ThreatCategory, number>();
    for (const e of windowEvents) map.set(e.category, (map.get(e.category) ?? 0) + 1);
    return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => ({
      id: c,
      count: map.get(c) ?? 0,
    }));
  }, [windowEvents]);

  const regionCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of windowEvents) {
      map.set(e.source.region, (map.get(e.source.region) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [windowEvents]);

  const severityCounts = useMemo(() => {
    const counts: Record<ThreatSeverity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    };
    for (const e of windowEvents) {
      if (hiddenCats[e.category]) continue;
      if (region && e.source.region !== region) continue;
      counts[e.severity] += 1;
    }
    return counts;
  }, [windowEvents, hiddenCats, region]);

  const selectedEvent = useMemo(
    () => rawEvents.find((e) => e.id === selectedId) ?? null,
    [rawEvents, selectedId]
  );

  // Reset interactive filters when the window / data source context changes
  // (derived-state adjustment pattern; persists across re-renders).
  const contextKey = `${isDemo ? "demo" : "live"}:${vizWindow}`;
  const [prevContext, setPrevContext] = useState(contextKey);
  if (prevContext !== contextKey) {
    setPrevContext(contextKey);
    setHiddenCats({});
    setRegion(null);
    setCursor(100);
    setSelectedId(null);
    setHoverId(null);
    setShowAllEvents(false);
  }

  // ---- Tween / focus helpers ----------------------------------------------
  const tweenTo = useCallback(
    (lon: number, lat: number) => {
      const from = rotRef.current;
      const toLon = normalizeLon(lon);
      const toLat = clamp(lat, -78, 78);
      if (reducedMotion || paused || !inView) {
        rotRef.current = { lon: toLon, lat: toLat };
        tweenRef.current = null;
        setTweening(false);
        if (!animatingRef.current) drawRef.current(performance.now(), false);
        return;
      }
      let delta = toLon - from.lon;
      delta = ((delta + 540) % 360) - 180;
      tweenRef.current = {
        fromLon: from.lon,
        fromLat: from.lat,
        toLon: from.lon + delta,
        toLat,
        start: performance.now(),
        dur: 700,
      };
      setTweening(true);
    },
    [reducedMotion, paused, inView]
  );

  // If the mode flips to paused / reduced motion mid-tween, snap to target.
  useEffect(() => {
    if ((paused || reducedMotion) && tweenRef.current) {
      const t = tweenRef.current;
      rotRef.current = { lon: normalizeLon(t.toLon), lat: t.toLat };
      tweenRef.current = null;
      setTweening(false);
      drawRef.current(performance.now(), false);
    }
  }, [paused, reducedMotion]);

  // ---- Animation gate ------------------------------------------------------
  const animateAllowed = inView && !paused && !reducedMotion && dotsReady;
  const animating = animateAllowed && (filtered.length > 0 || tweening);

  // Clear hover/selection when filters hide the referenced records.
  const effectiveSelected =
    selectedEvent && !hiddenCats[selectedEvent.category] ? selectedEvent : null;

  // ---- Draw frame ----------------------------------------------------------
  // Executed only from effects / rAF / handlers, never during render.
  const drawFrame = (now: number, animate: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || size.width < 2 || size.height < 2) return;
    const ctx = configureCanvas(canvas, size.width, size.height);
    if (!ctx) return;
    const W = size.width;
    const H = size.height;

    // Tween update (works even when no events exist, e.g. focusing a region).
    const tween = tweenRef.current;
    if (tween && animate) {
      const p = clamp((now - tween.start) / tween.dur, 0, 1);
      const e = 1 - Math.pow(1 - p, 3);
      rotRef.current = {
        lon: normalizeLon(tween.fromLon + (tween.toLon - tween.fromLon) * e),
        lat: tween.fromLat + (tween.toLat - tween.fromLat) * e,
      };
      if (p >= 1) {
        rotRef.current = { lon: normalizeLon(tween.toLon), lat: tween.toLat };
        tweenRef.current = null;
        setTweening(false);
      }
    } else if (tween && !animate) {
      rotRef.current = { lon: normalizeLon(tween.toLon), lat: tween.toLat };
      tweenRef.current = null;
    }

    const r = rotRef.current;
    // Ambient auto-rotate only when events are rendered, no drill-down region
    // is active, and the user has not interacted recently.
    const dt = lastFrameRef.current ? Math.min(64, now - lastFrameRef.current) : 16;
    lastFrameRef.current = now;
    if (
      animate &&
      !dragRef.current &&
      !tweenRef.current &&
      !region &&
      filtered.length > 0 &&
      now - lastInteractRef.current > 2800
    ) {
      rotRef.current = {
        lon: normalizeLon(r.lon + dt * 0.0021),
        lat: r.lat,
      };
    }
    const activeRot = rotRef.current;

    // Background: deep space radial gradient + deterministic stars.
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.72);
    bg.addColorStop(0, isDemo ? "#0c1424" : "#08131f");
    bg.addColorStop(0.55, "#050a12");
    bg.addColorStop(1, "#020408");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    for (const star of STARS) {
      ctx.fillStyle = `rgba(191, 219, 254, ${star.a})`;
      ctx.fillRect(star.x * W, star.y * H, star.s, star.s);
    }

    const cx = W / 2;
    const cy = H / 2;
    const baseR = Math.max(40, Math.min(W, H) * 0.43);
    const R = baseR * zoomRef.current;

    // Outer atmosphere glow.
    const atmo = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.2);
    atmo.addColorStop(0, "rgba(34, 228, 255, 0.22)");
    atmo.addColorStop(0.45, "rgba(34, 228, 255, 0.08)");
    atmo.addColorStop(1, "rgba(34, 228, 255, 0)");
    ctx.fillStyle = atmo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Ocean sphere.
    const ocean = ctx.createRadialGradient(
      cx - R * 0.34,
      cy - R * 0.38,
      R * 0.08,
      cx,
      cy,
      R
    );
    ocean.addColorStop(0, "#173c5c");
    ocean.addColorStop(0.4, "#0d2640");
    ocean.addColorStop(0.78, "#071627");
    ocean.addColorStop(1, "#030a14");
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = ocean;
    ctx.fill();

    const projection: GeoProjection = geoOrthographic()
      .translate([cx, cy])
      .scale(R)
      .rotate([-activeRot.lon, -activeRot.lat])
      .clipAngle(90)
      .precision(0.4);

    // Graticule (clipped to the visible hemisphere via the projection stream).
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.beginPath();
    geoPath(projection, ctx)(GRATICULE);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.10)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();

    // Dotted land mask, bucketed by depth for cheap batched drawing.
    const center = toUnit(activeRot.lon, activeRot.lat);
    const dots = dotsRef.current;
    if (dots.length > 0) {
      const buckets: Array<{ min: number; max: number; style: string; size: number }> = [
        { min: 0.52, max: 1.01, style: "rgba(125, 232, 255, 0.82)", size: 1.45 },
        { min: 0.22, max: 0.52, style: "rgba(56, 189, 248, 0.56)", size: 1.25 },
        { min: 0.015, max: 0.22, style: "rgba(56, 189, 248, 0.28)", size: 1.05 },
      ];
      for (const bucket of buckets) {
        ctx.fillStyle = bucket.style;
        const half = bucket.size / 2;
        for (let i = 0; i < dots.length; i++) {
          const d = dots[i];
          const dot = d.x * center.x + d.y * center.y + d.z * center.z;
          if (dot <= bucket.min || dot > bucket.max) continue;
          const p = projection([d.lon, d.lat]);
          if (!p) continue;
          ctx.fillRect(p[0] - half, p[1] - half, bucket.size, bucket.size);
        }
      }
    }

    // Rim highlight.
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(103, 232, 249, 0.42)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R + 3.5, -Math.PI * 0.9, -Math.PI * 0.25);
    ctx.strokeStyle = "rgba(34, 228, 255, 0.28)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Small HUD readout on the globe.
    ctx.save();
    ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const lonLabel = `${Math.abs(activeRot.lon).toFixed(1)}°${activeRot.lon >= 0 ? "E" : "W"}`;
    const latLabel = `${Math.abs(activeRot.lat).toFixed(1)}°${activeRot.lat >= 0 ? "N" : "S"}`;
    ctx.fillText(`CENTER ${lonLabel} · ${latLabel}`, 12, H - 12);
    ctx.restore();

    // ---- Threat overlays (only filtered demo or verified live events) ------
    const markers: MarkerHit[] = [];
    if (filtered.length > 0) {
      const sortedBySeverity = [...filtered].sort(
        (a, b) => severityRank(a.severity) - severityRank(b.severity)
      );
      const maxArcs = 56;
      let arcsDrawn = 0;

      // 1) Arcs + traveling pulses.
      for (const ev of sortedBySeverity) {
        if (!ev.target) continue;
        if (arcsDrawn >= maxArcs) break;
        const su = toUnit(ev.source.lon, ev.source.lat);
        const srcDot = su.x * center.x + su.y * center.y + su.z * center.z;
        if (srcDot <= 0.03) continue;
        arcsDrawn += 1;

        const catColor = THREAT_CATEGORY_COLORS[ev.category] ?? "#22e4ff";
        const isSelected = effectiveSelected?.id === ev.id;
        const isHovered = hoverId === ev.id;
        const dimmed = effectiveSelected !== null && !isSelected;
        const interp = geoInterpolate(
          [ev.source.lon, ev.source.lat],
          [ev.target.lon, ev.target.lat]
        );
        const pts: Array<{ x: number; y: number; vis: boolean }> = [];
        for (let k = 0; k < ARC_SAMPLES; k++) {
          const [lo, la] = interp(k / (ARC_SAMPLES - 1));
          const uv = toUnit(lo, la);
          const dot = uv.x * center.x + uv.y * center.y + uv.z * center.z;
          const p = projection([lo, la]);
          pts.push({ x: p ? p[0] : 0, y: p ? p[1] : 0, vis: dot > 0.01 && p !== null });
        }

        const sev = severityRank(ev.severity);
        const baseWidth = 1.05 + sev * 0.26 + (isSelected ? 0.9 : 0);
        const alpha = selectedId
          ? isSelected
            ? 0.95
            : isHovered
              ? 0.55
              : 0.13
          : isHovered
            ? 0.86
            : 0.46;

        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.lineCap = "round";
        let runStart = -1;
        for (let k = 0; k <= ARC_SAMPLES; k++) {
          const vis = k < ARC_SAMPLES && pts[k].vis;
          if (vis && runStart === -1) runStart = k;
          if (!vis && runStart !== -1) {
            if (k - 1 > runStart) {
              // Glow underlay.
              ctx.beginPath();
              ctx.moveTo(pts[runStart].x, pts[runStart].y);
              for (let j = runStart + 1; j < k; j++) ctx.lineTo(pts[j].x, pts[j].y);
              ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.12})`;
              ctx.lineWidth = baseWidth + 6;
              ctx.stroke();
              // Core stroke.
              ctx.beginPath();
              ctx.moveTo(pts[runStart].x, pts[runStart].y);
              for (let j = runStart + 1; j < k; j++) ctx.lineTo(pts[j].x, pts[j].y);
              ctx.strokeStyle = catColor;
              ctx.globalAlpha = alpha;
              ctx.lineWidth = baseWidth;
              ctx.stroke();
              ctx.globalAlpha = 1;
            }
            runStart = -1;
          }
        }

        // Traveling pulse on the arc (only while animating).
        if (animate && !dimmed) {
          const phase = (now * 0.00011 * (1 + (ev.id.length % 3) * 0.12) + hashUnit(ev.id)) % 1;
          const idx = Math.floor(phase * (ARC_SAMPLES - 1));
          const pt = pts[idx];
          if (pt && pt.vis) {
            const sprite = getGlowSprite(catColor);
            ctx.globalAlpha = 0.9;
            if (sprite) ctx.drawImage(sprite, pt.x - 11, pt.y - 11, 22, 22);
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 1.9 + (isSelected ? 0.7 : 0), 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 2) Source markers.
      ctx.save();
      for (const ev of sortedBySeverity) {
        const su = toUnit(ev.source.lon, ev.source.lat);
        const srcDot = su.x * center.x + su.y * center.y + su.z * center.z;
        if (srcDot <= 0.025) continue;
        const p = projection([ev.source.lon, ev.source.lat]);
        if (!p) continue;
        const sx = p[0];
        const sy = p[1];
        const sev = severityRank(ev.severity);
        const catColor = THREAT_CATEGORY_COLORS[ev.category] ?? "#22e4ff";
        const sevColor = SEVERITY_COLORS[ev.severity] ?? "#22e4ff";
        const isSelected = effectiveSelected?.id === ev.id;
        const isHovered = hoverId === ev.id;
        const dimmed = effectiveSelected !== null && !isSelected;
        const markerR =
          [3.1, 3.9, 4.8, 5.9][sev] * (0.92 + 0.14 * Math.min(zoomRef.current, 2.4));

        // Expand pulse for high/critical markers while animating.
        if (animate && sev >= 2 && !dimmed) {
          const phase = (now * 0.00075 + hashUnit(ev.id + "p")) % 1;
          ctx.beginPath();
          ctx.arc(sx, sy, markerR + 3 + phase * 15, 0, Math.PI * 2);
          ctx.strokeStyle = catColor;
          ctx.globalAlpha = (1 - phase) * 0.55;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Glow halo.
        ctx.globalAlpha = dimmed ? 0.16 : 0.62;
        ctx.globalCompositeOperation = "lighter";
        const sprite = getGlowSprite(catColor);
        const haloR = markerR * (isSelected || isHovered ? 5.4 : 4.2);
        if (sprite) ctx.drawImage(sprite, sx - haloR, sy - haloR, haloR * 2, haloR * 2);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = dimmed ? 0.3 : 1;

        // Core marker.
        ctx.beginPath();
        ctx.arc(sx, sy, markerR, 0, Math.PI * 2);
        ctx.fillStyle = catColor;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = sevColor;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx, sy, markerR * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fill();

        // Selection / hover rings.
        if (isSelected || isHovered) {
          ctx.beginPath();
          ctx.arc(sx, sy, markerR + 5.5, 0, Math.PI * 2);
          ctx.strokeStyle = isSelected ? "#ffffff" : catColor;
          ctx.lineWidth = isSelected ? 1.6 : 1.1;
          if (isSelected) {
            ctx.setLineDash([4, 4]);
            ctx.lineDashOffset = -(now * 0.02) % 8;
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.globalAlpha = 1;

        markers.push({
          id: ev.id,
          x: sx,
          y: sy,
          r: markerR + 7,
        });

        // Selected pill label.
        if (isSelected) {
          ctx.save();
          const title = truncate(ev.title, 34);
          ctx.font =
            "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
          const textW = ctx.measureText(title).width;
          const pw = textW + 20;
          const ph = 24;
          const px = clamp(sx - pw / 2, 8, W - pw - 8);
          const py = sy - markerR - ph - 14 < 8 ? sy + markerR + 12 : sy - markerR - ph - 12;
          ctx.fillStyle = "rgba(5, 9, 14, 0.92)";
          ctx.strokeStyle = catColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#f1f5f9";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(title, px + 10, py + ph / 2 + 0.5);
          ctx.restore();
        }
      }
      ctx.restore();
    }
    markersRef.current = markers;

    // ---- Screen-space tooltip ----------------------------------------------
    const hovered = hoverId ? filtered.find((e) => e.id === hoverId) ?? null : null;
    if (hovered && !dragRef.current) {
      const catColor = THREAT_CATEGORY_COLORS[hovered.category] ?? "#22e4ff";
      const lines = [
        { text: truncate(hovered.title, 38), color: catColor, bold: true },
        {
          text: `${hovered.severity.toUpperCase()} · ${hovered.category} · ${
            hovered.demo ? "synthetic preview" : "verified live"
          }`,
          color: SEVERITY_COLORS[hovered.severity] ?? "#dbe4f0",
        },
        {
          text: truncate(
            `${hovered.source.label}, ${hovered.source.country}${
              hovered.target
                ? ` → ${hovered.target.label}, ${hovered.target.country}`
                : ""
            }`,
            54
          ),
          color: "#dbe4f0",
        },
        {
          text: `${formatCompactNumber(hovered.count)} signals · ${relativeTimeFromNow(
            hovered.timestamp
          )} · click to inspect`,
          color: "#9aa4b5",
        },
      ];
      drawCanvasTooltip(ctx, hoverPos.x, hoverPos.y, lines, {
        width: W,
        height: H,
      });
    }
  };

  // Publish the latest draw closure + animation flag after render.
  useEffect(() => {
    animatingRef.current = animating;
    drawRef.current = drawFrame;
    if (!animating) drawFrame(performance.now(), false);
  });

  // ---- rAF loop + static redraw -------------------------------------------
  useEffect(() => {
    if (!animating) {
      lastFrameRef.current = 0;
      return;
    }
    let raf = 0;
    lastFrameRef.current = 0;
    const loop = (now: number) => {
      if (!animatingRef.current) return;
      drawRef.current(now, true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  // ---- Zoom helpers --------------------------------------------------------
  const zoomTo = useCallback((next: number) => {
    zoomRef.current = clamp(next, 1, 2.8);
    setViewDirty(true);
    lastInteractRef.current = performance.now();
    if (!animatingRef.current) drawRef.current(performance.now(), false);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current = clamp(
        zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1),
        1,
        2.8
      );
      setViewDirty(true);
      lastInteractRef.current = performance.now();
      if (!animatingRef.current) drawRef.current(performance.now(), false);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const resetView = useCallback(() => {
    tweenRef.current = null;
    setTweening(false);
    rotRef.current = { ...INITIAL_ROTATION };
    zoomRef.current = 1;
    setViewDirty(false);
    lastInteractRef.current = performance.now();
    if (!animatingRef.current) drawRef.current(performance.now(), false);
  }, []);

  // ---- Selection -----------------------------------------------------------
  const selectEvent = useCallback(
    (event: ThreatEvent) => {
      setSelectedId(event.id);
      if (hiddenCats[event.category]) {
        setHiddenCats((prev) => ({ ...prev, [event.category]: false }));
      }
      const neededCursor = clamp(
        Math.ceil((event.hoursAgo / spanHours) * 100),
        0,
        100
      );
      setCursor((c) => Math.max(c, neededCursor));
      // Rotate to the source when it is on the far side of the globe.
      const rot = rotRef.current;
      const c = toUnit(rot.lon, rot.lat);
      const s = toUnit(event.source.lon, event.source.lat);
      if (c.x * s.x + c.y * s.y + c.z * s.z < 0.28) {
        tweenTo(event.source.lon, event.source.lat);
      }
      lastInteractRef.current = performance.now();
    },
    [hiddenCats, spanHours, tweenTo]
  );

  const toggleCategory = (cat: ThreatCategory) => {
    setHiddenCats((prev) => ({ ...prev, [cat]: !prev[cat] }));
    if (selectedEvent && selectedEvent.category === cat) {
      setSelectedId(null);
    }
    if (hoverId) setHoverId(null);
  };

  const toggleRegion = (name: string | null) => {
    setRegion((prev) => {
      const next = prev === name ? null : name;
      if (next) {
        const centroid = regionCentroid(windowEvents, next);
        if (centroid) tweenTo(centroid.lon, centroid.lat);
        setViewDirty(true);
      }
      return next;
    });
    setHoverId(null);
    lastInteractRef.current = performance.now();
  };

  // ---- Pointer + keyboard (globe) -----------------------------------------
  const markerAt = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: string | null = null;
    let bestD = Infinity;
    for (let i = markersRef.current.length - 1; i >= 0; i--) {
      const m = markersRef.current[i];
      const d = Math.hypot(x - m.x, y - m.y);
      if (d <= m.r && d < bestD) {
        best = m.id;
        bestD = d;
      }
    }
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rot = rotRef.current;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      lon: rot.lon,
      lat: rot.lat,
      moved: false,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    lastInteractRef.current = performance.now();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    lastInteractRef.current = performance.now();

    if (drag) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 3) {
        drag.moved = true;
        tweenRef.current = null;
        setTweening(false);
      }
      if (drag.moved) {
        const k = 0.27 / clamp(zoomRef.current, 1, 1.9);
        rotRef.current = {
          lon: normalizeLon(drag.lon - dx * k),
          lat: clamp(drag.lat + dy * k, -78, 78),
        };
        if (canvas) canvas.style.cursor = "grabbing";
        if (!animatingRef.current) drawRef.current(performance.now(), false);
        if (!viewDirty) setViewDirty(true);
      }
      return;
    }

    const hit = markerAt(e.clientX, e.clientY);
    if (hit !== hoverId) setHoverId(hit);
    if (hit) {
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
      const hit = markerAt(e.clientX, e.clientY);
      if (hit) {
        const ev = filtered.find((x) => x.id === hit);
        if (ev) selectEvent(ev);
      } else {
        setSelectedId(null);
      }
    }
    if (canvasRef.current) {
      canvasRef.current.style.cursor = markerAt(e.clientX, e.clientY)
        ? "pointer"
        : "grab";
    }
  };

  const handlePointerLeave = () => {
    if (!dragRef.current) setHoverId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const step = 7;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomTo(zoomRef.current * 1.15);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomTo(zoomRef.current / 1.15);
    } else if (e.key === "0") {
      e.preventDefault();
      resetView();
    } else if (e.key === "Escape") {
      setSelectedId(null);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const rot = rotRef.current;
      rotRef.current = {
        ...rot,
        lon: normalizeLon(rot.lon + (e.key === "ArrowLeft" ? -step : step)),
      };
      setViewDirty(true);
      lastInteractRef.current = performance.now();
      if (!animatingRef.current) drawRef.current(performance.now(), false);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const rot = rotRef.current;
      rotRef.current = {
        ...rot,
        lat: clamp(rot.lat + (e.key === "ArrowUp" ? step : -step), -78, 78),
      };
      setViewDirty(true);
      lastInteractRef.current = performance.now();
      if (!animatingRef.current) drawRef.current(performance.now(), false);
    }
  };

  // ---- Derived display values ---------------------------------------------
  const dataReady = isDemo ? nowMs > 0 : liveData !== null;
  const sourceLabel = isDemo
    ? "Illustrative preview dataset (synthetic)"
    : "Live local database";
  const lastUpdated = isDemo
    ? nowMs > 0
      ? new Date(nowMs).toISOString()
      : null
    : liveData?.generated_at ?? null;
  const maxSev = Math.max(1, ...SEVERITY_ORDER.map((s) => severityCounts[s]));
  const visibleEvents = showAllEvents
    ? filteredNewestFirst
    : filteredNewestFirst.slice(0, 60);

  return (
    <VizPanel
      id="threat-globe"
      eyebrow="03 · Threat Geography"
      title="Global Threat Globe"
      subtitle={
        isDemo
          ? "Orthographic dotted-land globe with animated great-circle arcs, glowing event markers, region drill-down and a time-synced density timeline. The dataset is synthetic preview data."
          : "Geographic threat view driven strictly by verified geo-located telemetry. The local elevyn.log workspace does not collect network or threat-feed telemetry, so live mode stays empty until a verified source is connected."
      }
      icon={<Globe2 className="h-4.5 w-4.5" aria-hidden="true" />}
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
            <VizPill tone="live">Live endpoint</VizPill>
            <VizPill tone={unavailableLive ? "orange" : "cyan"}>
              {unavailableLive ? "No verified events" : `${filtered.length} verified events`}
            </VizPill>
          </>
        )
      }
      footer={
        isDemo ? (
          DEMO_THREATS_NOTE
        ) : (
          <>
            Live mode only plots events returned in <code>verified_events</code>{" "}
            by <code>/api/visualizations/threats</code>. Nothing is geo-located,
            inferred or synthesised client-side.
          </>
        )
      }
    >
      {!isDemo && loading && !liveData ? (
        <LoadingState label="Checking verified threat telemetry…" />
      ) : !isDemo && error && !liveData ? (
        <ErrorState
          title="Threat feed unavailable"
          message={error}
          onRetry={onRetry}
          testId="threat-error"
        />
      ) : (
        <div className="space-y-3">
          {/* Drill-down chips */}
          {windowEvents.length > 0 && (
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Drill down by source region"
                data-testid="threat-region-chips"
              >
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                  Region
                </span>
                <button
                  type="button"
                  onClick={() => toggleRegion(null)}
                  aria-pressed={region === null}
                  data-testid="threat-region-global"
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    region === null
                      ? "border-viz-cyan/50 bg-viz-cyan/15 text-viz-cyan"
                      : "border-white/10 bg-white/[0.03] text-text-secondary hover:text-text-primary"
                  )}
                >
                  Global
                </button>
                {regionCounts.map((r) => {
                  const active = region === r.name;
                  return (
                    <button
                      key={r.name}
                      type="button"
                      onClick={() => toggleRegion(r.name)}
                      aria-pressed={active}
                      data-testid={`threat-region-${regionSlug(r.name)}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        active
                          ? "border-viz-cyan/50 bg-viz-cyan/15 text-viz-cyan"
                          : "border-white/10 bg-white/[0.03] text-text-secondary hover:text-text-primary"
                      )}
                    >
                      {r.name}
                      <span className="tabular-nums opacity-70">{r.count}</span>
                    </button>
                  );
                })}
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-text-muted">
                {filtered.length} of {windowEvents.length} events visible
              </span>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
            {/* Globe stage + timeline */}
            <div className="min-w-0">
              <div
                ref={wrapRef}
                className="relative h-[360px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#03060a] sm:h-[440px] xl:h-[540px]"
                data-testid="threat-stage"
              >
                {isDemo ? (
                  <DemoWatermark text="ILLUSTRATIVE PREVIEW · SYNTHETIC THREAT EVENTS" />
                ) : (
                  <LiveWatermark>
                    {unavailableLive
                      ? "Live · awaiting verified telemetry"
                      : "Live · verified geo telemetry"}
                  </LiveWatermark>
                )}

                <canvas
                  ref={canvasRef}
                  tabIndex={0}
                  role="img"
                  aria-label={`Orthographic threat globe centered at ${INITIAL_ROTATION.lon} degrees east, ${INITIAL_ROTATION.lat} degrees north, showing ${filtered.length} threat events. Drag to rotate, scroll or plus and minus to zoom, arrow keys rotate, 0 resets, Escape deselects.`}
                  data-testid="threat-canvas"
                  className="block h-full w-full cursor-grab touch-none select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-viz-cyan"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onPointerLeave={handlePointerLeave}
                  onKeyDown={handleKeyDown}
                />

                <CanvasZoomControls
                  onZoomIn={() => zoomTo(zoomRef.current * 1.18)}
                  onZoomOut={() => zoomTo(zoomRef.current / 1.18)}
                  onReset={resetView}
                  canReset={viewDirty}
                  testIdPrefix="threat"
                />

                {/* Legend overlay bottom-right (desktop) */}
                {filtered.length > 0 && (
                  <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden max-w-[260px] flex-col gap-1 rounded-md border border-white/[0.07] bg-black/65 px-2.5 py-2 text-[10px] text-text-secondary backdrop-blur-sm sm:flex">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-viz-orange" />
                      Marker = source location · color = category
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="h-0.5 w-4 rounded-full bg-gradient-to-r from-viz-cyan to-white" />
                      Arc = source → target · brightness = severity
                    </span>
                  </div>
                )}

                {/* Honest empty state for live mode */}
                {unavailableLive && (
                  <div
                    className="absolute inset-0 z-20 flex items-center justify-center bg-[#03060a]/55 p-4 backdrop-blur-[2px]"
                    data-testid="threat-empty-overlay"
                  >
                    <div className="max-w-md rounded-xl border border-viz-cyan/25 bg-[#070c13]/95 p-5 text-center shadow-2xl">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan">
                        <Globe2 className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="mt-3 text-base font-semibold text-text-primary">
                        No verified geo telemetry
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
                        {liveData?.message ||
                          "No verified threat source is connected to this local workspace."}
                      </p>
                      <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
                        The globe never fabricates live attacks. You can load a
                        clearly-labelled synthetic dataset to preview the
                        interactions.
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={onEnablePreview}
                          data-testid="threat-enable-preview"
                          className="inline-flex items-center gap-1.5 rounded-md border border-viz-orange/45 bg-viz-orange/10 px-3 py-1.5 text-xs font-medium text-viz-orange transition-colors hover:bg-viz-orange/20"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Preview illustrative dataset
                        </button>
                        <button
                          type="button"
                          onClick={onRetry}
                          className="rounded-md border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
                        >
                          Re-check endpoint
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* No events due to filters / cursor */}
                {!unavailableLive && dataReady && filtered.length === 0 && (
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-14 z-10 mx-auto max-w-sm px-4"
                    data-testid="threat-filter-empty"
                  >
                    <div className="rounded-lg border border-white/10 bg-black/70 px-3 py-2 text-center text-[11px] leading-relaxed text-text-secondary backdrop-blur-sm">
                      {windowEvents.length === 0
                        ? "No events in this window."
                        : "No events match the active category, region and time-cursor filters."}
                    </div>
                  </div>
                )}

                {isDemo && !dotsReady && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#03060a]/60 text-[11px] text-text-secondary">
                    Calibrating globe projection…
                  </div>
                )}
              </div>

              {/* Timeline scrubber */}
              {(windowEvents.length > 0 || cursor !== 100) && (
                <div className="mt-3">
                  <ThreatTimeline
                    events={windowEvents}
                    spanHours={spanHours}
                    cursor={cursor}
                    selectedEvent={effectiveSelected}
                    onCursorChange={setCursor}
                  />
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  Drag to rotate · scroll or +/− to zoom · click a marker or event to inspect
                </span>
                <span className="tabular-nums">
                  {filtered.length} plotted · {region ? `${region} focus` : "global view"} ·{" "}
                  {sourceLabel}
                </span>
                {lastUpdated && (
                  <span className="tabular-nums">Updated {formatDateTime(lastUpdated)}</span>
                )}
              </div>
            </div>

            {/* Inspector column */}
            <aside className="flex min-w-0 flex-col gap-3">
              <div
                className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                data-testid="threat-detail"
              >
                {effectiveSelected ? (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                          Selected event
                        </p>
                        <h3 className="mt-0.5 text-sm font-semibold text-text-primary">
                          {effectiveSelected.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:text-text-primary"
                        aria-label="Clear selected event"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{
                          color: SEVERITY_COLORS[effectiveSelected.severity],
                          backgroundColor: "rgba(255,255,255,0.04)",
                          border: `1px solid ${SEVERITY_COLORS[effectiveSelected.severity]}55`,
                        }}
                      >
                        {effectiveSelected.severity}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{
                          color:
                            THREAT_CATEGORY_COLORS[effectiveSelected.category] ??
                            "#22e4ff",
                          backgroundColor: "rgba(255,255,255,0.04)",
                        }}
                      >
                        {effectiveSelected.category}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                          effectiveSelected.demo
                            ? "bg-viz-orange/10 text-viz-orange"
                            : "bg-neon-green/10 text-neon-green"
                        )}
                      >
                        {effectiveSelected.demo ? "Synthetic preview" : "Verified live"}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-text-secondary">
                      {effectiveSelected.description}
                    </p>
                    <dl>
                      <DetailRow label="Source">
                        {effectiveSelected.source.label},{" "}
                        {effectiveSelected.source.country}
                      </DetailRow>
                      <DetailRow label="Region">
                        {effectiveSelected.source.region}
                      </DetailRow>
                      {effectiveSelected.target && (
                        <DetailRow label="Target">
                          {effectiveSelected.target.label},{" "}
                          {effectiveSelected.target.country}
                        </DetailRow>
                      )}
                      <DetailRow label="Coordinates" mono>
                        {effectiveSelected.source.lat.toFixed(2)}°,{" "}
                        {effectiveSelected.source.lon.toFixed(2)}°
                      </DetailRow>
                      <DetailRow label="Signals">
                        {formatCompactNumber(effectiveSelected.count)}
                      </DetailRow>
                      <DetailRow label="Timestamp">
                        {formatDateTime(effectiveSelected.timestamp)}
                      </DetailRow>
                    </dl>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                      Event inspector
                    </p>
                    <p className="text-sm font-medium text-text-primary">
                      {filtered.length > 0
                        ? "Select a marker to inspect"
                        : "No events to inspect"}
                    </p>
                    <p className="text-[11px] leading-relaxed text-text-secondary">
                      Click a glowing marker on the globe, a bar in the timeline,
                      or an item in the event feed. Details show only the event
                      payload — demo events are explicitly marked synthetic.
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Visible
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-cyan">
                          {filtered.length}
                        </p>
                      </div>
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Sources
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-purple">
                          {new Set(filtered.map((e) => e.source.label)).size}
                        </p>
                      </div>
                      <div className="rounded-md border border-white/[0.06] bg-black/20 px-2 py-2">
                        <p className="text-[10px] uppercase tracking-wider text-text-muted">
                          Regions
                        </p>
                        <p className="text-base font-semibold tabular-nums text-viz-orange">
                          {new Set(filtered.map((e) => e.source.region)).size}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {unavailableLive ? (
                <div
                  className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                  data-testid="threat-live-status"
                >
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-viz-cyan">
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    What live mode checks
                  </p>
                  <dl className="mt-1.5">
                    <DetailRow label="Endpoint">
                      /api/visualizations/threats
                    </DetailRow>
                    <DetailRow label="Available">
                      {liveData?.available ? "yes" : "no"}
                    </DetailRow>
                    <DetailRow label="Verified sources">
                      {liveData && liveData.sources.length > 0
                        ? liveData.sources.join(", ")
                        : "none connected"}
                    </DetailRow>
                    <DetailRow label="Verified events">
                      {liveData?.event_total ?? 0}
                    </DetailRow>
                  </dl>
                  <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">
                    elevyn.log is a local-first AI workspace. It does not ingest
                    firewall, IDS or GeoIP feeds, so no attack geography can be
                    verified. Nothing is invented to fill the gap.
                  </p>
                </div>
              ) : (
                windowEvents.length > 0 && (
                  <>
                    {/* Category legend */}
                    <div
                      className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                      data-testid="threat-category-legend"
                    >
                      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                        Threat categories · click to toggle
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {categoryCounts.map((cat) => {
                          const color =
                            THREAT_CATEGORY_COLORS[cat.id] ?? "#22e4ff";
                          const active = !hiddenCats[cat.id];
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => toggleCategory(cat.id)}
                              aria-pressed={active}
                              data-testid={`threat-legend-${cat.id}`}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all",
                                active
                                  ? "bg-white/[0.05] text-text-primary"
                                  : "border-white/[0.06] bg-transparent text-text-muted opacity-55"
                              )}
                              style={
                                active
                                  ? { borderColor: `${color}66` }
                                  : undefined
                              }
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: active ? color : "transparent",
                                  boxShadow: active
                                    ? `0 0 8px ${color}aa`
                                    : `inset 0 0 0 1px ${color}`,
                                }}
                              />
                              {DEMO_THREAT_CATEGORY_LABELS[cat.id]}
                              <span className="tabular-nums text-text-muted">
                                {cat.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Severity breakdown */}
                    <div
                      className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
                      data-testid="threat-severity-breakdown"
                    >
                      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                        Severity distribution
                      </p>
                      <div className="space-y-1.5">
                        {SEVERITY_ORDER.map((sev) => {
                          const count = severityCounts[sev];
                          const color = SEVERITY_COLORS[sev] ?? "#22e4ff";
                          return (
                            <div key={sev} className="flex items-center gap-2">
                              <span className="w-14 shrink-0 text-[11px] capitalize text-text-secondary">
                                {sev}
                              </span>
                              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                  className="h-full rounded-full transition-[width] duration-500"
                                  style={{
                                    width: `${Math.max(
                                      count > 0 ? 4 : 0,
                                      (count / maxSev) * 100
                                    )}%`,
                                    backgroundColor: color,
                                    boxShadow: `0 0 8px ${color}66`,
                                  }}
                                />
                              </div>
                              <span className="w-6 shrink-0 text-right text-[11px] tabular-nums text-text-primary">
                                {count}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )
              )}

              {!unavailableLive && filteredNewestFirst.length > 0 && (
                <div
                  className="flex min-h-0 flex-col rounded-lg border border-white/[0.07] bg-white/[0.02]"
                  data-testid="threat-event-feed"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                      Event feed
                    </p>
                    <span className="text-[10px] tabular-nums text-text-muted">
                      {filteredNewestFirst.length}
                    </span>
                  </div>
                  <ul className="viz-scroll max-h-[260px] space-y-1 overflow-y-auto p-1.5">
                    {visibleEvents.map((event) => {
                      const active = selectedId === event.id;
                      const color =
                        THREAT_CATEGORY_COLORS[event.category] ?? "#22e4ff";
                      return (
                        <li key={event.id}>
                          <button
                            type="button"
                            onClick={() => selectEvent(event)}
                            data-testid={`threat-event-${event.id}`}
                            aria-expanded={active}
                            className={cn(
                              "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]",
                              active && "bg-white/[0.06] ring-1 ring-viz-cyan/25"
                            )}
                          >
                            <span
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: color,
                                boxShadow: `0 0 6px ${color}88`,
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-medium text-text-primary">
                                {event.title}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-text-muted">
                                <span
                                  className="font-semibold uppercase tracking-wider"
                                  style={{
                                    color: SEVERITY_COLORS[event.severity],
                                  }}
                                >
                                  {event.severity}
                                </span>
                                <span>{event.source.label}</span>
                                <span>· {relativeTimeFromNow(event.timestamp)}</span>
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {filteredNewestFirst.length > 60 && (
                    <div className="border-t border-white/[0.06] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setShowAllEvents((v) => !v)}
                        className="text-[11px] font-medium text-viz-cyan transition-colors hover:text-white"
                      >
                        {showAllEvents
                          ? "Show latest 60 events"
                          : `Show all ${filteredNewestFirst.length} events`}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {isDemo && (
                <IntegrityNote tone="warn" testId="threat-demo-note">
                  <strong className="font-semibold">Preview mode:</strong>{" "}
                  {DEMO_THREATS_NOTE} City coordinates are real reference points,
                  but every event, count and arc is invented for demonstration.
                </IntegrityNote>
              )}
              {!isDemo && !unavailableLive && windowEvents.length === 0 && (
                <EmptyState
                  title="No verified events in this window"
                  icon={<AlertTriangle className="h-5 w-5" />}
                >
                  The threat endpoint is available but returned no events for
                  this time window. Switch window or retry.
                </EmptyState>
              )}
              {!isDemo && !unavailableLive && (
                <IntegrityNote tone="info">
                  Only verified geo-located records from the threat endpoint are
                  plotted; no marker or arc is ever generated on the client.
                </IntegrityNote>
              )}
            </aside>
          </div>
        </div>
      )}
    </VizPanel>
  );
}
