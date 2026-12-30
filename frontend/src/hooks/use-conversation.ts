"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Message } from "@/types";
import {
  getMessages,
  sendConversationMessage,
  stopConversationMessage,
  type ChatStreamEvent,
} from "@/lib/api";

function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `req-${crypto.randomUUID()}`;
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ActiveRequest {
  requestId: string;
  conversationId: number;
  assistantTempId: number;
  stopped: boolean;
}

export function useConversation() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);

  const messagesRef = useRef<Message[]>([]);
  const activeRequestRef = useRef<ActiveRequest | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const loadMessages = useCallback(async (conversationId: number) => {
    const seq = ++loadSeqRef.current;
    activeRequestRef.current = null;
    setIsTyping(false);
    setStreamError(null);
    setIsLoadingMessages(true);
    setMessages([]);
    messagesRef.current = [];

    try {
      const res = await getMessages(conversationId, 500, 0);
      if (seq !== loadSeqRef.current) return;
      const loaded = res.messages
        .filter((m) => m.role !== "assistant" || m.content.trim().length > 0)
        .map((m) => ({ ...m, streaming: false }));
      setMessages(loaded);
      messagesRef.current = loaded;
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setStreamError(
        err instanceof Error ? err.message : "Failed to load messages"
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoadingMessages(false);
      }
    }
  }, []);

  const selectConversation = useCallback(
    async (conversationId: number) => {
      await loadMessages(conversationId);
    },
    [loadMessages]
  );

  const newConversation = useCallback(() => {
    loadSeqRef.current += 1;
    activeRequestRef.current = null;
    setMessages([]);
    messagesRef.current = [];
    setIsTyping(false);
    setIsLoadingMessages(false);
    setStreamError(null);
  }, []);

  const sendMessage = useCallback(
    async (
      conversationId: number,
      content: string,
      model: string,
      providerId?: number | null
    ) => {
      const trimmed = content.trim();
      if (!trimmed || activeRequestRef.current) return;

      const requestId = createRequestId();
      const now = new Date().toISOString();
      const seqAtSend = loadSeqRef.current;

      // Persisted history plus the new user turn.
      const history = messagesRef.current
        .filter(
          (m) =>
            (m.role === "user" || m.role === "assistant") &&
            m.content.trim().length > 0 &&
            !m.streaming
        )
        .map((m) => ({ role: m.role, content: m.content }));

      const userTempId = -Date.now();
      const assistantTempId = userTempId - 1;

      const userMessage: Message = {
        id: userTempId,
        conversation_id: conversationId,
        role: "user",
        content: trimmed,
        created_at: now,
        updated_at: now,
        status: "completed",
        model,
        request_id: requestId,
        generation_metadata: {},
      };
      const assistantMessage: Message = {
        id: assistantTempId,
        conversation_id: conversationId,
        role: "assistant",
        content: "",
        created_at: now,
        updated_at: now,
        status: "streaming",
        model,
        request_id: `${requestId}-assistant`,
        generation_metadata: {},
        streaming: true,
      };

      const active: ActiveRequest = {
        requestId,
        conversationId,
        assistantTempId,
        stopped: false,
      };
      activeRequestRef.current = active;

      setIsTyping(true);
      setStreamError(null);

      const base = messagesRef.current.filter((m) => !m.streaming);
      const optimistic = [...base, userMessage, assistantMessage];
      setMessages(optimistic);
      messagesRef.current = optimistic;

      let accumulated = "";
      const isCurrent = () =>
        activeRequestRef.current?.requestId === requestId;

      const updateAssistant = (patch: Partial<Message>) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTempId ? { ...m, ...patch } : m
          )
        );
      };

      const syncFromServer = () => {
        if (seqAtSend !== loadSeqRef.current) return;
        getMessages(conversationId, 500, 0)
          .then((res) => {
            if (seqAtSend !== loadSeqRef.current) return;
            if (activeRequestRef.current) return; // a newer send started
            const loaded = res.messages
              .filter(
                (m) => m.role !== "assistant" || m.content.trim().length > 0
              )
              .map((m) => ({
                ...m,
                streaming: false,
              }));
            setMessages(loaded);
            messagesRef.current = loaded;
          })
          .catch(() => {
            // Keep the locally streamed content if the refresh fails.
          });
      };

      try {
        const streamBody = {
          request_id: requestId,
          model,
          provider_id: providerId ?? null,
          messages: [...history, { role: "user", content: trimmed }],
          temperature: 0.7,
          context_length: 4096,
          max_tokens: 2048,
          stream: true,
        } as {
          request_id: string;
          model: string;
          provider_id: number | null;
          messages: { role: string; content: string }[];
          temperature: number;
          context_length: number;
          max_tokens: number;
          stream: boolean;
        };

        await sendConversationMessage(
          conversationId,
          streamBody as Parameters<typeof sendConversationMessage>[1],
          (event: ChatStreamEvent) => {
            if (!isCurrent() || active.stopped || !event.content) return;
            accumulated += event.content;
            updateAssistant({
              content: accumulated,
              updated_at: new Date().toISOString(),
            });
          },
          () => {
            if (!isCurrent()) return;
            const wasStopped = active.stopped;
            activeRequestRef.current = null;
            setIsTyping(false);
            updateAssistant({
              streaming: false,
              status: wasStopped ? "stopped" : "completed",
            });
            syncFromServer();
          },
          (error: string) => {
            if (!isCurrent()) return;
            const wasStopped = active.stopped;
            activeRequestRef.current = null;
            setIsTyping(false);
            if (!wasStopped) {
              setStreamError(error);
            }
            updateAssistant({
              streaming: false,
              status: wasStopped ? "stopped" : "error",
            });
            syncFromServer();
          }
        );
      } catch (err) {
        if (isCurrent()) {
          activeRequestRef.current = null;
          setIsTyping(false);
          setStreamError(
            err instanceof Error ? err.message : "Unknown error"
          );
          updateAssistant({ streaming: false, status: "error" });
        }
      }
    },
    []
  );

  const stop = useCallback(() => {
    const active = activeRequestRef.current;
    if (!active || active.stopped) return;
    active.stopped = true;

    setIsTyping(false);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === active.assistantTempId
          ? { ...m, streaming: false, status: "stopped" }
          : m
      )
    );

    stopConversationMessage(active.conversationId, active.requestId).catch(
      () => {
        // The stream may still complete; the completion callback will sync
        // the persisted message from the backend.
      }
    );
  }, []);

  const clearError = useCallback(() => {
    setStreamError(null);
  }, []);

  return {
    messages,
    isTyping,
    streamError,
    isLoadingMessages,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
    clearError,
  };
}
