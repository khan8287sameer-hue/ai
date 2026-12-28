"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  BookOpen,
  Clock,
  ExternalLink,
  FolderKanban,
  MemoryStick,
  MessageCircle,
  Search,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { Conversation, ToolExecution } from "@/lib/api";
import type { VizActivityEvent, VizOverview, VizWindow } from "@/lib/visualizations";
import { formatClock, formatDateTime, relativeTimeFromNow } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import {
  DashEmpty,
  DashError,
  DashPanel,
  LoadingPulse,
  SourceChip,
  pluralize,
} from "./cmdk-ui";

export type ActivityRange = "1h" | "24h" | "7d" | "all";

const TIME_RANGES: Array<{ id: ActivityRange; label: string; hours: number | null }> = [
  { id: "all", label: "All loaded", hours: null },
  { id: "1h", label: "1H", hours: 1 },
  { id: "24h", label: "24H", hours: 24 },
  { id: "7d", label: "7D", hours: 168 },
];

export const EVENT_COLORS: Record<string, string> = {
  conversation: "#22e4ff",
  tool: "#ffb020",
  agent: "#a78bfa",
  knowledge: "#00ff88",
  skill: "#ff4fd8",
  memory: "#f472b6",
  project: "#4f8cff",
  system: "#94a3b8",
};

const EVENT_ICONS: Record<string, typeof Activity> = {
  conversation: MessageCircle,
  tool: Wrench,
  agent: Bot,
  knowledge: BookOpen,
  skill: Sparkles,
  memory: MemoryStick,
  project: FolderKanban,
};

export function entityHref(type: string, entityId: number | null): string | null {
  if (entityId === null || entityId === undefined) return null;
  switch (type) {
    case "conversation":
      return `/chat?c=${entityId}`;
    case "tool":
      return "/tools";
    case "agent":
      return "/agents";
    case "knowledge":
      return "/knowledge";
    case "memory":
      return "/memory";
    case "project":
      return `/projects/${entityId}`;
    case "skill":
      return "/skills";
    default:
      return null;
  }
}

function statusTone(status: string): string {
  const s = status.toLowerCase();
  if (s === "error" || s === "failed" || s === "timeout") return "border-viz-red/35 bg-viz-red/10 text-viz-red";
  if (s === "pending" || s === "running" || s === "streaming") return "border-viz-orange/35 bg-viz-orange/10 text-viz-orange";
  if (s === "completed" || s === "success" || s === "ok") return "border-viz-green/30 bg-viz-green/10 text-viz-green";
  return "border-white/[0.1] bg-white/[0.04] text-text-secondary";
}

interface Bucket {
  start: number;
  label: string;
  total: number;
  counts: Record<string, number>;
}

function buildBuckets(events: VizActivityEvent[], range: ActivityRange, now: number): Bucket[] {
  let bucketCount = 12;
  let spanMs = 60 * 60 * 1000;
  if (range === "24h") {
    bucketCount = 24;
    spanMs = 24 * 60 * 60 * 1000;
  } else if (range === "7d") {
    bucketCount = 28;
    spanMs = 7 * 24 * 60 * 60 * 1000;
  } else if (range === "all") {
    const times = events
      .map((e) => new Date(e.timestamp).getTime())
      .filter((t) => Number.isFinite(t));
    const earliest = times.length > 0 ? Math.min(...times) : now;
    const rawSpan = Math.max(now - earliest, 30 * 60 * 1000);
    if (rawSpan <= 6 * 60 * 60 * 1000) {
      bucketCount = 12;
      spanMs = rawSpan;
    } else if (rawSpan <= 48 * 60 * 60 * 1000) {
      bucketCount = 24;
      spanMs = rawSpan;
    } else {
      bucketCount = Math.min(30, Math.max(7, Math.ceil(rawSpan / (24 * 60 * 60 * 1000))));
      spanMs = rawSpan;
    }
  }
  const bucketMs = spanMs / bucketCount;
  const startAll = now - spanMs;
  const buckets: Bucket[] = Array.from({ length: bucketCount }, (_, i) => {
    const start = startAll + i * bucketMs;
    const d = new Date(start);
    const label =
      bucketMs <= 60 * 60 * 1000
        ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString([], { month: "short", day: "numeric" });
    return { start, label, total: 0, counts: {} };
  });
  for (const ev of events) {
    const t = new Date(ev.timestamp).getTime();
    if (!Number.isFinite(t) || t < startAll || t > now) continue;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - startAll) / bucketMs)));
    const b = buckets[idx];
    b.total += 1;
    b.counts[ev.type] = (b.counts[ev.type] ?? 0) + 1;
  }
  return buckets;
}

export interface ActivityPanelProps {
  overview: VizOverview | null;
  window: VizWindow;
  overviewError: string | null;
  loading: boolean;
  conversations: Conversation[];
  toolExecutions: ToolExecution[];
  onSelectEvent: (event: VizActivityEvent) => void;
  onRefresh: () => void;
}

export function ActivityPanel({
  overview,
  window: vizWindow,
  overviewError,
  loading,
  conversations,
  toolExecutions,
  onSelectEvent,
  onRefresh,
}: ActivityPanelProps) {
  const [range, setRange] = useState<ActivityRange>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [hoverBucket, setHoverBucket] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const first = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  const events = useMemo(() => overview?.activity.events ?? [], [overview]);

  const conversationMap = useMemo(() => {
    const m = new Map<number, Conversation>();
    for (const c of conversations) m.set(c.id, c);
    return m;
  }, [conversations]);

  const toolMap = useMemo(() => {
    const m = new Map<number, ToolExecution>();
    for (const t of toolExecutions) m.set(t.id, t);
    return m;
  }, [toolExecutions]);

  const rangeFiltered = useMemo(() => {
    const def = TIME_RANGES.find((r) => r.id === range);
    if (!def?.hours || nowMs === null) return events;
    const cutoff = nowMs - def.hours * 60 * 60 * 1000;
    return events.filter((e) => {
      const t = new Date(e.timestamp).getTime();
      return Number.isFinite(t) && t >= cutoff;
    });
  }, [events, range, nowMs]);

  const buckets = useMemo(
    () => buildBuckets(rangeFiltered, range, nowMs ?? 0),
    [rangeFiltered, range, nowMs]
  );
  const maxBucket = Math.max(1, ...buckets.map((b) => b.total));

  const availableTypes = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of rangeFiltered) counts[e.type] = (counts[e.type] ?? 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [rangeFiltered]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rangeFiltered.filter((e) => {
      if (typeFilter !== "all" && e.type !== typeFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.status.toLowerCase().includes(q) ||
        e.type.toLowerCase().includes(q)
      );
    });
  }, [rangeFiltered, typeFilter, query]);

  const status = overviewError
    ? "error"
    : loading && !overview
      ? "loading"
      : events.length === 0
        ? "empty"
        : "live";

  const activeFilter = typeFilter !== "all" || query.trim() !== "" || range !== "all";

  return (
    <DashPanel
      testId="activity-panel"
      eyebrow="AI activity"
      title="AI Activity Stream"
      subtitle="Every conversation, tool run and workspace record event recorded by this backend. Filter by time, category or free text; open a row for its recorded metadata."
      icon={Activity}
      accent="purple"
      source="api/visualizations/overview.activity + tools/executions + conversations"
      updatedAt={overview?.generated_at}
      status={status}
      statusLabel={
        overviewError
          ? "Source error"
          : status === "loading"
            ? "Loading"
            : `${pluralize(overview?.activity.total ?? 0, "event")} in ${vizWindow}`
      }
      onRetry={onRefresh}
      footer={
        <span>
          Loaded {events.length} of {overview?.activity.meta.feed_total ?? 0} recorded events
          {overview?.activity.meta.truncated ? " (bounded feed)" : ""}. Execution duration and agent
          IDs come from real tool-execution rows; models from conversation rows. Missing fields are
          shown as not recorded, never estimated.
        </span>
      }
    >
      {overviewError && !overview ? (
        <DashError testId="activity-error" message={overviewError} onRetry={onRefresh} />
      ) : loading && !overview ? (
        <LoadingPulse label="Loading recorded AI activity…" />
      ) : (
        <div className="space-y-4">
          {overviewError && (
            <div className="rounded-lg border border-viz-orange/30 bg-viz-orange/[0.07] px-3 py-2 text-[11px] text-viz-orange">
              Refresh failed: {overviewError}. Showing the last loaded activity snapshot.
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Activity time range">
              {TIME_RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`activity-range-${r.id}`}
                  onClick={() => setRange(r.id)}
                  aria-pressed={range === r.id}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60",
                    range === r.id
                      ? "border-viz-purple/45 bg-viz-purple/15 text-viz-purple"
                      : "border-white/[0.08] bg-white/[0.02] text-text-muted hover:text-text-primary"
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <label className="relative flex min-w-0 items-center lg:w-64">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-muted" aria-hidden />
              <span className="sr-only">Search activity</span>
              <input
                type="search"
                data-testid="activity-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, status, description…"
                className="dash-input w-full rounded-md border border-white/[0.09] bg-black/35 py-1.5 pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-muted/75 focus:border-viz-purple/50 focus:outline-none focus:ring-2 focus:ring-viz-purple/30"
              />
            </label>
          </div>

          {/* Timeline */}
          <div className="rounded-xl border border-white/[0.06] bg-black/25 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Event timeline
              </p>
              <span className="font-mono text-[10px] text-text-muted">
                {hoverBucket !== null && buckets[hoverBucket]
                  ? `${buckets[hoverBucket].label} · ${pluralize(buckets[hoverBucket].total, "event")}`
                  : `${pluralize(rangeFiltered.length, "event")} in range · ${buckets.length} buckets`}
              </span>
            </div>
            {events.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-white/[0.08] px-3 py-6 text-center text-[11px] text-text-muted">
                Nothing recorded yet — the timeline fills as conversations, tool runs and records
                are created.
              </p>
            ) : (
              <>
                <div className="mt-3 flex h-[120px] items-end gap-[3px]" data-testid="activity-timeline">
                  {buckets.map((b, i) => {
                    const h = b.total === 0 ? 0 : Math.max(4, (b.total / maxBucket) * 100);
                    const types = Object.keys(b.counts);
                    return (
                      <button
                        key={`${b.start}-${i}`}
                        type="button"
                        onMouseEnter={() => setHoverBucket(i)}
                        onMouseLeave={() => setHoverBucket(null)}
                        onFocus={() => setHoverBucket(i)}
                        onBlur={() => setHoverBucket(null)}
                        aria-label={`${b.label}: ${b.total} events`}
                        className="group relative flex h-full min-w-0 flex-1 flex-col justify-end rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-viz-purple/70"
                      >
                        <span
                          className="w-full overflow-hidden rounded-t-[2px] transition-opacity"
                          style={{
                            height: `${h}%`,
                            minHeight: b.total > 0 ? 4 : 1,
                            opacity: b.total === 0 ? 0.25 : hoverBucket === null || hoverBucket === i ? 1 : 0.55,
                            background:
                              types.length === 1
                                ? EVENT_COLORS[types[0]] ?? "#94a3b8"
                                : `linear-gradient(180deg, ${types
                                    .map((t) => EVENT_COLORS[t] ?? "#94a3b8")
                                    .join(", ")})`,
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[9px] text-text-muted">
                  <span>{buckets[0]?.label}</span>
                  <span>{buckets[Math.floor(buckets.length / 2)]?.label}</span>
                  <span>now</span>
                </div>
              </>
            )}
          </div>

          {/* Category filters */}
          {availableTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" data-testid="activity-type-filters">
              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                aria-pressed={typeFilter === "all"}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60",
                  typeFilter === "all"
                    ? "border-white/25 bg-white/[0.09] text-text-primary"
                    : "border-white/[0.07] bg-white/[0.02] text-text-muted hover:text-text-primary"
                )}
              >
                All types ({rangeFiltered.length})
              </button>
              {availableTypes.map(([type, count]) => {
                const active = typeFilter === type;
                const color = EVENT_COLORS[type] ?? "#94a3b8";
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setTypeFilter(active ? "all" : type)}
                    aria-pressed={active}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60"
                    style={{
                      borderColor: active ? `${color}88` : "rgba(255,255,255,0.07)",
                      backgroundColor: active ? `${color}1f` : "rgba(255,255,255,0.02)",
                      color: active ? "#e5e7eb" : "#9aa4b5",
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
                    {type} ({count})
                  </button>
                );
              })}
              {activeFilter && (
                <button
                  type="button"
                  data-testid="activity-clear-filters"
                  onClick={() => {
                    setRange("all");
                    setTypeFilter("all");
                    setQuery("");
                  }}
                  className="ml-auto inline-flex items-center gap-1 rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] text-text-secondary hover:text-text-primary"
                >
                  <X className="h-3 w-3" aria-hidden /> Reset filters
                </button>
              )}
            </div>
          )}

          {/* Event list */}
          {events.length === 0 ? (
            <DashEmpty
              testId="activity-empty"
              icon={Activity}
              title="No AI activity recorded yet"
              description="Start a conversation, create a workspace record or run a simulated tool. Real events will appear here automatically — nothing is pre-filled."
            />
          ) : filtered.length === 0 ? (
            <DashEmpty
              testId="activity-no-matches"
              icon={Search}
              title="No events match these filters"
              description="Widen the time range, choose another category or clear the search text."
              compact
              action={
                <button
                  type="button"
                  onClick={() => {
                    setRange("all");
                    setTypeFilter("all");
                    setQuery("");
                  }}
                  className="rounded-md border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-text-primary hover:border-viz-purple/40"
                >
                  Reset filters
                </button>
              }
            />
          ) : (
            <ul className="max-h-[380px] space-y-1.5 overflow-y-auto pr-1" data-testid="activity-list">
              {filtered.map((event) => {
                const Icon = EVENT_ICONS[event.type] ?? Activity;
                const color = EVENT_COLORS[event.type] ?? "#94a3b8";
                const conv = event.type === "conversation" && event.entity_id !== null ? conversationMap.get(event.entity_id) : undefined;
                const tool = event.type === "tool" && event.entity_id !== null ? toolMap.get(event.entity_id) : undefined;
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      data-testid={`activity-row-${event.id}`}
                      onClick={() => onSelectEvent(event)}
                      className="group flex w-full items-start gap-3 rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5 text-left transition-colors hover:border-viz-purple/30 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/55"
                    >
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                        style={{ borderColor: `${color}44`, backgroundColor: `${color}14`, color }}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate text-xs font-medium text-text-primary">
                            {event.title}
                          </span>
                          <span className="rounded border border-white/[0.08] bg-black/25 px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.08em] text-text-muted">
                            {event.type}
                          </span>
                          <span
                            className={cn(
                              "rounded-full border px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em]",
                              statusTone(event.status)
                            )}
                          >
                            {event.status}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-text-secondary">
                          {event.description || "No description recorded."}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-text-muted">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-2.5 w-2.5" aria-hidden />
                            {formatClock(event.timestamp)} · {relativeTimeFromNow(event.timestamp)}
                          </span>
                          {conv && <span>model {conv.model || "not recorded"}</span>}
                          {tool && (
                            <span>
                              duration{" "}
                              {tool.execution_time_ms !== null
                                ? `${tool.execution_time_ms} ms`
                                : "not recorded"}
                              {tool.agent_id !== null ? ` · agent #${tool.agent_id}` : ""}
                            </span>
                          )}
                        </span>
                      </span>
                      <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
            <SourceChip source="api/activity feed" updatedAt={overview?.activity.meta ? overview.generated_at : null} />
            <span>
              Latest event:{" "}
              {events.length > 0
                ? formatDateTime([...events].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0].timestamp)
                : "none recorded"}
            </span>
          </div>
        </div>
      )}
    </DashPanel>
  );
}
