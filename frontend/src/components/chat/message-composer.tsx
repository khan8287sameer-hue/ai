"use client";

import React from "react";
import { Send, Plus, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

interface MessageComposerProps {
  onSend: (content: string) => void;
  isDisabled?: boolean;
}

export function MessageComposer({
  onSend,
  isDisabled = false,
}: MessageComposerProps) {
  const [content, setContent] = React.useState("");

  const handleSend = () => {
    if (!content.trim() || isDisabled) return;
    onSend(content);
    setContent("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  return (
    <div className="border-t border-border bg-black-deep/80 backdrop-blur p-4">
      <div className="max-w-4xl mx-auto flex gap-3">
        <Textarea
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            handleResize(e);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type a message... (Shift+Enter for new line)"
          disabled={isDisabled}
          rows={1}
          className="min-h-[48px]"
        />
        <div className="flex items-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {}}
            disabled
            aria-label="Attach file"
          >
            <Plus className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="sm" disabled aria-label="Voice input">
            <Mic className="w-4 h-4" />
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSend}
            disabled={!content.trim() || isDisabled}
            aria-label="Send message"
            title="Send message"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
