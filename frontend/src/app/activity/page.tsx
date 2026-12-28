"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Activity,
  AlertCircle,
  BookOpen,
  Bot,
  FolderKanban,
  Info,
  MemoryStick,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Wrench,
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
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");

  const loadActivity = useCallback(async (type: string) => {
    try {
      const res = await getActivity(type, 200);
      setEvents(res.events);
      setCounts(res.counts || {});
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load activity feed"
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      await loadActivity(filter);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [filter, loadActivity]);

  const allCount = useMemo(
    () => Object.values(counts).reduce((sum, n) => sum + n, 0),
    [counts]
  );

  const handleRefresh = async () => {
    setError(null);
    setLoading(true);
    await loadActivity(filter);
    setLoading(false);
  };

  const filterCount = (value: string): number => {
    if (value === "all") return allCount;
    return counts[value] ?? 0;
  };

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Activity Logs"
          sectionSubtitle="Local audit feed aggregated from persisted records"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Activity Logs
                </h2>
                <p className="text-xs text-text-muted">
                  A live, newest-first feed of everything recorded in the local
                  database.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleRefresh()}
                disabled={loading}
              >
                <RefreshCw
                  className={cn("w-3 h-3", loading && "animate-spin")}
                />
                Refresh
              </Button>
            </div>

            {/* Honest capability note */}
            <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
              <p className="text-[11px] leading-relaxed text-text-secondary">
                Events are aggregated from real local records - tool
                executions, agent activity logs, conversations, knowledge
                documents, skills, memory entries, and projects. Nothing is
                sent off this machine.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {/* Type filters */}
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Filter activity by type"
            >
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

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    {filter === "all"
                      ? "Recent Activity"
                      : TYPE_META[filter]?.label ?? filter}
                  </CardTitle>
                  <span className="text-[11px] text-text-muted">
                    {total} event{total === 1 ? "" : "s"}
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                {loading && events.length === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-text-muted">Loading activity...</p>
                  </div>
                ) : events.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Activity className="w-12 h-12 text-text-muted mb-4" />
                    <h3 className="text-sm font-semibold text-text-primary mb-2">
                      No activity recorded
                    </h3>
                    <p className="text-xs text-text-muted max-w-xs px-4">
                      {filter === "all"
                        ? "Create conversations, run simulated tools, or add memory and knowledge entries to see activity here."
                        : "No events of this type have been recorded yet."}
                    </p>
                  </div>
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
                          className="flex items-start gap-3 rounded-lg border border-border/60 bg-black-deep/40 p-3"
                        >
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                            <Icon className="h-4 w-4 text-neon-green" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs font-medium text-text-primary break-words">
                                {event.title}
                              </p>
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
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
              </CardContent>
            </Card>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
