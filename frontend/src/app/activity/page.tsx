"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertCircle,
  Bot,
  FolderKanban,
  Info,
  MemoryStick,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Wrench,
  BookOpen,
  Terminal,
} from "lucide-react";
import { getActivity, type ActivityEvent } from "@/lib/api";

const TYPE_META: Record<
  string,
  { label: string; icon: React.ElementType; plural: string }
> = {
  tool: { label: "Tools", icon: Wrench, plural: "tool runs" },
  agent: { label: "Agents", icon: Bot, plural: "agent events" },
  conversation: {
    label: "Conversations",
    icon: MessageCircle,
    plural: "conversations",
  },
  knowledge: { label: "Knowledge", icon: BookOpen, plural: "documents" },
  skill: { label: "Skills", icon: Sparkles, plural: "skills" },
  memory: { label: "Memory", icon: MemoryStick, plural: "memories" },
  project: { label: "Projects", icon: FolderKanban, plural: "projects" },
  terminal: { label: "Terminal", icon: Terminal, plural: "terminal events" },
};

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All" },
  { value: "tool", label: "Tools" },
  { value: "agent", label: "Agents" },
  { value: "conversation", label: "Conversations" },
  { value: "knowledge", label: "Knowledge" },
  { value: "skill", label: "Skills" },
  { value: "memory", label: "Memory" },
  { value: "project", label: "Projects" },
  { value: "terminal", label: "Terminal" },
];

function statusVariant(
  status: string
): "success" | "destructive" | "secondary" | "warning" {
  if (status === "success") return "success";
  if (status === "error") return "destructive";
  if (status === "warning") return "warning";
  return "secondary";
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export default function ActivityPage() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");

  const loadActivity = useCallback(async (type: string) => {
    setError(null);
    try {
      const res = await getActivity(type, 200);
      setEvents(res.events);
      setCounts(res.counts || {});
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load activity feed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadActivity(filter);
    }, 0);
    return () => clearTimeout(id);
  }, [filter, loadActivity]);

  const handleRefresh = useCallback(async () => {
    setError(null);
    setLoading(true);
    await loadActivity(filter);
    setLoading(false);
  }, [filter, loadActivity]);

  const allCount = useMemo(
    () => Object.values(counts).reduce((sum, n) => sum + n, 0),
    [counts]
  );

  const filterCount = (value: string): number => {
    if (value === "all") return allCount;
    return counts[value] ?? 0;
  };

  const latest = events[0];

  return (
    <PageShell sectionTitle="Activity Logs" sectionSubtitle="Operations and Audit Centre">
      <div className="p-6">
        <PageHeader
          title="Operations & Audit Centre"
          subtitle="Chronological activity timeline aggregated from real persisted local records. Nothing is sent off this machine."
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Total events" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{total}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">recorded</p>
          </SectionCard>
          <SectionCard title="Latest" accent="cyan" padded={false} className="p-5">
            <span className={cn(
              "text-3xl font-mono font-bold",
              latest ? "text-text-primary" : "text-text-muted"
            )}>
              {latest ? formatTimestamp(latest.timestamp) : "—"}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">{latest ? latest.type : "none"}</p>
          </SectionCard>
          <SectionCard title="Categories" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{Object.keys(counts).length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">with events</p>
          </SectionCard>
          <SectionCard title="Export" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-secondary">—</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">not supported</p>
          </SectionCard>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Filters" description="Filter the activity timeline by event type.">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter activity by type">
            {FILTERS.map((item) => {
              const active = filter === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  data-testid={`activity-filter-${item.value}`}
                  onClick={() => {
                    setError(null);
                    setFilter(item.value);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? "border-neon-green/50 bg-neon-green/15 text-neon-green"
                      : "border-border bg-surface text-text-secondary hover:border-border-hover hover:text-text-primary"
                  )}
                >
                  {item.label}
                  <span className="font-mono text-[10px] opacity-75">
                    {filterCount(item.value)}
                  </span>
                </button>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard title="Activity timeline" description={`Newest-first feed of ${filterCount(filter)} event${filterCount(filter) !== 1 ? "s" : ""}.`}>
          {loading && events.length === 0 ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading activity…</p>
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              title="No activity recorded"
              description={
                filter === "all"
                  ? "Create conversations, run simulated tools, or add memory and knowledge entries to see activity here."
                  : `No ${filterCount(filter)} events of this type have been recorded yet.`
              }
              icon={Activity}
              accent="purple"
            />
          ) : (
            <ol className="space-y-2">
              {events.map((event) => {
                const meta = TYPE_META[event.type];
                const Icon = meta?.icon ?? Activity;
                return (
                  <li
                    key={event.id}
                    data-testid="activity-event"
                    data-event-type={event.type}
                    className="rounded-lg border border-border/60 bg-black-deep/40 p-3"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                      <Icon className="h-4 w-4 text-neon-green" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-medium text-text-primary break-words">
                          {event.title}
                        </p>
                        <Badge variant="secondary" className="text-[10px]">
                          {event.type}
                        </Badge>
                        <Badge
                          variant={statusVariant(event.status)}
                          className="text-[10px]"
                        >
                          {event.status}
                        </Badge>
                      </div>
                      {event.description && (
                        <p className="mt-0.5 break-words text-[11px] text-text-secondary">
                          {event.description}
                        </p>
                      )}
                      <p className="mt-1 text-[10px] text-text-muted">
                        {formatTimestamp(event.timestamp)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </SectionCard>

        <SectionCard
          title="About activity data"
          description="Events are aggregated from real local records — tool executions, agent activity, conversations, knowledge documents, skills, memory entries, and projects. Nothing is sent off this machine."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Terminal activity and approval events appear here when they occur.
              Export functionality requires backend support not yet
              implemented.
            </p>
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}
