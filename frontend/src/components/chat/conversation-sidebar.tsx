"use client";

import { useMemo, useState } from "react";
import { Plus, MessageCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types";

interface ConversationSidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  loading?: boolean;
  runtimeConnected?: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
}

export function ConversationSidebar({
  conversations,
  activeId,
  loading = false,
  runtimeConnected = false,
  onSelect,
  onNew,
}: ConversationSidebarProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) =>
      conv.title.toLowerCase().includes(q)
    );
  }, [conversations, query]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-graphite">
      <div className="shrink-0 border-b border-border p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Conversations
          </h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={onNew}
            aria-label="New conversation"
            title="New conversation"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="h-8 w-full rounded border border-border bg-black-deep py-1 pl-7 pr-2 text-xs placeholder:text-text-muted focus:border-neon-green focus:outline-none"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {loading && conversations.length === 0 ? (
          <p className="py-8 text-center text-xs text-text-muted">
            Loading conversations...
          </p>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-text-muted">
              {conversations.length === 0
                ? "No conversations yet. Start a new chat."
                : "No conversations match your search."}
            </p>
          </div>
        ) : (
          filtered.map((conv) => {
            const isActive = activeId === String(conv.id);
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(String(conv.id))}
                aria-current={isActive ? "true" : undefined}
                title={conv.title}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  isActive
                    ? "border-l-2 border-neon-green bg-neon-green/10 text-neon-green"
                    : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                )}
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-surface">
                  <MessageCircle className="h-3 w-3 text-text-muted" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-text-primary">
                    {conv.title}
                  </p>
                  <p className="truncate text-xs text-text-muted">
                    {conv.message_count} messages
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-text-muted">
                  {new Date(conv.updated_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="shrink-0 border-t border-border p-4">
        <div className="flex items-center gap-3 rounded-lg border border-border/50 bg-black-deep/50 px-2 py-2">
          <div
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              runtimeConnected ? "bg-neon-green" : "bg-status-disconnected"
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-text-primary">
              Runtime Status
            </p>
            <p className="truncate text-[10px] text-text-muted">
              {runtimeConnected ? "Ollama connected" : "Ollama not connected"}
            </p>
          </div>
          <Badge
            variant={runtimeConnected ? "success" : "destructive"}
            className="shrink-0 text-[10px]"
          >
            {runtimeConnected ? "Connected" : "Disconnected"}
          </Badge>
        </div>
      </div>
    </div>
  );
}
