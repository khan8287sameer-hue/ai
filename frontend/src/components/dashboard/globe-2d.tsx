"use client";

/**
 * 2D equirectangular fallback for the Command Centre globe.
 * Uses the bundled Natural Earth 110m land file + d3-geo, drawn on a single
 * 2D canvas. Verified events only; no demo markers.
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  geoEquirectangular,
  geoGraticule10,
  geoPath,
  type GeoPermissibleObjects,
} from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import landTopo from "world-atlas/land-110m.json";
import type { ThreatEvent } from "@/lib/visualizations";
import { useElementSize } from "@/components/visualizations/hooks";

const SEVERITY_COLORS: Record<string, string> = {
  low: "#22e4ff",
  medium: "#ffb020",
  high: "#ff7a45",
  critical: "#ff4f6d",
};

const GRATICULE = geoGraticule10();

let landObject: GeoPermissibleObjects | null = null;
function getLand(): GeoPermissibleObjects {
  if (landObject) return landObject;
  try {
    const topo = landTopo as unknown as Topology;
    const collection = topo.objects.land as GeometryCollection;
    landObject = feature(topo, collection) as unknown as GeoPermissibleObjects;
  } catch {
    landObject = { type: "Sphere" } as GeoPermissibleObjects;
  }
  return landObject;
}

export interface Globe2DProps {
  events: ThreatEvent[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  zoomLevel: number;
}

export function Globe2D({ events, selectedId, onSelect, zoomLevel }: Globe2DProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { width, height } = useElementSize(wrapRef);
  const hitsRef = useRef<Array<{ id: string; x: number; y: number }>>([]);

  const verified = useMemo(() => events.filter((e) => !e.demo), [events]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = 10;
    const projection = geoEquirectangular().fitExtent(
      [
        [pad, pad],
        [Math.max(pad + 1, width - pad), Math.max(pad + 1, height - pad)],
      ],
      { type: "Sphere" } as GeoPermissibleObjects
    );
    const path = geoPath(projection, ctx);

    // Ocean sphere backdrop.
    ctx.beginPath();
    path({ type: "Sphere" } as GeoPermissibleObjects);
    const ocean = ctx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0, "#0a2036");
    ocean.addColorStop(1, "#050e1a");
    ctx.fillStyle = ocean;
    ctx.fill();

    // Graticule.
    ctx.beginPath();
    path(GRATICULE);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.13)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Land.
    const land = getLand();
    ctx.beginPath();
    path(land);
    ctx.fillStyle = "rgba(34, 228, 255, 0.11)";
    ctx.fill();
    ctx.strokeStyle = "rgba(83, 226, 255, 0.68)";
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Sphere outline.
    ctx.beginPath();
    path({ type: "Sphere" } as GeoPermissibleObjects);
    ctx.strokeStyle = "rgba(34, 228, 255, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Markers.
    const hits: Array<{ id: string; x: number; y: number }> = [];
    for (const ev of verified) {
      const p = ev.source;
      if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      if (p.lat < -90 || p.lat > 90 || p.lon < -180 || p.lon > 180) continue;
      const projected = projection([p.lon, p.lat]);
      if (!projected) continue;
      const [x, y] = projected;
      const selected = ev.id === selectedId;
      const dimmed = selectedId !== null && !selected;
      const color = SEVERITY_COLORS[ev.severity] ?? "#22e4ff";
      const radius = (selected ? 6.5 : 4.2) * Math.min(1.5, Math.max(0.85, zoomLevel));
      ctx.save();
      ctx.globalAlpha = dimmed ? 0.32 : 1;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.2);
      glow.addColorStop(0, `${color}cc`);
      glow.addColorStop(1, `${color}00`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 1;
      ctx.stroke();
      if (selected) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
      hits.push({ id: ev.id, x, y });
    }
    hitsRef.current = hits;
  }, [width, height, verified, selectedId, zoomLevel]);

  useEffect(() => {
    draw();
  }, [draw]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let hit: string | null = null;
    for (const item of hitsRef.current) {
      if (Math.hypot(item.x - x, item.y - y) <= 14) {
        hit = item.id;
        break;
      }
    }
    onSelect(hit);
  };

  return (
    <div ref={wrapRef} className="absolute inset-0 h-full w-full" data-testid="globe-scene-2d">
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        role="img"
        aria-label={`2D world map with ${verified.length} verified geolocation events`}
        className="h-full w-full cursor-crosshair"
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
