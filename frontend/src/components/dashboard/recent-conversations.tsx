"use client";

import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Conversation } from "@/lib/api";

interface RecentConversationsProps {
  conversations?: Conversation[];
}

export function RecentConversations({
  conversations = [],
}: RecentConversationsProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent Conversations</CardTitle>
      </CardHeader>
      <CardContent>
        {conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-8">
            <div className="w-12 h-12 rounded-lg bg-surface border border-border flex items-center justify-center mb-4">
              <MessageCircle className="w-6 h-6 text-text-muted" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">
              No conversations yet
            </h3>
            <p className="text-xs text-text-muted max-w-xs px-4">
              Start a new conversation in the AI Workspace. Conversations will
              appear here once created.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {conversations.slice(0, 5).map((conv) => (
              <Link
                key={conv.id}
                href={`/chat?c=${conv.id}`}
                className="flex items-start gap-3 p-3 rounded-lg border border-border/50 hover:bg-surface-hover transition-colors"
              >
                <div className="w-8 h-8 rounded bg-surface flex items-center justify-center shrink-0 mt-0.5">
                  <MessageCircle className="w-4 h-4 text-text-muted" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <h4 className="text-sm font-medium text-text-primary truncate">
                      {conv.title}
                    </h4>
                    <span className="text-[10px] font-mono text-text-muted">
                      {conv.message_count || 0} msgs
                    </span>
                  </div>
                  <p className="text-xs text-text-muted truncate mt-0.5">
                    {new Date(conv.updated_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
