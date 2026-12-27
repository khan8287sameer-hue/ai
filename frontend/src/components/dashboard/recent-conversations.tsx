"use client";

import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function RecentConversations() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent Conversations</CardTitle>
      </CardHeader>
      <CardContent>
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
      </CardContent>
    </Card>
  );
}
