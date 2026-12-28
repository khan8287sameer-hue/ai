"use client";

import { useId, useMemo, useState } from "react";
import { Gauge } from "lucide-react";
import type { PulseSample, SystemPulse, SystemTelemetry } from "@/lib/dashboard";
import { formatClock, formatDateTime } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import { DashError, DashPanel, LoadingPulse, MetricChip, formatGiB, formatUptime } from "./cmdk-ui";

const RANGES: Array<{ id: "5m" | "15m" | "60m"; label: string; points: number }> = [
  { id: "5m", label: "5 MIN", points: 60 },
  { id: "15m", label: "15 MIN", points: 180 },
  { id: "60m", label: "60 MIN", points: 720 },
];

type SeriesKey = "cpu" | "ram" | "disk" | "gpu";

const SERIES: Array<{ key: SeriesKey; label: string; color: string }> = [
  { key: "cpu", label: "CPU", color: "#22e4ff" },
  { key: "ram", label: "RAM", color: "#ff4fd8" },
  { key: "disk", label: "Disk", color: "#ffb020" },
  { key: "gpu", label: "GPU", color: "#00ff88" },
];

function clampNumber(value: number | null | undefined, fallback = 0): number {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return Math.max(0, Math.min(100, value));
}

function RadialGauge({
  label,
  value,
  display,
  color,
  sublabel,
  detail,
  dim = false,
  testId,
}: {
  label: string;
  value: number | null;
  display: string;
  color: string;
  sublabel: string;
  detail?: string;
  dim?: boolean;
  testId: string;
}) {
  const rawId = useId();
  const gradId = `g-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const r = 62;
  const c = 2 * Math.PI * r;
  const pct = dim ? 0 : clampNumber(value);
  const dash = (pct / 100) * c;
  const rInner = 50;
  const cInner = 2 * Math.PI * rInner;
  const innerDash = (pct / 100) * cInner * 0.72; // decorative secondary layer

  return (
    <div
      data-testid={testId}
      className="relative flex min-w-0 flex-col items-center rounded-xl border border-white/[0.06] bg-[linear-gradient(180deg,rgba(255,255,255,0.025),rgba(255,255,255,0.005))] px-3 pb-3 pt-4"
    >
      <div className="relative h-[138px] w-[138px]">
        <svg
          viewBox="0 0 160 160"
          className="h-full w-full"
          role="img"
          aria-label={`${label} ${display}${detail ? `, ${detail}` : ""}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor={color} stopOpacity="0.45" />
              <stop offset="100%" stopColor={color} stopOpacity="1" />
            </linearGradient>
          </defs>

          {/* outer tick layer */}
          <g opacity={dim ? 0.35 : 0.8}>
            {Array.from({ length: 48 }).map((_, i) => {
              const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
              const major = i % 4 === 0;
              const r1 = major ? 74 : 76;
              const r2 = 79;
              return (
                <line
                  key={i}
                  x1={80 + Math.cos(angle) * r1}
                  y1={80 + Math.sin(angle) * r1}
                  x2={80 + Math.cos(angle) * r2}
                  y2={80 + Math.sin(angle) * r2}
                  stroke={i / 48 <= pct / 100 ? color : "rgba(148,163,184,0.28)"}
                  strokeWidth={major ? 1.4 : 0.8}
                  strokeLinecap="round"
                  opacity={i / 48 <= pct / 100 ? 0.85 : 0.45}
                />
              );
            })}
          </g>

          {/* track */}
          <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(255,255,255,0.065)" strokeWidth="8" />
          {/* value arc */}
          <circle
            cx="80"
            cy="80"
            r={r}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${c}`}
            transform="rotate(-90 80 80)"
            style={{
              transition: "stroke-dasharray 650ms cubic-bezier(0.22,1,0.36,1)",
              filter: dim ? undefined : `drop-shadow(0 0 6px ${color}66)`,
            }}
          />
          {/* inner secondary arc layer */}
          <circle
            cx="80"
            cy="80"
            r={rInner}
            fill="none"
            stroke="rgba(255,255,255,0.04)"
            strokeWidth="2"
          />
          <circle
            cx="80"
            cy="80"
            r={rInner}
            fill="none"
            stroke={color}
            strokeOpacity={dim ? 0.2 : 0.55}
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={`${innerDash} ${cInner}`}
            transform="rotate(-90 80 80)"
            style={{ transition: "stroke-dasharray 650ms cubic-bezier(0.22,1,0.36,1)" }}
          />
          <circle
            cx="80"
            cy="80"
            r="42"
            fill="rgba(4,8,14,0.55)"
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="1"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={cn(
              "font-mono text-[26px] font-semibold leading-none tracking-tight tabular-nums",
              dim ? "text-text-muted" : "text-text-primary"
            )}
          >
            {display}
          </span>
          <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.2em] text-text-muted">
            {label}
          </span>
        </div>
      </div>
      <p className="mt-1.5 text-center text-[11px] font-medium text-text-secondary">{sublabel}</p>
      {detail && (
        <p className="mt-0.5 line-clamp-2 text-center text-[10px] leading-snug text-text-muted" title={detail}>
          {detail}
        </p>
      )}
    </div>
  );
}

function sampleValue(sample: PulseSample, key: SeriesKey): number | null {
  if (key === "gpu") return sample.gpu;
  return sample[key];
}

export interface SystemPulsePanelProps {
  telemetry: SystemTelemetry | null;
  pulse: SystemPulse | null;
  error: string | null;
  loading: boolean;
  onRefresh: () => void;
}

export function SystemPulsePanel({
  telemetry,
  pulse,
  error,
  loading,
  onRefresh,
}: SystemPulsePanelProps) {
  const [range, setRange] = useState<"5m" | "15m" | "60m">("5m");
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set());
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const gpuSupported = telemetry?.gpu.supported ?? pulse?.gpu_supported ?? false;
  const allSamples = useMemo(() => pulse?.samples ?? [], [pulse]);
  const rangePoints = RANGES.find((r) => r.id === range)?.points ?? 60;
  const samples = useMemo(() => allSamples.slice(-rangePoints), [allSamples, rangePoints]);

  const toggleSeries = (key: SeriesKey) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chartW = 720;
  const chartH = 168;
  const padL = 30;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const selectedSeries = SERIES.filter(
    (s) => !hidden.has(s.key) && (s.key !== "gpu" || gpuSupported)
  );

  const buildPath = (key: SeriesKey): string => {
    if (samples.length === 0) return "";
    const pts: Array<{ x: number; y: number; v: number }> = [];
    // Downsample to at most ~260 points for a light SVG path.
    const stride = Math.max(1, Math.ceil(samples.length / 260));
    for (let i = 0; i < samples.length; i += stride) {
      const s = samples[i];
      const v = sampleValue(s, key);
      if (v === null || v === undefined) continue;
      const x = padL + (samples.length === 1 ? plotW / 2 : (i / (samples.length - 1)) * plotW);
      const y = padT + (1 - clampNumber(v) / 100) * plotH;
      pts.push({ x, y, v });
    }
    if (pts.length === 0) return "";
    return pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
  };

  const hoverSample = hoverIndex !== null && samples[hoverIndex] ? samples[hoverIndex] : null;

  const handleChartMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (samples.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
    const plotRel = (rel * chartW - padL) / plotW;
    const idx = Math.max(0, Math.min(samples.length - 1, Math.round(plotRel * (samples.length - 1))));
    setHoverIndex(idx);
  };

  const status = error && !telemetry ? "error" : loading && !telemetry ? "loading" : error ? "degraded" : "live";
  const services = telemetry?.services ?? [];

  return (
    <DashPanel
      testId="system-pulse-panel"
      eyebrow="Host telemetry"
      title="System Pulse"
      subtitle="Measured on this machine by the local backend sampler. History only includes samples recorded since the backend started — there is no synthetic backfill."
      icon={Gauge}
      accent="green"
      source="api/system/pulse · psutil + PDH GPU"
      updatedAt={telemetry?.generated_at}
      status={status}
      statusLabel={
        error && !telemetry
          ? "Unreachable"
          : loading && !telemetry
            ? "Connecting"
            : error
              ? "Stale snapshot"
              : `${samples.length} pts · ${pulse?.interval_seconds ?? 5}s`
      }
      onRetry={onRefresh}
      footer={
        <span>
          CPU / memory / disk from <code className="font-mono text-text-secondary">psutil</code>, GPU from
          {gpuSupported ? " Windows PDH GPU Engine counters" : " optional Windows PDH counters (unsupported on this host)"}.{" "}
          {telemetry
            ? `System uptime ${formatUptime(telemetry.uptime.system_seconds)} · backend uptime ${formatUptime(telemetry.uptime.backend_seconds)}.`
            : "No telemetry snapshot available."}
        </span>
      }
    >
      {error && !telemetry ? (
        <DashError
          testId="system-pulse-error"
          message={`${error} Live host metrics are unavailable until the backend telemetry endpoint responds.`}
          onRetry={onRefresh}
        />
      ) : !telemetry ? (
        <LoadingPulse label="Waiting for first local telemetry snapshot…" />
      ) : (
        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              data-testid="system-pulse-stale"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-viz-orange/30 bg-viz-orange/[0.07] px-3 py-2 text-[11px] text-viz-orange"
            >
              <span>
                Last refresh failed ({error}). Showing the snapshot measured at{" "}
                {formatClock(telemetry.generated_at)}.
              </span>
              <button
                type="button"
                onClick={onRefresh}
                className="rounded border border-viz-orange/40 px-2 py-0.5 font-medium hover:bg-viz-orange/15"
              >
                Retry
              </button>
            </div>
          )}

          {/* Gauges */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <RadialGauge
              testId="gauge-cpu"
              label="CPU"
              value={telemetry.cpu.percent}
              display={`${telemetry.cpu.percent.toFixed(0)}%`}
              color="#22e4ff"
              sublabel={`${telemetry.cpu.physical_cores ?? "—"} cores · ${telemetry.cpu.logical_cores} threads`}
              detail={`${telemetry.cpu.processor || "processor"}${telemetry.cpu.frequency_mhz ? ` · ${(telemetry.cpu.frequency_mhz / 1000).toFixed(2)} GHz` : ""}`}
            />
            <RadialGauge
              testId="gauge-memory"
              label="MEMORY"
              value={telemetry.memory.percent}
              display={`${telemetry.memory.percent.toFixed(0)}%`}
              color="#ff4fd8"
              sublabel={`${formatGiB(telemetry.memory.used_gib)} / ${formatGiB(telemetry.memory.total_gib)}`}
              detail={`${formatGiB(telemetry.memory.available_gib)} available · swap ${formatGiB(telemetry.memory.swap_used_gib)} / ${formatGiB(telemetry.memory.swap_total_gib)}`}
            />
            <RadialGauge
              testId="gauge-disk"
              label="DISK"
              value={telemetry.disk.percent}
              display={`${telemetry.disk.percent.toFixed(0)}%`}
              color="#ffb020"
              sublabel={`${telemetry.disk.path} · ${formatGiB(telemetry.disk.free_gib)} free`}
              detail={`${formatGiB(telemetry.disk.used_gib)} used of ${formatGiB(telemetry.disk.total_gib)}`}
            />
            <RadialGauge
              testId="gauge-gpu"
              label="GPU"
              value={telemetry.gpu.supported ? telemetry.gpu.percent : null}
              display={
                telemetry.gpu.supported
                  ? telemetry.gpu.percent === null
                    ? "…"
                    : `${telemetry.gpu.percent.toFixed(0)}%`
                  : "N/A"
              }
              color="#00ff88"
              dim={!telemetry.gpu.supported}
              sublabel={
                telemetry.gpu.supported
                  ? telemetry.gpu.percent === null
                    ? "Counter warming up"
                    : "iGPU engine utilization"
                  : "Unavailable on this host"
              }
              detail={
                telemetry.gpu.supported
                  ? telemetry.gpu.source ?? "Windows PDH GPU Engine counters"
                  : telemetry.gpu.reason ?? "No GPU utilization counter is available."
              }
            />
          </div>

          {/* History chart */}
          <div className="rounded-xl border border-white/[0.06] bg-black/25 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                  Resource history
                </p>
                <p className="mt-0.5 text-[11px] text-text-secondary">
                  {pulse
                    ? `${pulse.history_total} real sample${pulse.history_total === 1 ? "" : "s"} retained (capacity ${pulse.history_capacity}, interval ${pulse.interval_seconds}s) · recording since ${formatClock(pulse.started_at)}`
                    : "Waiting for pulse history"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {RANGES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    data-testid={`pulse-range-${r.id}`}
                    onClick={() => {
                      setRange(r.id);
                      setHoverIndex(null);
                    }}
                    aria-pressed={range === r.id}
                    className={cn(
                      "rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-green/50",
                      range === r.id
                        ? "border-viz-green/40 bg-viz-green/10 text-viz-green"
                        : "border-white/[0.08] bg-white/[0.02] text-text-muted hover:text-text-primary"
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {SERIES.map((s) => {
                const disabled = s.key === "gpu" && !gpuSupported;
                const isHidden = hidden.has(s.key) || disabled;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => !disabled && toggleSeries(s.key)}
                    disabled={disabled}
                    aria-pressed={!isHidden}
                    title={disabled ? "GPU utilization unsupported on this host" : `Toggle ${s.label} series`}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50 disabled:cursor-not-allowed disabled:opacity-45",
                      isHidden
                        ? "border-white/[0.06] bg-transparent text-text-muted line-through"
                        : "border-white/[0.1] bg-white/[0.035] text-text-primary"
                    )}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color, opacity: isHidden ? 0.35 : 1 }}
                      aria-hidden
                    />
                    {s.label}
                    {disabled && <span className="text-[9px] no-underline">(N/A)</span>}
                  </button>
                );
              })}
              <span className="ml-auto font-mono text-[10px] text-text-muted">
                {hoverSample
                  ? `${formatClock(hoverSample.t)} · CPU ${hoverSample.cpu.toFixed(1)}% · RAM ${hoverSample.ram.toFixed(1)}% · Disk ${hoverSample.disk.toFixed(1)}% · GPU ${hoverSample.gpu === null ? "N/A" : `${hoverSample.gpu.toFixed(1)}%`}`
                  : `${samples.length} points shown`}
              </span>
            </div>

            <div className="relative mt-2">
              {samples.length === 0 ? (
                <div className="flex h-[168px] items-center justify-center rounded-lg border border-dashed border-white/[0.08] text-[11px] text-text-muted">
                  No history samples yet — the backend sampler records one real sample every 5 seconds.
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="h-[168px] w-full touch-none"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`Resource history chart with ${samples.length} samples`}
                  onPointerMove={handleChartMove}
                  onPointerLeave={() => setHoverIndex(null)}
                  data-testid="pulse-history-chart"
                >
                  {[0, 25, 50, 75, 100].map((v) => {
                    const y = padT + (1 - v / 100) * plotH;
                    return (
                      <g key={v}>
                        <line
                          x1={padL}
                          x2={chartW - padR}
                          y1={y}
                          y2={y}
                          stroke="rgba(148,163,184,0.12)"
                          strokeDasharray={v === 0 ? undefined : "3 5"}
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 7}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-slate-500 font-mono"
                          style={{ fontSize: 9 }}
                        >
                          {v}%
                        </text>
                      </g>
                    );
                  })}

                  {selectedSeries.map((s) => {
                    const d = buildPath(s.key);
                    if (!d) return null;
                    return (
                      <path
                        key={s.key}
                        d={d}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="1.7"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        opacity="0.92"
                      />
                    );
                  })}

                  {/* first and last timestamps */}
                  <text x={padL} y={chartH - 6} className="fill-slate-500 font-mono" style={{ fontSize: 9 }}>
                    {formatClock(samples[0].t)}
                  </text>
                  <text
                    x={chartW - padR}
                    y={chartH - 6}
                    textAnchor="end"
                    className="fill-slate-500 font-mono"
                    style={{ fontSize: 9 }}
                  >
                    {formatClock(samples[samples.length - 1].t)}
                  </text>

                  {hoverIndex !== null && samples[hoverIndex] && (
                    <g>
                      <line
                        x1={padL + (samples.length === 1 ? plotW / 2 : (hoverIndex / (samples.length - 1)) * plotW)}
                        x2={padL + (samples.length === 1 ? plotW / 2 : (hoverIndex / (samples.length - 1)) * plotW)}
                        y1={padT}
                        y2={padT + plotH}
                        stroke="rgba(148,163,184,0.45)"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                      {selectedSeries.map((s) => {
                        const v = sampleValue(samples[hoverIndex], s.key);
                        if (v === null || v === undefined) return null;
                        const cx = padL + (samples.length === 1 ? plotW / 2 : (hoverIndex / (samples.length - 1)) * plotW);
                        const cy = padT + (1 - clampNumber(v) / 100) * plotH;
                        return <circle key={s.key} cx={cx} cy={cy} r="3" fill={s.color} stroke="#04070c" strokeWidth="1" />;
                      })}
                    </g>
                  )}
                </svg>
              )}
            </div>
          </div>

          {/* Service connectivity + runtime chips */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5" data-testid="pulse-services">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Local service health &amp; connectivity
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                {services.map((svc, idx) => {
                  const ok = svc.status === "ok";
                  return (
                    <div key={svc.id} className="flex min-w-0 flex-1 items-center gap-2">
                      <div
                        className={cn(
                          "min-w-0 flex-1 rounded-lg border px-2.5 py-2",
                          ok
                            ? "border-viz-green/20 bg-viz-green/[0.045]"
                            : svc.status === "degraded"
                              ? "border-viz-orange/30 bg-viz-orange/[0.06]"
                              : "border-viz-red/30 bg-viz-red/[0.06]"
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 shrink-0 rounded-full",
                              ok ? "bg-viz-green" : svc.status === "degraded" ? "bg-viz-orange" : "bg-viz-red"
                            )}
                          />
                          <span className="truncate text-[11px] font-medium text-text-primary">
                            {svc.label}
                          </span>
                        </div>
                        <p className="mt-1 truncate font-mono text-[10px] text-text-muted" title={svc.detail}>
                          {svc.detail}
                        </p>
                      </div>
                      {idx < services.length - 1 && (
                        <span
                          className={cn(
                            "hidden h-px w-4 shrink-0 sm:block",
                            ok ? "bg-viz-green/50" : "bg-viz-red/50"
                          )}
                          aria-hidden
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <MetricChip
                testId="pulse-backend-pid"
                label="Backend process"
                value={`PID ${telemetry.process.pid}`}
                sublabel={`${telemetry.process.rss_mb.toFixed(1)} MB RSS · ${telemetry.process.threads} threads`}
                tone="cyan"
              />
              <MetricChip
                testId="pulse-ollama"
                label="Ollama runtime"
                value={telemetry.ollama.connected ? `${telemetry.ollama.installed_models} installed` : "Offline"}
                sublabel={
                  telemetry.ollama.connected
                    ? `${telemetry.ollama.running_models.length} loaded · ${telemetry.ollama.url}`
                    : telemetry.ollama.error ?? "Not reachable"
                }
                tone={telemetry.ollama.connected ? "green" : "red"}
              />
              <MetricChip
                testId="pulse-sqlite"
                label="SQLite database"
                value={formatGiB(telemetry.backend.db_size_bytes / 1024 ** 3)}
                sublabel={telemetry.backend.db_path}
                tone={telemetry.backend.db_exists ? "purple" : "red"}
              />
              <MetricChip
                testId="pulse-uptime"
                label="System / backend up"
                value={formatUptime(telemetry.uptime.system_seconds)}
                sublabel={`Backend ${formatUptime(telemetry.uptime.backend_seconds)} · boot ${formatDateTime(telemetry.uptime.boot_time)}`}
                tone="slate"
              />
            </div>
          </div>
        </div>
      )}
    </DashPanel>
  );
}
