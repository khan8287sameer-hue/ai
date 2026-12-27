"use client";

import { useCallback, useState } from "react";
import type { Conversation, Message } from "@/types";
import {
  sendChatMessage,
  stopGeneration,
  ChatStreamEvent,
} from "@/lib/api";

const initialDate = new Date();

export function useConversation() {
  const [conversations, setConversations] = useState<Conversation[]>([
    {
      id: "conv-1",
      title: "System architecture review",
      snippet: "Discussing the Phase 1 frontend layout and component structure.",
      updatedAt: new Date(initialDate.getTime() - 3600000),
      messageCount: 4,
    },
    {
      id: "conv-2",
      title: "Security model design",
      snippet: "Defining permission boundaries for the controlled execution engine.",
      updatedAt: new Date(initialDate.getTime() - 7200000),
      messageCount: 2,
    },
  ]);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    "conv-1"
  );
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "msg-1",
      conversationId: "conv-1",
      role: "assistant",
      content:
        "System initialized. Ollama runtime integration is active. Type a message to start a conversation with the local AI model.",
      createdAt: new Date(initialDate.getTime() - 3600000),
    },
  ]);

  const [isTyping, setIsTyping] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentRequestId, setCurrentRequestId] = useState<string | null>(null);

  const selectConversation = useCallback((id: string) => {
    setActiveConversationId(id);
    setIsTyping(false);
    setStreamError(null);
  }, []);

  const newConversation = useCallback(() => {
    const id = `conv-${Date.now()}`;
    const conv: Conversation = {
      id,
      title: "New conversation",
      snippet: "",
      updatedAt: new Date(),
      messageCount: 0,
    };
    setConversations((prev) => [conv, ...prev]);
    setActiveConversationId(id);
    setMessages([]);
    setIsTyping(false);
    setStreamError(null);
    setCurrentRequestId(null);
  }, []);

  const sendMessage = useCallback(
    async (content: string, model: string) => {
      if (!content.trim() || !activeConversationId || isTyping) return;

      const requestId = `req-${Date.now()}`;
      setCurrentRequestId(requestId);

      const userMessage: Message = {
        id: `msg-${Date.now()}`,
        conversationId: activeConversationId,
        role: "user",
        content: content.trim(),
        createdAt: new Date(),
      };

      setMessages((prev) => [...prev, userMessage]);

      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId
            ? {
                ...c,
                title: content.trim().slice(0, 50),
                updatedAt: new Date(),
                messageCount: c.messageCount + 1,
              }
            : c
        )
      );

      setIsTyping(true);
      setStreamError(null);

      // Create assistant message placeholder for streaming
      const assistantId = `msg-${Date.now()}-2`;
      const assistantMessage: Message = {
        id: assistantId,
        conversationId: activeConversationId,
        role: "assistant",
        content: "",
        createdAt: new Date(),
        streaming: true,
      };

      setMessages((prev) => [...prev, assistantMessage]);

      let accumulatedContent = "";

      try {
        await sendChatMessage(
          {
            request_id: requestId,
            model,
            messages: [
              ...messages.map((m) => ({ role: m.role, content: m.content })),
              { role: "user", content: content.trim() },
            ],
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
                m.id === assistantId ? { ...m, streaming: false } : m
              )
            );
            setConversations((prev) =>
              prev.map((c) =>
                c.id === activeConversationId
                  ? { ...c, messageCount: c.messageCount + 1 }
                  : c
              )
            );
          },
          (error: string) => {
            setStreamError(error);
            setIsTyping(false);
            setCurrentRequestId(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, streaming: false } : m
              )
            );
          }
        );
      } catch (err) {
        setStreamError(
          err instanceof Error ? err.message : "Unknown error"
        );
        setIsTyping(false);
        setCurrentRequestId(null);
      }
    },
    [activeConversationId, isTyping, messages]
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

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId
  );

  return {
    conversations,
    activeConversation,
    activeConversationId,
    messages,
    isTyping,
    streamError,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
  };
}
