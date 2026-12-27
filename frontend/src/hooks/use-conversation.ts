"use client";

import { useCallback, useState } from "react";
import type { Conversation, Message } from "@/types";
import {
  sendChatMessage,
  stopGeneration,
  ChatStreamEvent,
  getMessages,
  createMessage,
} from "@/lib/api";

export function useConversation() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentRequestId, setCurrentRequestId] = useState<string | null>(null);

  const selectConversation = useCallback(
    async (conversationId: number) => {
      try {
        const res = await getMessages(conversationId);
        setMessages(
          res.messages.map((m) => ({
            ...m,
            streaming: false,
          }))
        );
        setIsTyping(false);
        setStreamError(null);
        setCurrentRequestId(null);
      } catch (err) {
        setStreamError(err instanceof Error ? err.message : "Failed to load messages");
      }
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
      conversationId: number,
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
        // Persist user message
        await createMessage(
          conversationId,
          "user",
          content.trim(),
          model,
          requestId,
          "completed"
        );

        // Create assistant placeholder
        const assistantMsg = await createMessage(
          conversationId,
          "assistant",
          "",
          model,
          `${requestId}-assistant`,
          "streaming"
        );

        setMessages((prev) => [
          ...prev,
          {
            ...assistantMsg,
            content: "",
            streaming: true,
            status: "streaming",
          },
        ]);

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
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsg.id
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
                m.id === assistantMsg.id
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
                m.id === assistantMsg.id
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
    stopGeneration(currentRequestId).catch(() => {
      // Ignore stop errors
    });
    setIsTyping(false);
    setCurrentRequestId(null);
    setStreamError(null);
  }, [isTyping, currentRequestId]);

  const deleteMessage = useCallback((messageId: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
  }, []);

  const editAndResend = useCallback(
    (message: Message, conversationId: number, model: string) => {
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
      sendMessage(conversationId, message.content, model);
    },
    [sendMessage]
  );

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
    editAndResend,
    clearError,
  };
}
