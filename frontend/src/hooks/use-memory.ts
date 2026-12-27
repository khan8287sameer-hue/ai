"use client";

import { useCallback, useState, useEffect } from "react";
import type { MemoryEntry } from "@/types";
import {
  getMemories,
  createMemory,
  getMemory,
  updateMemory,
  deleteMemory,
  clearMemories,
  retrieveMemories,
  searchMemories,
} from "@/lib/api";

export function useMemory(projectId?: number) {
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrievalEnabled, setRetrievalEnabled] = useState(true);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getMemories(projectId);
      setMemories(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load memories");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMemories();
  }, [loadMemories]);

  const create = useCallback(
    async (data: { content: string; category?: string; source?: string; importance?: number }) => {
      try {
        const mem = await createMemory({
          content: data.content,
          category: data.category,
          source: data.source,
          importance: data.importance,
          project_id: projectId,
        });
        setMemories((prev) => [mem, ...prev]);
        return mem;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create memory");
        throw err;
      }
    },
    [projectId]
  );

  const update = useCallback(
    async (id: number, data: { content?: string; category?: string; source?: string; importance?: number }) => {
      try {
        const mem = await updateMemory(id, data);
        setMemories((prev) =>
          prev.map((m) => (m.id === id ? { ...m, ...mem } : m))
        );
        return mem;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update memory");
        throw err;
      }
    },
    []
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteMemory(id);
        setMemories((prev) => prev.filter((m) => m.id !== id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete memory");
        throw err;
      }
    },
    []
  );

  const clear = useCallback(async () => {
    try {
      await clearMemories(projectId);
      setMemories([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear memories");
      throw err;
    }
  }, [projectId]);

  const retrieve = useCallback(
    async (limit?: number) => {
      try {
        return await retrieveMemories(projectId, limit);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to retrieve memories");
        throw err;
      }
    },
    [projectId]
  );

  const search = useCallback(
    async (query: string, limit?: number) => {
      try {
        const res = await searchMemories(query, projectId, limit);
        return res.memories;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to search memories");
        throw err;
      }
    },
    [projectId]
  );

  return {
    memories,
    loading,
    error,
    retrievalEnabled,
    setRetrievalEnabled,
    loadMemories,
    create,
    update,
    remove,
    clear,
    retrieve,
    search,
  };
}
