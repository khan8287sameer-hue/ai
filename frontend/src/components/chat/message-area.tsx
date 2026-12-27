"use client";

import { MessageCircle, AlertCircle, Loader2 } from "lucide-react";
import { MessageBubble } from "@/components/chat/message-bubble";
import type { Message } from "@/types";

interface MessageAreaProps {
  messages: Message[];
  isTyping: boolean;
  error: string | null;
}

export function MessageArea({
  messages,
  isTyping,
  error,
}: MessageAreaProps) {
  if (messages.length === 0 && !isTyping && !error) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-8">
        <div className="w-16 h-16 rounded-lg bg-surface border border-border flex items-center justify-center mb-6">
          <MessageCircle className="w-8 h-8 text-text-muted" />
        </div>
        <h3 className="text-lg font-semibold text-text-primary mb-2">
          Start a conversation
        </h3>
        <p className="text-text-muted max-w-sm">
          Type your first message below. The AI runtime is not yet connected —
          your messages will be stored locally until Phase 2 integration.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {error && (
        <div className="flex items-center gap-3 p-4 rounded-lg border border-ef4444/30 bg-ef4444/10">
          <AlertCircle className="w-5 h-5 text-ef4444" />
          <div>
            <p className="text-sm text-text-primary">{error}</p>
            <p className="text-xs text-text-muted">
              Runtime connection will be available in Phase 2.
            </p>
          </div>
        </div>
      )}

      {messages.map((msg) => (
        <MessageBubble key={msg.id} message={msg} />
      ))}

      {isTyping && (
        <div className="flex w-full max-w-xs mr-auto">
          <div className="relative rounded-lg p-4 bg-surface border border-border text-text-primary shadow-sm">
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-bl-lg bg-surface border border-border border-t-0 border-l-0 text-xs font-mono text-text-muted">
              <span className="w-1.5 h-1.5 rounded-full bg-text-secondary"></span>
              Assistant
            </div>
            <div className="mt-2 flex items-center gap-1 text-text-secondary font-mono text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Thinking...</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
