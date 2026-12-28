"use client";

import { useCallback, useState, useEffect } from "react";
import type { MemoryEntry } from "@/types";
import {
  getMemories,
  createMemory,
  updateMemory,
  deleteMemory,
  clearMemories,
  retrieveMemories,
  searchMemories,
  getSettings,
  updateSettings,
} from "@/lib/api";

export function useMemory(projectId?: number) {
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mirrors the persisted `memory_retrieval_enabled` application setting.
  const [retrievalEnabled, setRetrievalEnabledState] = useState(true);
  const [retrievalSaving, setRetrievalSaving] = useState(false);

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

  // Load the persisted retrieval setting from the backend.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await getSettings();
        const value = res.settings.memory_retrieval_enabled;
        if (cancelled || value === undefined) return;
        setRetrievalEnabledState(value === "true");
      } catch {
        // Keep the default (enabled) if settings cannot be loaded.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setRetrievalEnabled = useCallback(async (enabled: boolean) => {
    setRetrievalSaving(true);
    setError(null);
    try {
      const res = await updateSettings({
        settings: { memory_retrieval_enabled: String(enabled) },
      });
      const value = res.settings.memory_retrieval_enabled;
      setRetrievalEnabledState(value === undefined ? enabled : value === "true");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to update memory retrieval setting"
      );
      throw err;
    } finally {
      setRetrievalSaving(false);
    }
  }, []);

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
    retrievalSaving,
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
