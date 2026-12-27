"use client";

import { useCallback, useState, useEffect } from "react";
import type { SettingItem } from "@/types";
import { getSettings, updateSettings, resetSettings } from "@/lib/api";

export function useSettings() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSettings();
      setSettings(res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSettings();
  }, [loadSettings]);

  const update = useCallback(
    async (updates: Record<string, string>) => {
      try {
        const res = await updateSettings({ settings: updates });
        setSettings(res.settings);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update settings");
        throw err;
      }
    },
    []
  );

  const reset = useCallback(async () => {
    try {
      const res = await resetSettings();
      setSettings(res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset settings");
      throw err;
    }
  }, []);

  return {
    settings,
    loading,
    error,
    loadSettings,
    update,
    reset,
  };
}
