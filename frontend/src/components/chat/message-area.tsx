"use client";

import { MessageCircle, AlertCircle, Loader2, StopCircle } from "lucide-react";
import { MessageBubble } from "@/components/chat/message-bubble";
import { Button } from "@/components/ui/button";
import type { Message } from "@/types";

interface MessageAreaProps {
  messages: Message[];
  isTyping: boolean;
  isLoading?: boolean;
  streamError: string | null;
  onStop: () => void;
  onCopy?: (content: string) => void;
  onDismissError?: () => void;
  onRegenerate?: (messageId: number) => void;
  onEdit?: (message: Message) => void;
  onDelete?: (messageId: number) => void;
}

export function MessageArea({
  messages,
  isTyping,
  isLoading = false,
  streamError,
  onStop,
  onCopy,
  onDismissError,
  onRegenerate,
  onEdit,
  onDelete,
}: MessageAreaProps) {
  if (isLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-neon-green" />
        <p className="text-sm text-text-muted">Loading conversation...</p>
      </div>
    );
  }

  if (messages.length === 0 && !isTyping && !streamError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-lg border border-border bg-surface">
          <MessageCircle className="h-8 w-8 text-text-muted" />
        </div>
        <h3 className="mb-2 text-lg font-semibold text-text-primary">
          Start a conversation
        </h3>
        <p className="max-w-sm text-text-muted">
          Type your first message below to chat with your local AI model.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {streamError && (
        <div className="flex items-start gap-3 rounded-lg border border-status-disconnected/30 bg-status-disconnected/10 p-4">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-disconnected" />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm text-text-primary">
              {streamError}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Check that Ollama is running and the model is installed.
            </p>
          </div>
          {onDismissError && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onDismissError}
              className="shrink-0"
            >
              Dismiss
            </Button>
          )}
        </div>
      )}

      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          message={msg}
          onCopy={onCopy}
          onRegenerate={onRegenerate}
          onEdit={onEdit}
          onDelete={onDelete}
        />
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
              <span>Generating...</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onStop}
              className="ml-auto"
            >
              <StopCircle className="w-4 h-4 text-text-muted" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
