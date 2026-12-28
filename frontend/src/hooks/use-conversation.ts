"use client";

import { useCallback, useState } from "react";
import type { Message } from "@/types";
import {
  sendConversationMessage,
  stopConversationMessage,
  ChatStreamEvent,
} from "@/lib/api";

export function useConversation() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentRequestId, setCurrentRequestId] = useState<string | null>(null);
  const [currentConversationId, setCurrentConversationId] = useState<number | null>(null);

  const selectConversation = useCallback(
    async (conversationId: number) => {
      setCurrentConversationId(conversationId);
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
    setCurrentConversationId(null);
  }, []);

  const sendMessage = useCallback(
    async (
      conversationId: number,
      content: string,
      model: string
    ) => {
      if (!content.trim() || isTyping) return;

      const requestId = `req-${Date.now()}`;
      setCurrentRequestId(requestId);
      setCurrentConversationId(conversationId);

      setIsTyping(true);
      setStreamError(null);

      let accumulatedContent = "";

      try {
        // Create assistant placeholder
        const assistantId = Date.now();
        const assistantMessage: Message = {
          id: assistantId,
          conversation_id: conversationId,
          role: "assistant",
          content: "",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          status: "streaming",
          model,
          request_id: `${requestId}-assistant`,
          generation_metadata: {},
          streaming: true,
        };

        setMessages((prev) => [
          ...prev,
          {
            ...assistantMessage,
            content: "",
            streaming: true,
            status: "streaming",
          },
        ]);

        await sendConversationMessage(
          conversationId,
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
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: accumulatedContent }
                  : m
              )
            );
          },
          () => {
            setIsTyping(false);
            setCurrentRequestId(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, streaming: false, status: "completed" }
                  : m
              )
            );
          },
          (error: string) => {
            setStreamError(error);
            setIsTyping(false);
            setCurrentRequestId(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, streaming: false, status: "error" }
                  : m
              )
            );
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
    stopConversationMessage(currentConversationId!, currentRequestId).catch(() => {
      // Ignore stop errors
    });
    setIsTyping(false);
    setCurrentRequestId(null);
    setStreamError(null);
  }, [isTyping, currentRequestId, currentConversationId]);

  const deleteMessage = useCallback((messageId: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
  }, []);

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
    deleteMessage,
    clearError,
  };
}