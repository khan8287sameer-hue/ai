"use client";

/**
 * ECharts analytics suite (lazy-loaded by the Intelligence Center).
 *
 * Eight coordinated charts rendered with the tree-shaken canvas build of
 * ECharts 6. Every series is derived from live local records returned by
 * /api/visualizations/overview — preview mode never touches this panel.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Boxes,
  Braces,
  CircleGauge,
  FolderGit2,
  Grid3X3,
  Library,
  Radar as RadarIcon,
  ShieldCheck,
  Waypoints,
} from "lucide-react";
import type { VizOverview, VizWindow } from "@/lib/visualizations";
import {
  echarts,
  type EChartsCoreOption,
  type EChartsType,
} from "@/lib/echarts";
import {
  ACTIVITY_TYPE_COLORS,
  ACTIVITY_TYPE_ORDER,
  STATUS_COLORS,
  VIZ_PALETTE_ORDER,
  categoryColor,
  colorWithAlpha,
  formatCompactNumber,
  titleCase,
} from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "./hooks";
import {
  EmptyState,
  ErrorState,
  IntegrityNote,
  LiveDot,
  LoadingState,
  VizPanel,
  VizPill,
} from "./viz-ui";

// ---------------------------------------------------------------------------
// Shared ECharts wrapper
// ---------------------------------------------------------------------------

const FONT_STACK =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const TOOLTIP_BASE = {
  confine: true,
  backgroundColor: "rgba(7, 11, 17, 0.96)",
  borderColor: "rgba(34, 228, 255, 0.32)",
  borderWidth: 1,
  padding: [8, 10],
  textStyle: { color: "#e5e7eb", fontSize: 11, fontFamily: FONT_STACK },
  extraCssText:
    "white-space: pre-line; border-radius: 8px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); backdrop-filter: blur(8px);",
} as const;

const AXIS_LABEL = { color: "#8695aa", fontSize: 10, fontFamily: FONT_STACK };

interface EChartProps {
  option: EChartsCoreOption;
  height: number;
  label: string;
  noMotion: boolean;
  testId?: string;
}

function EChart({ option, height, label, noMotion, testId }: EChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let chart: EChartsType | null = null;
    let raf = 0;
    try {
      chart = echarts.init(el, undefined, { renderer: "canvas" });
      chartRef.current = chart;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Canvas renderer unavailable";
      window.setTimeout(() => setRenderError(message), 0);
      return;
    }

    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (chart && !chart.isDisposed()) chart.resize();
      });
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      chartRef.current = null;
      if (chart && !chart.isDisposed()) chart.dispose();
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    try {
      chart.setOption(
        {
          ...option,
          animation: !noMotion,
          animationDuration: noMotion ? 0 : 720,
          animationDurationUpdate: noMotion ? 0 : 320,
          animationEasing: "cubicOut",
          animationEasingUpdate: "cubicOut",
          backgroundColor: "transparent",
          textStyle: { fontFamily: FONT_STACK, color: "#9aa4b5" },
          aria: { enabled: true },
        },
        { notMerge: true, lazyUpdate: true }
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Chart option could not be applied";
      window.setTimeout(() => setRenderError(message), 0);
    }
  }, [option, noMotion]);

  if (renderError) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-viz-red/30 bg-viz-red/[0.04] px-4 text-center"
        style={{ height }}
        role="alert"
      >
        <p className="text-xs font-medium text-text-primary">
          Chart renderer unavailable
        </p>
        <p className="max-w-sm text-[11px] text-text-secondary">{renderError}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label}
      data-testid={testId}
      className="w-full"
      style={{ height }}
    />
  );
}

// ---------------------------------------------------------------------------
// Tooltip helpers (narrow unknown callback params without `any`)
// ---------------------------------------------------------------------------

interface TooltipItem {
  seriesName?: string;
  name?: string;
  value?: unknown;
  marker?: string;
  percent?: number;
  data?: unknown;
  dataType?: string;
}

function toItems(params: unknown): TooltipItem[] {
  if (Array.isArray(params)) return params as TooltipItem[];
  return params && typeof params === "object" ? [params as TooltipItem] : [];
}

function firstItem(params: unknown): TooltipItem {
  return toItems(params)[0] ?? {};
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      const n = toNumber(value[i]);
      if (Number.isFinite(n)) return n;
    }
  }
  return 0;
}

interface ChartCardProps {
  id: string;
  title: string;
  hint?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
}

function ChartCard({
  id,
  title,
  hint,
  icon,
  badge,
  children,
  className,
}: ChartCardProps) {
  return (
    <section
      id={id}
      data-testid={id}
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col rounded-xl border border-white/[0.07] bg-white/[0.018] p-3.5",
        className
      )}
    >
      <header className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            {icon && (
              <span className="text-viz-cyan" aria-hidden="true">
                {icon}
              </span>
            )}
            {title}
          </h3>
          {hint && (
            <p className="mt-0.5 text-[11px] leading-relaxed text-text-muted">
              {hint}
            </p>
          )}
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Individual chart option builders
// ---------------------------------------------------------------------------

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface RingDatum {
  name: string;
  value: number;
  color: string;
  detail: string;
  fraction: string;
}

function buildRingsOption(rings: RingDatum[]): EChartsCoreOption {
  const radii = ["94%", "70%", "46%"];
  const widths = [9, 9, 9];
  const ringByName = new Map(rings.map((r) => [r.name, r] as const));
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        const ring = ringByName.get(item.seriesName ?? "");
        if (!ring) return "";
        return `${item.marker ?? ""}${ring.name}\n${ring.value.toFixed(1)}% · ${ring.fraction}\n${ring.detail}`;
      },
    },
    graphic: [
      {
        type: "text",
        left: "center",
        top: "52%",
        silent: true,
        style: {
          text: "OPERATIONAL\nRATIOS",
          fill: "#7f8ea3",
          font: "600 10px ui-monospace, SFMono-Regular, Menlo, monospace",
          textAlign: "center",
          lineHeight: 14,
        },
      },
    ],
    series: rings.map((ring, index) => ({
      type: "gauge",
      name: ring.name,
      center: ["50%", "52%"],
      radius: radii[index],
      startAngle: 90,
      endAngle: -270,
      min: 0,
      max: 100,
      splitNumber: 4,
      progress: {
        show: true,
        width: widths[index],
        roundCap: true,
        itemStyle: {
          color: ring.color,
          shadowBlur: 9,
          shadowColor: colorWithAlpha(ring.color, 0.45),
        },
      },
      axisLine: {
        roundCap: true,
        lineStyle: { width: widths[index], color: [[1, "rgba(255,255,255,0.065)"]] },
      },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      anchor: { show: false },
      title: { show: false },
      detail: { show: false },
      data: [{ value: Number(ring.value.toFixed(1)), name: ring.name }],
      silent: false,
      z: 3 - index,
    })),
  };
}

function buildSpectrumOption(overview: VizOverview): EChartsCoreOption | null {
  const { timeline, total } = overview.activity;
  if (total === 0 || timeline.buckets.length === 0) return null;
  const buckets = timeline.buckets;
  const types = ACTIVITY_TYPE_ORDER.filter((t) =>
    buckets.some((b) => (b.counts[t] ?? 0) > 0)
  );
  if (types.length === 0) return null;
  const manyBuckets = buckets.length > 20;
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "axis",
      axisPointer: {
        type: "line",
        lineStyle: { color: "rgba(34,228,255,0.4)", width: 1 },
      },
      formatter: (params: unknown) => {
        const items = toItems(params);
        const title = items[0]?.name ?? "";
        const lines = items.map(
          (it) =>
            `${it.marker ?? ""}${titleCase(it.seriesName ?? "")}: ${toNumber(
              it.value
            )} event${toNumber(it.value) === 1 ? "" : "s"}`
        );
        return [title, ...lines].join("\n");
      },
    },
    legend: {
      type: "scroll",
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 8,
      icon: "roundRect",
      textStyle: { color: "#9aa4b5", fontSize: 10, fontFamily: FONT_STACK },
      pageTextStyle: { color: "#9aa4b5", fontSize: 10 },
      pageIconColor: "#22e4ff",
      pageIconInactiveColor: "#334155",
    },
    grid: {
      left: 6,
      right: 12,
      top: 36,
      bottom: manyBuckets ? 38 : 8,
      containLabel: true,
    },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: buckets.map((b) => b.label),
      axisLine: { lineStyle: { color: "rgba(148,163,184,0.18)" } },
      axisTick: { show: false },
      axisLabel: { ...AXIS_LABEL, hideOverlap: true, margin: 10 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { ...AXIS_LABEL },
      splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
    },
    dataZoom: manyBuckets
      ? [
          { type: "inside", throttle: 60 },
          {
            type: "slider",
            height: 12,
            bottom: 4,
            borderColor: "transparent",
            backgroundColor: "rgba(255,255,255,0.04)",
            fillerColor: "rgba(34,228,255,0.14)",
            handleStyle: { color: "#22e4ff", borderColor: "#22e4ff" },
            moveHandleStyle: { color: "#22e4ff" },
            dataBackground: {
              lineStyle: { color: "rgba(34,228,255,0.35)" },
              areaStyle: { color: "rgba(34,228,255,0.1)" },
            },
            selectedDataBackground: {
              lineStyle: { color: "#22e4ff" },
              areaStyle: { color: "rgba(34,228,255,0.2)" },
            },
            textStyle: { color: "#7f8ea3", fontSize: 9 },
          },
        ]
      : [],
    series: types.map((type) => {
      const color = ACTIVITY_TYPE_COLORS[type] ?? "#22e4ff";
      return {
        name: type,
        type: "line",
        stack: "activity",
        smooth: 0.32,
        symbol: "none",
        lineStyle: { width: 1.8, color },
        itemStyle: { color },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: colorWithAlpha(color, 0.46) },
              { offset: 1, color: colorWithAlpha(color, 0.02) },
            ],
          },
        },
        emphasis: { focus: "series" },
        data: buckets.map((b) => b.counts[type] ?? 0),
      };
    }),
  };
}

function buildHeatmapOption(overview: VizOverview): EChartsCoreOption | null {
  const { heatmap, total } = overview.activity;
  if (total === 0) return null;
  const data = heatmap
    .filter((c) => c.count > 0)
    .map((c) => [c.hour, c.day, c.count]);
  if (data.length === 0) return null;
  const max = Math.max(1, ...heatmap.map((c) => c.count));
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        const [hour, day, count] = Array.isArray(item.value)
          ? (item.value as number[])
          : [0, 0, toNumber(item.value)];
        return `${DAY_LABELS[day] ?? "Day"} · ${String(hour).padStart(
          2,
          "0"
        )}:00–${String(hour).padStart(2, "0")}:59 UTC\n${count} recorded event${
          count === 1 ? "" : "s"
        }`;
      },
    },
    grid: { left: 6, right: 12, top: 8, bottom: 50, containLabel: true },
    xAxis: {
      type: "category",
      data: Array.from({ length: 24 }, (_, h) => `${h}`),
      splitArea: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        ...AXIS_LABEL,
        interval: 1,
        formatter: (value: unknown) => `${value}:00`,
      },
    },
    yAxis: {
      type: "category",
      data: DAY_LABELS,
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...AXIS_LABEL },
    },
    visualMap: {
      min: 0,
      max,
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemWidth: 10,
      itemHeight: 110,
      precision: 0,
      text: ["More", "Less"],
      textStyle: { color: "#8695aa", fontSize: 10, fontFamily: FONT_STACK },
      inRange: {
        color: [
          "rgba(34,228,255,0.10)",
          "#0e7490",
          "#22e4ff",
          "#a78bfa",
          "#ff4fd8",
        ],
      },
      controller: {
        inRange: { color: ["#334155"] },
        outOfRange: { color: ["#1e293b"] },
      },
    },
    series: [
      {
        name: "Activity density",
        type: "heatmap",
        data,
        progressive: 0,
        itemStyle: {
          borderColor: "#070b11",
          borderWidth: 2,
          borderRadius: 3,
        },
        emphasis: {
          itemStyle: {
            borderColor: "#ffffff",
            borderWidth: 1.5,
            shadowBlur: 10,
            shadowColor: "rgba(34,228,255,0.55)",
          },
        },
      },
    ],
  };
}

function buildRadarOption(overview: VizOverview): EChartsCoreOption | null {
  const c = overview.counts;
  const axes: Array<{ name: string; value: number }> = [
    { name: "Projects", value: c.projects },
    { name: "Conversations", value: c.conversations },
    { name: "Messages", value: c.messages },
    { name: "Memory", value: c.memory_entries },
    { name: "Knowledge", value: c.knowledge_documents },
    { name: "Skills", value: c.skills },
    { name: "Agents", value: c.agents },
    { name: "Tools", value: c.tools },
    { name: "Git repos", value: c.git_repositories },
  ];
  if (axes.every((a) => a.value === 0)) return null;
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        const values = Array.isArray(item.value) ? item.value : [];
        const lines = axes.map(
          (axis, i) => `${axis.name}: ${toNumber(values[i])} record${toNumber(values[i]) === 1 ? "" : "s"}`
        );
        return `${item.marker ?? ""}Workspace record coverage\n${lines.join("\n")}`;
      },
    },
    radar: {
      center: ["50%", "52%"],
      radius: "64%",
      splitNumber: 4,
      shape: "polygon",
      startAngle: 90,
      axisName: { color: "#9aa4b5", fontSize: 10, fontFamily: FONT_STACK },
      axisNameGap: 8,
      axisLine: { lineStyle: { color: "rgba(148,163,184,0.16)" } },
      splitLine: { lineStyle: { color: "rgba(148,163,184,0.11)" } },
      splitArea: {
        areaStyle: {
          color: ["rgba(255,255,255,0.015)", "rgba(255,255,255,0.03)"],
        },
      },
      indicator: axes.map((axis) => ({
        name: axis.name,
        max: Math.max(1, Math.ceil(axis.value * 1.2)),
      })),
    },
    series: [
      {
        type: "radar",
        name: "Record counts",
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 2, color: "#22e4ff" },
        itemStyle: { color: "#22e4ff", borderColor: "#04121b", borderWidth: 1 },
        areaStyle: {
          color: {
            type: "radial",
            x: 0.5,
            y: 0.5,
            r: 0.7,
            colorStops: [
              { offset: 0, color: "rgba(34,228,255,0.32)" },
              { offset: 1, color: "rgba(167,139,250,0.12)" },
            ],
          },
        },
        emphasis: {
          lineStyle: { width: 3, color: "#a78bfa" },
          areaStyle: { color: "rgba(167,139,250,0.24)" },
        },
        data: [{ value: axes.map((a) => a.value), name: "Workspace records" }],
      },
    ],
  };
}

interface TreemapDatum {
  name: string;
  value: number;
  characters: number;
  documents: number;
  itemStyle: { color: string };
}

function buildTreemapOption(overview: VizOverview): EChartsCoreOption | null {
  const groups = overview.knowledge.by_category.filter((g) => g.documents > 0);
  if (groups.length === 0) return null;
  const data: TreemapDatum[] = groups.map((g, i) => ({
    name: titleCase(g.name),
    value: Math.max(1, g.characters || g.documents),
    characters: g.characters,
    documents: g.documents,
    itemStyle: {
      color: VIZ_PALETTE_ORDER[i % VIZ_PALETTE_ORDER.length],
    },
  }));
  const byName = new Map(data.map((d) => [d.name, d] as const));
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        const datum = byName.get(item.name ?? "");
        if (!datum) return item.name ?? "";
        return `${item.marker ?? ""}${datum.name}\n${datum.documents} document${
          datum.documents === 1 ? "" : "s"
        }\n${formatCompactNumber(datum.characters)} characters indexed`;
      },
    },
    series: [
      {
        type: "treemap",
        name: "Knowledge categories",
        left: 0,
        right: 0,
        top: 24,
        bottom: 0,
        roam: false,
        nodeClick: "zoomToNode",
        breadcrumb: {
          show: true,
          top: 0,
          left: 0,
          height: 18,
          itemStyle: {
            color: "#1e293b",
            borderColor: "transparent",
            shadowBlur: 0,
          },
          textStyle: { color: "#cbd5e1", fontSize: 10, fontFamily: FONT_STACK },
          emphasis: { itemStyle: { color: "#334155" } },
        },
        visibleMin: 12,
        label: {
          show: true,
          color: "#f8fafc",
          fontSize: 11,
          fontWeight: 600,
          fontFamily: FONT_STACK,
          lineHeight: 15,
          overflow: "truncate",
          formatter: (params: unknown) => {
            const item = firstItem(params);
            const datum = byName.get(item.name ?? "");
            if (!datum) return item.name ?? "";
            return `${datum.name}\n${datum.documents} doc${
              datum.documents === 1 ? "" : "s"
            }`;
          },
        },
        upperLabel: { show: false },
        itemStyle: {
          borderColor: "#070b11",
          borderWidth: 2,
          gapWidth: 2,
          borderRadius: 4,
        },
        emphasis: {
          itemStyle: { borderColor: "#e2e8f0", borderWidth: 1.5 },
        },
        levels: [
          {
            itemStyle: {
              borderColor: "#070b11",
              borderWidth: 0,
              gapWidth: 2,
            },
          },
        ],
        data,
      },
    ],
  };
}

interface SankeyNode {
  name: string;
  itemStyle: { color: string };
}

interface SankeyLink {
  source: string;
  target: string;
  value: number;
  lineStyle?: { color: string };
}

function bucketAdverb(bucket: string): string {
  if (bucket === "hour") return "hourly";
  if (bucket === "day") return "daily";
  if (bucket === "month") return "monthly";
  return bucket;
}

function buildSankeyOption(overview: VizOverview): EChartsCoreOption | null {
  const events = overview.activity.events;
  if (events.length === 0) return null;
  const typeCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  const pairCounts = new Map<string, number>();

  for (const e of events) {
    typeCounts.set(e.type, (typeCounts.get(e.type) ?? 0) + 1);
    statusCounts.set(e.status, (statusCounts.get(e.status) ?? 0) + 1);
    const key = `${e.type}\u0000${e.status}`;
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }

  const knownTypes = ACTIVITY_TYPE_ORDER.filter((t) => typeCounts.has(t));
  const extraTypes = [...typeCounts.keys()]
    .filter((t) => !ACTIVITY_TYPE_ORDER.includes(t))
    .sort();
  const types = [...knownTypes, ...extraTypes];
  const knownStatuses = ["success", "info", "warning", "error"].filter((s) =>
    statusCounts.has(s)
  );
  const extraStatuses = [...statusCounts.keys()]
    .filter((s) => !knownStatuses.includes(s))
    .sort();
  const statuses = [...knownStatuses, ...extraStatuses];

  const typeName = (t: string) => `type:${t}`;
  const statusName = (s: string) => `status:${s}`;
  const typeLabel = (t: string) => titleCase(t);
  const statusLabel = (s: string) => titleCase(s);

  const nodes: SankeyNode[] = [
    ...types.map((t, i) => ({
      name: typeName(t),
      itemStyle: {
        color: ACTIVITY_TYPE_COLORS[t] ?? categoryColor(t, i),
      },
    })),
    ...statuses.map((s) => ({
      name: statusName(s),
      itemStyle: { color: STATUS_COLORS[s] ?? "#94a3b8" },
    })),
  ];

  const colorOf = (raw: string): string => {
    const node = nodes.find((n) => n.name === raw);
    return node?.itemStyle.color ?? "#22e4ff";
  };
  const linkColor = new Map<string, string>();
  for (const t of types) {
    const color = colorOf(typeName(t));
    for (const s of statuses) {
      linkColor.set(`${t}\u0000${s}`, colorWithAlpha(color, 0.34));
    }
  }

  const links: SankeyLink[] = [];
  for (const t of types) {
    for (const s of statuses) {
      const value = pairCounts.get(`${t}\u0000${s}`) ?? 0;
      if (value > 0) {
        links.push({
          source: typeName(t),
          target: statusName(s),
          value,
          lineStyle: {
            color: linkColor.get(`${t}\u0000${s}`) ?? "rgba(34,228,255,0.34)",
          },
        });
      }
    }
  }
  if (links.length === 0) return null;

  const labelOf = (raw: string): string => {
    if (raw.startsWith("type:")) return typeLabel(raw.slice(5));
    if (raw.startsWith("status:")) return statusLabel(raw.slice(7));
    return raw;
  };

  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        if (item.dataType === "edge") {
          const data = (item.data ?? {}) as Partial<SankeyLink>;
          return `${labelOf(data.source ?? "")} → ${labelOf(
            data.target ?? ""
          )}\n${data.value ?? 0} recorded event${data.value === 1 ? "" : "s"}`;
        }
        return `${item.name ? labelOf(item.name) : "Activity"}\n${toNumber(
          item.value
        )} recorded event${toNumber(item.value) === 1 ? "" : "s"}`;
      },
    },
    series: [
      {
        type: "sankey",
        left: 4,
        right: 84,
        top: 10,
        bottom: 10,
        nodeWidth: 11,
        nodeGap: 9,
        nodeAlign: "justify",
        layoutIterations: 32,
        draggable: true,
        emphasis: { focus: "adjacency" },
        label: {
          color: "#cbd5e1",
          fontSize: 10,
          fontFamily: FONT_STACK,
          formatter: (params: unknown) => {
            const item = firstItem(params);
            return labelOf(item.name ?? "");
          },
        },
        lineStyle: {
          color: "source",
          opacity: 0.85,
          curveness: 0.5,
        },
        itemStyle: { borderWidth: 0, borderRadius: 2 },
        data: nodes,
        links,
        animationDuration: 700,
      },
    ],
  };
}

function buildSunburstOption(overview: VizOverview): EChartsCoreOption | null {
  const surface = overview.security.surface;
  if (!surface || surface.areas.length === 0 || surface.total_routes === 0) {
    return null;
  }
  const areas = surface.areas.filter((a) => a.routes > 0);
  if (areas.length === 0) return null;
  const data = areas.map((area, i) => {
    const color = VIZ_PALETTE_ORDER[i % VIZ_PALETTE_ORDER.length];
    const name = titleCase(area.area);
    const children: Array<{
      name: string;
      value: number;
      kind: "mutating" | "read_only";
      parent: string;
      itemStyle: { color: string };
    }> = [];
    if (area.mutating > 0) {
      children.push({
        name: "Mutating",
        value: area.mutating,
        kind: "mutating",
        parent: name,
        itemStyle: { color: "#ffb020" },
      });
    }
    if (area.read_only > 0) {
      children.push({
        name: "Read-only",
        value: area.read_only,
        kind: "read_only",
        parent: name,
        itemStyle: { color: "#22e4ff" },
      });
    }
    return {
      name,
      value: area.routes,
      kind: "area" as const,
      itemStyle: { color },
      children,
    };
  });
  const total = surface.total_routes;
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "item",
      formatter: (params: unknown) => {
        const item = firstItem(params);
        const data = (item.data ?? {}) as {
          kind?: string;
          parent?: string;
        };
        const value = toNumber(item.value);
        const share =
          typeof item.percent === "number" ? item.percent : (value / total) * 100;
        if (data.kind === "area") {
          return `${item.marker ?? ""}${item.name}\n${value} API operations\n${share.toFixed(1)}% of the ${total}-operation surface`;
        }
        return `${item.name} · ${data.parent ?? "area"}\n${value} operation${
          value === 1 ? "" : "s"
        } · ${share.toFixed(1)}% of API`;
      },
    },
    series: [
      {
        type: "sunburst",
        name: "API attack surface",
        radius: ["18%", "92%"],
        center: ["50%", "50%"],
        sort: undefined,
        nodeClick: "rootToNode",
        emphasis: { focus: "ancestor" },
        data,
        itemStyle: {
          borderColor: "#070b11",
          borderWidth: 1.5,
        },
        label: {
          color: "#f8fafc",
          fontSize: 10,
          fontFamily: FONT_STACK,
          minAngle: 9,
          rotate: "radial",
          overflow: "truncate",
        },
        levels: [
          {},
          {
            r0: "18%",
            r: "62%",
            label: { rotate: "radial", fontSize: 10 },
          },
          {
            r0: "62%",
            r: "92%",
            label: { rotate: "radial", fontSize: 9, color: "#0b1017", fontWeight: 700 },
            itemStyle: { borderWidth: 1 },
          },
        ],
      },
    ],
  };
}

function buildRepoOption(overview: VizOverview): EChartsCoreOption | null {
  const repos = overview.git.repositories;
  if (repos.length === 0) return null;
  const byName = new Map(repos.map((r) => [r.name, r] as const));
  const names = repos.map((r) => r.name);
  const seriesDefs: Array<{
    key: "staged" | "unstaged" | "untracked" | "conflicted";
    label: string;
    color: string;
  }> = [
    { key: "staged", label: "Staged", color: "#ffb020" },
    { key: "unstaged", label: "Unstaged", color: "#22e4ff" },
    { key: "untracked", label: "Untracked", color: "#a78bfa" },
    { key: "conflicted", label: "Conflicted", color: "#ff4d6d" },
  ];
  return {
    tooltip: {
      ...TOOLTIP_BASE,
      trigger: "axis",
      axisPointer: {
        type: "shadow",
        shadowStyle: { color: "rgba(34,228,255,0.06)" },
      },
      formatter: (params: unknown) => {
        const items = toItems(params);
        const name = items[0]?.name ?? "";
        const repo = byName.get(name);
        if (!repo) return name;
        return [
          repo.name,
          `Branch: ${repo.branch || "—"}`,
          `Staged: ${repo.staged}`,
          `Unstaged: ${repo.unstaged}`,
          `Untracked: ${repo.untracked}`,
          `Conflicted: ${repo.conflicted}`,
          repo.available
            ? repo.clean
              ? "Working tree clean"
              : `${repo.changed} changed path${repo.changed === 1 ? "" : "s"}`
            : `Unavailable: ${repo.error ?? "repository error"}`,
        ].join("\n");
      },
    },
    legend: {
      type: "scroll",
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 8,
      icon: "roundRect",
      textStyle: { color: "#9aa4b5", fontSize: 10, fontFamily: FONT_STACK },
      pageTextStyle: { color: "#9aa4b5", fontSize: 10 },
      pageIconColor: "#22e4ff",
      pageIconInactiveColor: "#334155",
    },
    grid: { left: 6, right: 14, top: 36, bottom: 6, containLabel: true },
    xAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { ...AXIS_LABEL },
      splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: names,
      axisLine: { lineStyle: { color: "rgba(148,163,184,0.18)" } },
      axisTick: { show: false },
      axisLabel: { ...AXIS_LABEL, width: 110, overflow: "truncate" },
    },
    series: seriesDefs.map((def) => ({
      name: def.label,
      type: "bar",
      stack: "changes",
      barMaxWidth: 14,
      itemStyle: { color: def.color },
      emphasis: { focus: "series" },
      data: repos.map((r) => r[def.key]),
    })),
  };
}

// ---------------------------------------------------------------------------
// Analytics panel
// ---------------------------------------------------------------------------

interface AnalyticsPanelProps {
  overview: VizOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  window: VizWindow;
  paused: boolean;
  reducedMotion?: boolean;
}

export function AnalyticsPanel({
  overview,
  loading,
  error,
  onRetry,
  window: vizWindow,
  paused,
  reducedMotion: reducedMotionProp,
}: AnalyticsPanelProps) {
  const prefersReduced = usePrefersReducedMotion();
  const noMotion = paused || (reducedMotionProp ?? prefersReduced);

  // ---- Ring gauges (real configuration/execution ratios) ------------------
  const rings = useMemo<RingDatum[]>(() => {
    if (!overview) return [];
    const t = overview.tools;
    const a = overview.agents;
    const s = overview.skills;
    const toolDenom = Math.max(t.executions, t.completed + t.failed + t.pending);
    const toolRate = toolDenom > 0 ? (t.completed / toolDenom) * 100 : 0;
    const agentRate = a.total > 0 ? (a.enabled / a.total) * 100 : 0;
    const skillRate = s.total > 0 ? (s.enabled / s.total) * 100 : 0;
    return [
      {
        name: "Tools completed",
        value: toolRate,
        color: "#ffb020",
        detail: `${t.executions} recorded simulated run${t.executions === 1 ? "" : "s"}`,
        fraction: `${t.completed} completed / ${toolDenom} relevant`,
      },
      {
        name: "Agents enabled",
        value: agentRate,
        color: "#a78bfa",
        detail: `${a.active_flag} flagged active · orchestration engine available`,
        fraction: `${a.enabled} of ${a.total} configured`,
      },
      {
        name: "Skills enabled",
        value: skillRate,
        color: "#2dd4bf",
        detail: "Configuration records only · no execution engine",
        fraction: `${s.enabled} of ${s.total} configured`,
      },
    ];
  }, [overview]);

  const ringsOption = useMemo(() => buildRingsOption(rings), [rings]);
  const spectrumOption = useMemo(
    () => (overview ? buildSpectrumOption(overview) : null),
    [overview]
  );
  const heatmapOption = useMemo(
    () => (overview ? buildHeatmapOption(overview) : null),
    [overview]
  );
  const radarOption = useMemo(
    () => (overview ? buildRadarOption(overview) : null),
    [overview]
  );
  const treemapOption = useMemo(
    () => (overview ? buildTreemapOption(overview) : null),
    [overview]
  );
  const sankeyOption = useMemo(
    () => (overview ? buildSankeyOption(overview) : null),
    [overview]
  );
  const sunburstOption = useMemo(
    () => (overview ? buildSunburstOption(overview) : null),
    [overview]
  );
  const repoOption = useMemo(
    () => (overview ? buildRepoOption(overview) : null),
    [overview]
  );

  const repoHeight = useMemo(() => {
    const count = overview?.git.repositories.length ?? 0;
    return Math.min(520, Math.max(260, count * 34 + 78));
  }, [overview]);

  return (
    <VizPanel
      id="analytics-suite"
      eyebrow="04 · Advanced Analytics"
      title="Spectral Analytics Suite"
      subtitle="Eight live ECharts visualizations built from local SQLite aggregates, runtime probes, Git workspace status and the FastAPI route surface. Hover for details, toggle legends, zoom with data-zoom sliders, scrub heatmap ranges, drill treemaps and sunburst rings."
      icon={<BarChart3 className="h-4.5 w-4.5" aria-hidden="true" />}
      accent="#4f8cff"
      badges={
        <>
          <VizPill tone="live" icon={<LiveDot />}>
            Live local database
          </VizPill>
          <VizPill tone="cyan">ECharts 6 · canvas · lazy chunk</VizPill>
          <VizPill tone="neutral">{vizWindow} window</VizPill>
          {noMotion && <VizPill tone="orange">Animations static</VizPill>}
        </>
      }
      footer={
        <div className="flex flex-col gap-2">
          <IntegrityNote tone="info" testId="analytics-integrity-note">
            Every analytical series is derived from live local records returned
            by <code>/api/visualizations/overview</code>. Preview mode never
            touches this suite, and no synthetic analytics are injected. Charts
            without underlying records show an explicit empty state instead of
            placeholder shapes.
          </IntegrityNote>
        </div>
      }
    >
      {loading && !overview ? (
        <LoadingState label="Aggregating live analytics…" />
      ) : error && !overview ? (
        <ErrorState
          title="Analytics unavailable"
          message={error}
          onRetry={onRetry}
          testId="analytics-error"
        />
      ) : !overview ? (
        <EmptyState title="No analytics data" />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* 1 — Multi-layer radial gauges */}
          <ChartCard
            id="viz-rings"
            title="Operational Ring Gauges"
            hint="Three concentric animated progress rings: simulated tool completion, enabled agents, enabled skills."
            icon={<CircleGauge className="h-4 w-4" />}
            badge={<VizPill tone="neutral">Radial gauge</VizPill>}
            className="xl:col-span-5"
          >
            <EChart
              option={ringsOption}
              height={256}
              noMotion={noMotion}
              testId="viz-rings-canvas"
              label={`Operational ring gauges. ${rings
                .map((r) => `${r.name}: ${r.value.toFixed(1)} percent, ${r.fraction}`)
                .join(". ")}.`}
            />
            <ul className="mt-2 space-y-1.5" data-testid="viz-rings-legend">
              {rings.map((ring) => (
                <li
                  key={ring.name}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/[0.05] bg-black/20 px-2.5 py-1.5"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: ring.color,
                        boxShadow: `0 0 7px ${colorWithAlpha(ring.color, 0.7)}`,
                      }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-medium text-text-primary">
                        {ring.name}
                      </span>
                      <span className="block truncate text-[10px] text-text-muted">
                        {ring.fraction}
                      </span>
                    </span>
                  </span>
                  <span
                    className="shrink-0 text-sm font-semibold tabular-nums"
                    style={{ color: ring.color }}
                  >
                    {ring.value.toFixed(0)}%
                  </span>
                </li>
              ))}
            </ul>
          </ChartCard>

          {/* 2 — Activity spectrum */}
          <ChartCard
            id="viz-spectrum"
            title="Activity Spectrum"
            hint={`Stacked gradient area spectrum of recorded events by subsystem across ${bucketAdverb(overview.activity.timeline.bucket)} time buckets.`}
            icon={<Activity className="h-4 w-4" />}
            badge={<VizPill tone="cyan">{overview.activity.total} events</VizPill>}
            className="xl:col-span-7"
          >
            {spectrumOption ? (
              <EChart
                option={spectrumOption}
                height={310}
                noMotion={noMotion}
                testId="viz-spectrum-canvas"
                label={`Activity spectrum with ${overview.activity.total} events across ${overview.activity.timeline.buckets.length} ${bucketAdverb(overview.activity.timeline.bucket)} buckets.`}
              />
            ) : (
              <EmptyState
                title="No recorded activity in this window"
                className="min-h-[280px]"
                testId="viz-spectrum-empty"
              >
                Create a conversation, tool run or other workspace activity, or
                widen the time window, to populate the spectrum.
              </EmptyState>
            )}
          </ChartCard>

          {/* 3 — Heatmap */}
          <ChartCard
            id="viz-heatmap"
            title="Activity Density Matrix"
            hint="Recorded events by weekday (Mon–Sun) and UTC hour. Drag the range handles to isolate intensity bands."
            icon={<Grid3X3 className="h-4 w-4" />}
            badge={<VizPill tone="purple">7 × 24 UTC</VizPill>}
            className="xl:col-span-7"
          >
            {heatmapOption ? (
              <EChart
                option={heatmapOption}
                height={286}
                noMotion={noMotion}
                testId="viz-heatmap-canvas"
                label={`Heatmap of ${overview.activity.total} recorded events by weekday and UTC hour.`}
              />
            ) : (
              <EmptyState
                title="No activity to map yet"
                className="min-h-[250px]"
                testId="viz-heatmap-empty"
              >
                The heatmap only plots real event timestamps from the local
                database.
              </EmptyState>
            )}
          </ChartCard>

          {/* 4 — Radar */}
          <ChartCard
            id="viz-radar"
            title="Workspace Coverage Radar"
            hint="Relative magnitude of real persisted record counts. Each axis is independently scaled to its own maximum."
            icon={<RadarIcon className="h-4 w-4" />}
            badge={<VizPill tone="neutral">Raw counts</VizPill>}
            className="xl:col-span-5"
          >
            {radarOption ? (
              <EChart
                option={radarOption}
                height={302}
                noMotion={noMotion}
                testId="viz-radar-canvas"
                label="Radar chart of persisted workspace record counts."
              />
            ) : (
              <EmptyState
                title="Workspace is empty"
                className="min-h-[280px]"
                testId="viz-radar-empty"
              >
                No projects, conversations, messages, memory, knowledge, skills,
                agents, tools or repositories exist yet.
              </EmptyState>
            )}
          </ChartCard>

          {/* 5 — Treemap */}
          <ChartCard
            id="viz-treemap"
            title="Knowledge Treemap"
            hint="Knowledge documents grouped by category; tile area represents stored characters. Click a tile to zoom in."
            icon={<Library className="h-4 w-4" />}
            badge={
              <VizPill tone="purple">
                {overview.knowledge.total_documents} docs
              </VizPill>
            }
            className="xl:col-span-5"
          >
            {treemapOption ? (
              <EChart
                option={treemapOption}
                height={286}
                noMotion={noMotion}
                testId="viz-treemap-canvas"
                label={`Knowledge treemap across ${overview.knowledge.by_category.length} categories and ${overview.knowledge.total_documents} documents.`}
              />
            ) : (
              <EmptyState
                title="No knowledge documents indexed"
                className="min-h-[250px]"
                testId="viz-treemap-empty"
              >
                Add documents in the Knowledge workspace to populate this
                hierarchical map.
              </EmptyState>
            )}
          </ChartCard>

          {/* 6 — Sankey */}
          <ChartCard
            id="viz-sankey"
            title="Activity Flow · Subsystem → Outcome"
            hint="Recorded activity events routed from subsystem (left) to outcome status (right). Drag nodes to rearrange."
            icon={<Waypoints className="h-4 w-4" />}
            badge={
              <VizPill tone="neutral">
                {overview.activity.events.length} mapped
              </VizPill>
            }
            className="xl:col-span-7"
          >
            {sankeyOption ? (
              <EChart
                option={sankeyOption}
                height={286}
                noMotion={noMotion}
                testId="viz-sankey-canvas"
                label="Sankey flow from activity subsystems to outcome statuses."
              />
            ) : (
              <EmptyState
                title="No activity flow to trace"
                className="min-h-[250px]"
                testId="viz-sankey-empty"
              >
                Sankey links are computed from real activity events; none exist
                for this window.
              </EmptyState>
            )}
          </ChartCard>

          {/* 7 — API attack surface sunburst */}
          <ChartCard
            id="viz-surface"
            title="API Attack Surface Sunburst"
            hint="Live FastAPI route inventory grouped by domain area and split into mutating (orange) and read-only (cyan) operations. Click a sector to zoom."
            icon={<ShieldCheck className="h-4 w-4" />}
            badge={
              <VizPill tone="cyan">
                {overview.security.surface.total_routes} operations
              </VizPill>
            }
            className="xl:col-span-7"
          >
            {sunburstOption ? (
              <EChart
                option={sunburstOption}
                height={300}
                noMotion={noMotion}
                testId="viz-surface-canvas"
                label={`API attack surface sunburst: ${overview.security.surface.total_routes} operations, ${overview.security.surface.mutating_routes} mutating and ${overview.security.surface.read_only_routes} read-only across ${overview.security.surface.areas.length} areas.`}
              />
            ) : (
              <EmptyState
                title="Route inventory unavailable"
                className="min-h-[260px]"
                testId="viz-surface-empty"
              >
                The OpenAPI route surface could not be enumerated.
              </EmptyState>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-viz-orange" />
                Mutating · {overview.security.surface.mutating_routes}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-viz-cyan" />
                Read-only · {overview.security.surface.read_only_routes}
              </span>
              <span>Inner ring color = API area</span>
            </div>
          </ChartCard>

          {/* 8 — Repository working tree bars */}
          <ChartCard
            id="viz-repos"
            title="Repository Working-tree Breakdown"
            hint="Staged, unstaged, untracked and conflicted paths per registered Git repository."
            icon={<FolderGit2 className="h-4 w-4" />}
            badge={
              <VizPill
                tone={
                  overview.git.total === 0
                    ? "neutral"
                    : overview.git.dirty > 0
                      ? "orange"
                      : "green"
                }
              >
                {overview.git.total === 0
                  ? "0 repos"
                  : `${overview.git.dirty} dirty · ${overview.git.clean} clean`}
              </VizPill>
            }
            className="xl:col-span-5"
          >
            {repoOption ? (
              <EChart
                option={repoOption}
                height={repoHeight}
                noMotion={noMotion}
                testId="viz-repos-canvas"
                label={`Working-tree breakdown for ${overview.git.total} Git repositories.`}
              />
            ) : (
              <EmptyState
                title="No Git repositories registered"
                icon={<FolderGit2 className="h-5 w-5" />}
                className="min-h-[240px]"
                testId="viz-repos-empty"
              >
                Clone or connect a repository in the Git workspace to populate
                working-tree analytics.
              </EmptyState>
            )}
            {overview.git.total > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-text-muted">
                {(["staged", "unstaged", "untracked", "conflicted"] as const).map(
                  (key, i) => {
                    const color = ["#ffb020", "#22e4ff", "#a78bfa", "#ff4d6d"][i];
                    return (
                      <span key={key} className="inline-flex items-center gap-1.5 capitalize">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        {key}
                      </span>
                    );
                  }
                )}
              </div>
            )}
          </ChartCard>

          {/* Quick legend card for the 8-chart suite */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-2.5 text-[11px] text-text-muted xl:col-span-12">
            <span className="inline-flex items-center gap-2">
              <Boxes className="h-3.5 w-3.5 text-viz-blue" aria-hidden="true" />
              8 live visualizations · Canvas 2D renderer · ResizeObserver-driven
              reflow · animations disabled when paused or reduced-motion is set
            </span>
            <span className="inline-flex items-center gap-2 tabular-nums">
              <Braces className="h-3.5 w-3.5 text-viz-purple" aria-hidden="true" />
              Rendered from {formatCompactNumber(overview.activity.total)} window
              events · {overview.runtime.models.length} runtime model
              {overview.runtime.models.length === 1 ? "" : "s"} ·{" "}
              {overview.security.surface.total_routes} API operations
            </span>
          </div>
        </div>
      )}
    </VizPanel>
  );
}

export default AnalyticsPanel;
