"use client";

import { Terminal, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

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
        <div className="flex flex-col items-center justify-center text-center py-8">
          <div className="w-12 h-12 rounded-lg bg-surface border border-border flex items-center justify-center mb-4">
            <Terminal className="w-6 h-6 text-text-muted" />
          </div>
          <h3 className="text-sm font-semibold text-text-primary mb-2">
            No activity yet
          </h3>
          <p className="text-xs text-text-muted max-w-xs px-4">
            System activity and audit logs will appear here when the runtime
            and execution engine are integrated in future phases.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
