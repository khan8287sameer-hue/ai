"use client";

import { useCallback, useState } from "react";
import type { BackupInfo } from "@/types";
import { getBackups, createBackup, restoreBackup } from "@/lib/api";

export function useBackup() {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getBackups();
      setBackups(res.backups);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load backups");
    } finally {
      setLoading(false);
    }
  }, []);

  const create = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const backup = await createBackup();
      setBackups((prev) => [backup, ...prev]);
      return backup;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create backup");
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const restore = useCallback(
    async (filename: string) => {
      setLoading(true);
      setError(null);
      try {
        await restoreBackup(filename);
        await loadBackups();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to restore backup");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [loadBackups]
  );

  return {
    backups,
    loading,
    error,
    loadBackups,
    create,
    restore,
  };
}
