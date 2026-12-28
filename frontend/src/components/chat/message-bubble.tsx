"use client";

import { cn } from "@/lib/utils";
import type { Message } from "@/types";
import { Copy, Edit, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MessageBubbleProps {
  message: Message;
  onEdit?: (message: Message) => void;
  onCopy?: (content: string) => void;
  onRegenerate?: (messageId: number) => void;
  onDelete?: (messageId: number) => void;
}

export function MessageBubble({
  message,
  onEdit,
  onCopy,
  onRegenerate,
  onDelete,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";

  return (
    <div
      className={cn(
        "group flex w-full max-w-[85%]",
        isUser ? "flex-row-reverse ml-auto" : "mr-auto"
      )}
    >
      <div
        className={cn(
          "relative rounded-lg p-4 max-w-[85%] break-words shadow-sm",
          isUser
            ? "bg-neon-green text-black-deep rounded-tr-none"
            : "bg-surface border border-border text-text-primary rounded-tl-none"
        )}
      >
        {isAssistant && (
          <div className="absolute -top-2 -left-2 flex items-center gap-1 px-1.5 py-0.5 rounded-bl-lg bg-surface border border-border border-t-0 border-l-0 text-xs font-mono text-text-muted">
            <span className="w-1.5 h-1.5 rounded-full bg-text-secondary"></span>
            Assistant
          </div>
        )}
        <div className="whitespace-pre-wrap break-words font-mono text-sm leading-relaxed">
          {message.content}
        </div>
        <div
          className={cn(
            "mt-2 text-[10px] uppercase tracking-wider",
            isUser ? "text-black-deep/60" : "text-text-muted"
          )}
        >
          {new Date(message.created_at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>

        {/* Action buttons (desktop hover) */}
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
          {isAssistant && onCopy && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onCopy(message.content)}
              aria-label="Copy message"
            >
              <Copy className="w-3 h-3" />
            </Button>
          )}
          {isAssistant && onRegenerate && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onRegenerate(message.id)}
              aria-label="Regenerate response"
            >
              <Send className="w-3 h-3" />
            </Button>
          )}
          {isUser && onEdit && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(message)}
              aria-label="Edit message"
            >
              <Edit className="w-3 h-3" />
            </Button>
          )}
          {isUser && onDelete && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDelete(message.id)}
              aria-label="Delete message"
            >
              <Trash2 className="w-3 h-3" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
