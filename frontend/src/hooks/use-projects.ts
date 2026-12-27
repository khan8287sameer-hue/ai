"use client";

import { useCallback, useState, useEffect } from "react";
import type { Project } from "@/types";
import {
  getProjects,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  getProjectConversations,
  createProjectConversation,
} from "@/lib/api";

export function useProjects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getProjects();
      setProjects(res.projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadProjects();
  }, [loadProjects]);

  const create = useCallback(
    async (data: { name: string; description?: string; instructions?: string; default_model?: string }) => {
      try {
        const proj = await createProject(data);
        setProjects((prev) => [proj, ...prev]);
        return proj;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create project");
        throw err;
      }
    },
    []
  );

  const update = useCallback(
    async (id: number, data: { name?: string; description?: string; instructions?: string; default_model?: string }) => {
      try {
        const proj = await updateProject(id, data);
        setProjects((prev) =>
          prev.map((p) => (p.id === id ? { ...p, ...proj } : p))
        );
        return proj;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update project");
        throw err;
      }
    },
    []
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteProject(id);
        setProjects((prev) => prev.filter((p) => p.id !== id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete project");
        throw err;
      }
    },
    []
  );

  const loadConversations = useCallback(
    async (projectId: number) => {
      try {
        return await getProjectConversations(projectId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load project conversations");
        throw err;
      }
    },
    []
  );

  const createInProject = useCallback(
    async (projectId: number, data: { title?: string; model?: string }) => {
      try {
        return await createProjectConversation(projectId, data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create conversation in project");
        throw err;
      }
    },
    []
  );

  return {
    projects,
    loading,
    error,
    loadProjects,
    create,
    update,
    remove,
    loadConversations,
    createInProject,
  };
}
