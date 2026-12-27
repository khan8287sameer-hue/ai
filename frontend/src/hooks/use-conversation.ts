"use client";

import { useCallback, useState } from "react";
import type { Conversation, Message } from "@/types";
import {
  sendChatMessage,
  stopGeneration,
  ChatStreamEvent,
} from "@/lib/api";

export function useConversation() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentRequestId, setCurrentRequestId] = useState<string | null>(null);

  const selectConversation = useCallback(
    (conversationId: number, storedMessages: Message[]) => {
      setMessages(
        storedMessages.map((m) => ({
          ...m,
          streaming: false,
        }))
      );
      setIsTyping(false);
      setStreamError(null);
      setCurrentRequestId(null);
    },
    []
  );

  const newConversation = useCallback(() => {
    setMessages([]);
    setIsTyping(false);
    setStreamError(null);
    setCurrentRequestId(null);
  }, []);

  const sendMessage = useCallback(
    async (
      content: string,
      model: string
    ) => {
      if (!content.trim() || isTyping) return;

      const requestId = `req-${Date.now()}`;
      setCurrentRequestId(requestId);

      setIsTyping(true);
      setStreamError(null);

      let accumulatedContent = "";

      try {
        await sendChatMessage(
          {
            request_id: requestId,
            model,
            messages: [...messages.map((m) => ({ role: m.role, content: m.content }))].concat({
              role: "user",
              content: content.trim(),
            }),
            temperature: 0.7,
            context_length: 4096,
            max_tokens: 2048,
            stream: true,
          },
          (event: ChatStreamEvent) => {
            accumulatedContent += event.content || "";
          },
          () => {
            setIsTyping(false);
            setCurrentRequestId(null);
          },
          (error: string) => {
            setStreamError(error);
            setIsTyping(false);
            setCurrentRequestId(null);
          }
        );
      } catch (err) {
        setStreamError(err instanceof Error ? err.message : "Unknown error");
        setIsTyping(false);
        setCurrentRequestId(null);
      }
    },
    [isTyping, messages]
  );

  const stop = useCallback(() => {
    if (!isTyping || !currentRequestId) return;
    stopGeneration(currentRequestId).catch(() => {
      // Ignore stop errors
    });
    setIsTyping(false);
    setCurrentRequestId(null);
    setStreamError(null);
  }, [isTyping, currentRequestId]);

  const clearError = useCallback(() => {
    setStreamError(null);
  }, []);

  return {
    messages,
    isTyping,
    streamError,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
    clearError,
  };
}
