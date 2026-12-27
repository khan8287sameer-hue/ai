"use client";

import { useCallback, useState, useEffect } from "react";
import type { Conversation, Message } from "@/types";
import {
  getConversations,
  createConversation,
  getConversation,
  updateConversation,
  deleteConversation,
  getMessages,
  createProjectConversation,
} from "@/lib/api";

export function useConversations(projectId?: number) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getConversations(projectId);
      setConversations(res.conversations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversations");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadConversations();
  }, [loadConversations]);

  const create = useCallback(
    async (title: string, model?: string) => {
      try {
        const conv = await createConversation({ title, model, project_id: projectId });
        setConversations((prev) => [conv, ...prev]);
        return conv;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create conversation");
        throw err;
      }
    },
    [projectId]
  );

  const update = useCallback(
    async (id: number, data: { title?: string; model?: string; archived?: boolean }) => {
      try {
        const conv = await updateConversation(id, data);
        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, ...conv } : c))
        );
        return conv;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update conversation");
        throw err;
      }
    },
    []
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteConversation(id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete conversation");
        throw err;
      }
    },
    []
  );

  const loadMessages = useCallback(
    async (conversationId: number) => {
      try {
        const res = await getMessages(conversationId);
        return res.messages;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load messages");
        throw err;
      }
    },
    []
  );

  return {
    conversations,
    loading,
    error,
    loadConversations,
    create,
    update,
    remove,
    loadMessages,
  };
}

export function useProjectConversations(projectId: number) {
  return useConversations(projectId);
}
