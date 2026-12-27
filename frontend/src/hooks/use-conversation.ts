"use client";

import { useCallback, useState } from "react";
import type { Conversation, Message } from "@/types";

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
        "System initialized. Phase 1 frontend shell is active. Ollama runtime is not yet connected. How can I help you today?",
      createdAt: new Date(initialDate.getTime() - 3600000),
    },
  ]);

  const [isTyping, setIsTyping] = useState(false);

  const selectConversation = useCallback((id: string) => {
    setActiveConversationId(id);
    setIsTyping(false);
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
  }, []);

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim() || !activeConversationId) return;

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

      setTimeout(() => {
        setIsTyping(false);
      }, 1500);

      return userMessage;
    },
    [activeConversationId]
  );

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId
  );

  return {
    conversations,
    activeConversation,
    activeConversationId,
    messages,
    isTyping,
    selectConversation,
    newConversation,
    sendMessage,
  };
}
