"use client";

import { Terminal, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityItem } from "@/types";

const ACTIVITIES: ActivityItem[] = [
  {
    id: "act-1",
    action: "Application initialized",
    target: "elevyn.log frontend",
    timestamp: new Date(Date.now() - 300000),
    status: "success",
  },
  {
    id: "act-2",
    action: "Health endpoint verified",
    target: "GET /api/health",
    timestamp: new Date(Date.now() - 900000),
    status: "success",
  },
  {
    id: "act-3",
    action: "Ollama connection attempt",
    target: "127.0.0.1:11434",
    timestamp: new Date(Date.now() - 1800000),
    status: "warning",
  },
  {
    id: "act-4",
    action: "Backend started",
    target: "uvicorn main:app",
    timestamp: new Date(Date.now() - 3600000),
    status: "info",
  },
];

export function RecentActivity() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Recent Activity</CardTitle>
          <button className="text-xs text-text-muted hover:text-text-primary flex items-center gap-1">
            <RefreshCw className="w-3 h-3" />
            Refresh
          </button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {ACTIVITIES.map((activity) => (
            <div
              key={activity.id}
              className="flex items-start gap-3 p-3 rounded-lg bg-graphite/50 border border-border/50"
            >
              <div className="w-8 h-8 rounded bg-surface flex items-center justify-center shrink-0">
                <Terminal className="w-4 h-4 text-text-muted" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-text-primary">
                  {activity.action}
                  <span className="ml-2 text-xs font-mono text-text-muted">
                    {activity.target}
                  </span>
                </p>
                <p className="text-xs text-text-muted">{activity.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
              </div>
              <span className="text-xs font-mono uppercase tracking-tighter px-2 py-1 rounded bg-surface border border-border/50">
                {activity.status}
              </span>
            </div>
          ))}
          <div className="pt-3 border-t border-border/50">
            <p className="text-xs text-text-muted text-center">
              No recent AI activity. Runtime integration begins in Phase 2.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
