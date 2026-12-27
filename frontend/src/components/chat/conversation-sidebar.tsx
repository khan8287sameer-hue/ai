"use client";

import { Plus, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/lib/api";

interface ConversationSidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}

export function ConversationSidebar({
  conversations,
  activeId,
  onSelect,
  onNew,
}: ConversationSidebarProps) {
  return (
    <div className="h-full flex flex-col border-r border-border bg-graphite">
      <div className="p-4 border-b border-border">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Conversations
          </h3>
          <Button variant="ghost" size="sm" onClick={onNew}>
            <Plus className="w-3 h-3" />
          </Button>
        </div>
        <div className="relative">
          <input
            type="text"
            placeholder="Search conversations..."
            className="w-full h-8 rounded border border-border bg-black-deep px-2 py-1 text-xs placeholder:text-text-muted focus:border-neon-green focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-xs text-text-muted">
              No conversations yet. Start a new chat.
            </p>
          </div>
        ) : (
          conversations.map((conv) => (
            <button
              key={conv.id}
              onClick={() => onSelect(String(conv.id))}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                activeId === String(conv.id)
                  ? "bg-neon-green/10 text-neon-green border-l-2 border-neon-green"
                  : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
              )}
            >
              <div className="w-6 h-6 rounded bg-surface flex items-center justify-center shrink-0">
                <MessageCircle className="w-3 h-3 text-text-muted" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-text-primary truncate">
                  {conv.title}
                </p>
                <p className="text-xs text-text-muted truncate">
                  {conv.message_count} messages
                </p>
              </div>
              <span className="text-[10px] font-mono text-text-muted">
                {new Date(conv.updated_at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </button>
          ))
        )}
      </div>

      <div className="p-4 border-t border-border">
        <div className="flex items-center gap-3 px-2 py-2 rounded-lg border border-border/50 bg-black-deep/50">
          <div className="w-2 h-2 rounded-full bg-neon-green"></div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-text-primary">Runtime Status</p>
            <p className="text-[10px] text-text-muted">
              Ollama not connected
            </p>
          </div>
          <Badge variant="destructive" className="text-[10px]">
            Disconnected
          </Badge>
        </div>
      </div>
    </div>
  );
}
