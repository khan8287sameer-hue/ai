"use client";

import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const CONVERSATIONS = [
  {
    id: "conv-1",
    title: "System architecture review",
    snippet: "Discussing Phase 1 frontend layout and component structure.",
    updated: "2h ago",
    messageCount: 4,
  },
  {
    id: "conv-2",
    title: "Security model design",
    snippet: "Defining permission boundaries for the execution engine.",
    updated: "5h ago",
    messageCount: 2,
  },
];

export function RecentConversations() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent Conversations</CardTitle>
      </CardHeader>
      <CardContent>
        {CONVERSATIONS.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-text-muted">No recent conversations.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {CONVERSATIONS.map((conv) => (
              <div
                key={conv.id}
                className="flex items-start gap-3 p-3 rounded-lg border border-border/50 hover:bg-surface-hover cursor-pointer transition-colors"
              >
                <div className="w-8 h-8 rounded bg-surface flex items-center justify-center shrink-0 mt-0.5">
                  <MessageCircle className="w-4 h-4 text-text-muted" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <h4 className="text-sm font-medium text-text-primary truncate">
                      {conv.title}
                    </h4>
                    <Badge variant="secondary" className="text-[10px]">
                      {conv.messageCount} msgs
                    </Badge>
                  </div>
                  <p className="text-xs text-text-muted truncate mt-0.5">
                    {conv.snippet}
                  </p>
                  <p className="text-xs font-mono text-text-muted mt-1">
                    {conv.updated}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
