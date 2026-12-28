"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Globe2,
  Info,
  Layers,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  getVizThreats,
  type ThreatEvent,
  type VizOverview,
  type VizThreats,
} from "@/lib/visualizations";
import type { SystemTelemetry } from "@/lib/dashboard";
import {
  useInView,
  usePrefersReducedMotion,
  useWebGLSupport,
} from "@/components/visualizations/hooks";
import { relativeTimeFromNow } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import { DashError, DashPanel, LoadingPulse, SourceChip, StatusBadge, toErrorMessage } from "./cmdk-ui";
import { Globe2D } from "./globe-2d";

const GlobeScene = dynamic(() => import("./globe-scene"), {
  ssr: false,
  loading: () => <LoadingPulse label="Loading 3D globe renderer…" />,
});

const GEO_SOURCE_IDS = new Set([
  "geo_threat_feed",
  "network_inventory",
  "security_events",
  "network_traffic",
]);

const SEVERITY_COLORS: Record<string, string> = {
  low: "text-viz-cyan",
  medium: "text-viz-orange",
  high: "text-orange-400",
  critical: "text-viz-red",
};

export interface GlobePanelProps {
  overview: VizOverview | null;
  telemetry: SystemTelemetry | null;
  paused: boolean;
}

export function GlobePanel({ overview, telemetry, paused }: GlobePanelProps) {
  const [threats, setThreats] = useState<VizThreats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [zoomLevel, setZoomLevel] = useState(1);
  const [attempt, setAttempt] = useState(0);

  const webgl = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(stageRef, "80px 0px");

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // Deferred setState via microtask-safe flow: fetch is async by nature.
    getVizThreats("all", controller.signal)
      .then((data) => {
        if (cancelled) return;
        setThreats(data);
        setError(null);
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        setError(toErrorMessage(err, "Could not load verified geolocation events."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  const verified = useMemo<ThreatEvent[]>(
    () => (threats?.verified_events ?? []).filter((ev) => !ev.demo),
    [threats]
  );

  useEffect(() => {
    if (selectedId && !verified.some((ev) => ev.id === selectedId)) {
      // Drop a selection that no longer exists in refreshed verified data.
      const id = window.setTimeout(() => setSelectedId(null), 0);
      return () => window.clearTimeout(id);
    }
  }, [selectedId, verified]);

  const selected = verified.find((ev) => ev.id === selectedId) ?? null;
  const effectiveMode: "3d" | "2d" = webgl === false ? "2d" : mode;
  const show3d = effectiveMode === "3d" && webgl === true;
  const missingSources = (overview?.not_available ?? []).filter((item) =>
    GEO_SOURCE_IDS.has(item.id)
  );
  const hasEvents = verified.length > 0;
  const status = error
    ? "error"
    : loading && !threats
      ? "loading"
      : hasEvents
        ? "live"
        : "empty";

  return (
    <DashPanel
      testId="globe-panel"
      eyebrow="Geospatial overview"
      title="Global Operations Globe"
      subtitle="Rotate, drag and zoom the live globe. Only verified geolocation events from local sources can appear as markers."
      icon={Globe2}
      accent="cyan"
      source="api/visualizations/threats + world-atlas 110m"
      updatedAt={threats?.generated_at ?? overview?.generated_at}
      status={status}
      statusLabel={
        error ? "Feed error" : hasEvents ? `${verified.length} verified` : loading && !threats ? "Loading" : "Empty · 0 verified"
      }
      onRetry={retry}
      actions={
        <div
          className="inline-flex overflow-hidden rounded-md border border-white/[0.1]"
          role="group"
          aria-label="Globe rendering mode"
        >
          <button
            type="button"
            data-testid="globe-mode-3d"
            onClick={() => setMode("3d")}
            disabled={webgl === false}
            aria-pressed={effectiveMode === "3d"}
            title={webgl === false ? "WebGL is unavailable in this browser" : "Three.js WebGL globe"}
            className={cn(
              "px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60 disabled:cursor-not-allowed disabled:opacity-40",
              effectiveMode === "3d"
                ? "bg-viz-cyan/15 text-viz-cyan"
                : "bg-transparent text-text-muted hover:text-text-primary"
            )}
          >
            3D
          </button>
          <button
            type="button"
            data-testid="globe-mode-2d"
            onClick={() => setMode("2d")}
            aria-pressed={effectiveMode === "2d"}
            title="2D equirectangular fallback"
            className={cn(
              "border-l border-white/[0.1] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60",
              effectiveMode === "2d"
                ? "bg-viz-cyan/15 text-viz-cyan"
                : "bg-transparent text-text-muted hover:text-text-primary"
            )}
          >
            2D
          </button>
        </div>
      }
      footer={
        <span>
          Markers use only verified coordinates returned by{" "}
          <code className="font-mono text-text-secondary">/api/visualizations/threats</code>.
          Illustrative demo events are never drawn on the Command Centre.{" "}
          <span data-testid="globe-updated">
            {threats?.generated_at
              ? `Feed checked ${relativeTimeFromNow(threats.generated_at)}.`
              : "Feed not loaded."}
          </span>
        </span>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_304px]">
        {/* Globe stage */}
        <div
          ref={stageRef}
          data-testid="globe-stage"
          className="relative h-[330px] overflow-hidden rounded-xl border border-white/[0.07] bg-[radial-gradient(80%_90%_at_50%_38%,rgba(18,46,78,0.55),rgba(4,8,14,0.96)_72%)] sm:h-[400px] xl:h-[460px]"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_50%,transparent_55%,rgba(0,0,0,0.45)_100%)]" />

          {show3d ? (
            <GlobeScene
              events={verified}
              selectedId={selectedId}
              onSelect={setSelectedId}
              paused={paused}
              reducedMotion={reducedMotion}
              inView={inView}
              zoomLevel={zoomLevel}
            />
          ) : (
            <Globe2D
              events={verified}
              selectedId={selectedId}
              onSelect={setSelectedId}
              zoomLevel={zoomLevel}
            />
          )}

          {/* HUD: top-left */}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#04070c]/75 px-2 py-1 font-mono text-[10px] text-text-secondary backdrop-blur">
              <Layers className="h-3 w-3 text-viz-cyan" aria-hidden />
              {effectiveMode.toUpperCase()} · {show3d ? "Three.js WebGL" : webgl === false ? "2D fallback (no WebGL)" : "equirectangular 2D"}
            </span>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#04070c]/75 px-2 py-1 font-mono text-[10px] text-text-secondary backdrop-blur">
              <Crosshair className="h-3 w-3 text-viz-green" aria-hidden />
              verified markers: {verified.length}
            </span>
          </div>

          {/* HUD: top-right zoom controls */}
          <div className="absolute right-3 top-3 flex flex-col gap-1">
            <button
              type="button"
              data-testid="globe-zoom-in"
              onClick={() => setZoomLevel((z) => Math.min(1.8, Math.round((z + 0.2) * 10) / 10))}
              aria-label="Zoom globe in"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-primary backdrop-blur transition-colors hover:border-viz-cyan/50 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              data-testid="globe-zoom-out"
              onClick={() => setZoomLevel((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
              aria-label="Zoom globe out"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-primary backdrop-blur transition-colors hover:border-viz-cyan/50 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              data-testid="globe-zoom-reset"
              onClick={() => setZoomLevel(1)}
              aria-label="Reset globe zoom"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-secondary backdrop-blur transition-colors hover:border-viz-cyan/50 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>

          {/* HUD: bottom-left interaction hint */}
          <span className="pointer-events-none absolute bottom-3 left-3 hidden rounded-md border border-white/[0.07] bg-[#04070c]/70 px-2 py-1 font-mono text-[10px] text-text-muted backdrop-blur sm:inline-flex">
            {show3d ? "drag to rotate · scroll to zoom · click a marker" : "click a marker to inspect"}
            {paused || reducedMotion ? " · auto-rotation off" : ""}
          </span>

          {/* WebGL fallback notice */}
          {webgl === false && (
            <div
              data-testid="globe-webgl-fallback"
              className="pointer-events-none absolute bottom-3 right-3 max-w-[220px] rounded-md border border-viz-purple/30 bg-[#04070c]/85 px-2.5 py-1.5 text-[10px] leading-snug text-viz-purple backdrop-blur"
            >
              WebGL is unavailable — showing the 2D equirectangular fallback.
            </div>
          )}

          {/* Honest empty-state overlay over the globe */}
          {!hasEvents && !error && (
            <div
              data-testid="globe-empty"
              className="pointer-events-none absolute inset-x-4 bottom-12 mx-auto max-w-[320px] rounded-xl border border-white/[0.09] bg-[#04070c]/85 px-3.5 py-3 text-center backdrop-blur sm:bottom-14"
            >
              <p className="text-xs font-semibold text-text-primary">
                No verified geo events to plot
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
                The globe is live and awaiting real sources. No geographic feed is
                connected, so zero markers are drawn.
              </p>
            </div>
          )}

          {/* Error overlay */}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#04070c]/85 p-4 backdrop-blur-sm">
              <div className="w-full max-w-sm">
                <DashError
                  testId="globe-error"
                  message={`${error} The globe shows only verified data, so no markers are drawn.`}
                  onRetry={retry}
                />
              </div>
            </div>
          )}
          {loading && !threats && !error && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2">
              <LoadingPulse label="Checking verified geolocation feed…" />
            </div>
          )}
        </div>

        {/* Context rail */}
        <div className="flex min-w-0 flex-col gap-3">
          {/* Selected location / event */}
          <div
            data-testid="globe-selected-panel"
            className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                <MapPin className="h-3 w-3 text-viz-cyan" aria-hidden />
                Selected location
              </p>
              {selected && (
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="text-[10px] font-medium text-viz-cyan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
                >
                  Clear
                </button>
              )}
            </div>
            {selected ? (
              <div className="mt-2 space-y-2" data-testid="globe-selected-detail">
                <div>
                  <p className="text-sm font-semibold text-text-primary">
                    {selected.source.label || selected.source.country || "Verified location"}
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    {[selected.source.country, selected.source.region].filter(Boolean).join(" · ") || "Region not provided"}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-viz-cyan">
                    {selected.source.lat.toFixed(3)}°, {selected.source.lon.toFixed(3)}°
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-black/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-text-primary">
                      {selected.title}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-[10px] font-semibold uppercase tracking-[0.1em]",
                        SEVERITY_COLORS[selected.severity] ?? "text-text-secondary"
                      )}
                    >
                      {selected.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
                    {selected.description}
                  </p>
                  <p className="mt-1.5 font-mono text-[10px] text-text-muted">
                    {selected.category} · {new Date(selected.timestamp).toLocaleString()}
                  </p>
                </div>
                {selected.target && (
                  <p className="font-mono text-[10px] text-text-muted">
                    target: {selected.target.label || selected.target.country} ({selected.target.lat.toFixed(2)}°, {selected.target.lon.toFixed(2)}°)
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">
                No location selected. Click a verified marker on the globe or pick
                an event below. Coordinates are never generated.
              </p>
            )}
          </div>

          {/* Verified events list */}
          {hasEvents && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Verified events ({verified.length})
              </p>
              <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pr-1">
                {verified.slice(0, 20).map((ev) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(ev.id)}
                      className={cn(
                        "w-full rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60",
                        selectedId === ev.id
                          ? "border-viz-cyan/40 bg-viz-cyan/10 text-text-primary"
                          : "border-transparent text-text-secondary hover:bg-white/[0.04]"
                      )}
                    >
                      <span className="block truncate font-medium">{ev.title}</span>
                      <span className="block truncate font-mono text-[10px] text-text-muted">
                        {ev.source.label || ev.source.country || "—"} · {ev.severity}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Real system context */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5" data-testid="globe-system-context">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Live system context
              </p>
              <StatusBadge status={telemetry ? "live" : "empty"} label={telemetry ? "measured" : "no telemetry"} />
            </div>
            {telemetry ? (
              <>
                <ul className="mt-2 space-y-1.5">
                  {telemetry.services.map((svc) => (
                    <li key={svc.id} className="flex items-start justify-between gap-2 text-[11px]">
                      <span className="shrink-0 text-text-secondary">{svc.label}</span>
                      <span className="min-w-0 truncate text-right font-mono text-[10px] text-text-muted" title={svc.detail}>
                        <span
                          className={cn(
                            "mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle",
                            svc.status === "ok"
                              ? "bg-viz-green"
                              : svc.status === "degraded"
                                ? "bg-viz-orange"
                                : "bg-viz-red"
                          )}
                        />
                        {svc.status === "ok" ? "online" : svc.status}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                  <SourceChip source="api/system/telemetry" updatedAt={telemetry.generated_at} />
                  <span className="font-mono text-[10px] text-text-muted">
                    {telemetry.process.platform}
                  </span>
                </div>
              </>
            ) : (
              <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">
                System telemetry is not loaded, so only the globe is shown.
              </p>
            )}
          </div>

          {/* Sources not connected */}
          <div
            data-testid="globe-missing-sources"
            className="rounded-xl border border-dashed border-white/[0.1] bg-white/[0.015] p-3.5"
          >
            <p className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
              <Info className="h-3 w-3 text-viz-orange" aria-hidden />
              Geo sources not connected
            </p>
            {missingSources.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {missingSources.map((item) => (
                  <li key={item.id}>
                    <p className="text-[11px] font-medium text-text-primary">{item.label}</p>
                    <p className="text-[10px] leading-relaxed text-text-muted">{item.reason}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">
                {overview
                  ? "No missing-source details were reported by the overview endpoint."
                  : "Waiting for the workspace overview to report unconnected data sources."}
              </p>
            )}
          </div>
        </div>
      </div>
    </DashPanel>
  );
}
