"use client";

import { cn } from "@/lib/utils";
import type { Message } from "@/types";

interface MessageBubbleProps {
  message: Message;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";

  return (
    <div
      className={cn(
        "flex w-full max-w-[85%]",
        isUser ? "flex-row-reverse ml-auto" : "mr-auto"
      )}
    >
      <div
        className={cn(
          "relative rounded-lg p-4 max-w-xs break-words shadow-sm",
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
        <div className="whitespace-pre-wrap font-mono text-sm leading-relaxed">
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
      </div>
    </div>
  );
}
