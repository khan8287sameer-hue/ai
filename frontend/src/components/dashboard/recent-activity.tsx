"use client";

import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Bot,
  FolderKanban,
  MemoryStick,
  MessageCircle,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityEvent } from "@/lib/api";

const ICONS: Record<string, React.ElementType> = {
  tool: Wrench,
  agent: Bot,
  conversation: MessageCircle,
  knowledge: BookOpen,
  skill: Sparkles,
  memory: MemoryStick,
  project: FolderKanban,
};

interface RecentActivityProps {
  events?: ActivityEvent[];
  loading?: boolean;
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString();
}

export function RecentActivity({
  events = [],
  loading = false,
}: RecentActivityProps) {
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Recent Activity</CardTitle>
          <Link
            href="/activity"
            className="flex shrink-0 items-center gap-1 text-xs text-text-muted transition-colors hover:text-text-primary"
          >
            View all
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {loading && events.length === 0 ? (
          <p className="py-8 text-center text-xs text-text-muted">
            Loading activity...
          </p>
        ) : events.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center py-8">
            <div className="w-12 h-12 rounded-lg bg-surface border border-border flex items-center justify-center mb-4">
              <Activity className="w-6 h-6 text-text-muted" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">
              No activity yet
            </h3>
            <p className="text-xs text-text-muted max-w-xs px-4">
              Conversations, memories, knowledge documents, and simulated tool
              runs will show up here as you use the platform.
            </p>
          </div>
        ) : (
          <ul className="space-y-2" data-testid="dashboard-recent-activity">
            {events.slice(0, 5).map((event) => {
              const Icon = ICONS[event.type] ?? Activity;
              return (
                <li
                  key={event.id}
                  className="flex items-start gap-2.5 rounded-lg border border-border/60 bg-black-deep/40 p-2.5"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                    <Icon className="h-3.5 w-3.5 text-neon-green" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-text-primary">
                      {event.title}
                    </p>
                    {event.description && (
                      <p className="truncate text-[11px] text-text-muted">
                        {event.description}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-text-muted">
                    {formatWhen(event.timestamp)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
