"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addAcademyBookmark,
  deleteAcademyLessonProgress,
  dismissAcademyOnboarding,
  emptyAcademyState,
  getAcademyState,
  openAcademyOnboarding,
  recordAcademyRecentlyViewed,
  removeAcademyBookmark,
  resetAcademyOnboarding,
  startAcademyTour,
  updateAcademyLessonProgress,
  updateAcademyTour,
  type AcademyModuleProgress,
  type AcademyOnboardingState,
  type AcademyState,
  type AcademyTourState,
} from "@/lib/academy/client";

export type AcademyActionReason =
  | "maybe_later"
  | "start_tour"
  | "explore_academy"
  | "closed";

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function useAcademyState(options: { enabled?: boolean } = {}) {
  const { enabled = true } = options;
  const [state, setState] = useState<AcademyState>(() => emptyAcademyState());
  const [loading, setLoading] = useState(enabled);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const next = await getAcademyState();
      if (!mountedRef.current) return;
      setState(next);
      setError(null);
      setLoaded(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        errorMessage(
          err,
          "Could not load Academy state from the local backend."
        )
      );
      setLoaded(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const next = await getAcademyState();
        if (cancelled) return;
        setState(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          errorMessage(
            err,
            "Could not load Academy state from the local backend."
          )
        );
      } finally {
        if (!cancelled) {
          setLoaded(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const applyModuleProgress = useCallback(
    (moduleId: string, progress: AcademyModuleProgress) => {
      setState((prev) => ({
        ...prev,
        progress: {
          ...prev.progress,
          [moduleId]: {
            module_id: progress.module_id,
            completed_lesson_ids: progress.completed_lesson_ids,
            completed_count: progress.completed_count,
            lessons: progress.lessons,
            updated_at: progress.updated_at,
          },
        },
      }));
    },
    []
  );

  const setLessonCompleted = useCallback(
    async (
      moduleId: string,
      lessonId: string,
      completed: boolean,
      timeSpentSeconds = 0
    ) => {
      setSaving(true);
      setActionError(null);
      try {
        const result = await updateAcademyLessonProgress(
          moduleId,
          lessonId,
          completed,
          timeSpentSeconds
        );
        if (!mountedRef.current) return result;
        applyModuleProgress(moduleId, result);
        return result;
      } catch (err) {
        if (mountedRef.current) {
          setActionError(
            errorMessage(err, "Could not save lesson progress.")
          );
        }
        throw err;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [applyModuleProgress]
  );

  const resetLessonProgress = useCallback(
    async (moduleId: string, lessonId: string) => {
      setSaving(true);
      setActionError(null);
      try {
        const result = await deleteAcademyLessonProgress(moduleId, lessonId);
        if (!mountedRef.current) return result;
        applyModuleProgress(moduleId, result);
        return result;
      } catch (err) {
        if (mountedRef.current) {
          setActionError(
            errorMessage(err, "Could not reset lesson progress.")
          );
        }
        throw err;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [applyModuleProgress]
  );

  const toggleBookmark = useCallback(
    async (moduleId: string, shouldBookmark?: boolean) => {
      setSaving(true);
      setActionError(null);
      const currentlyBookmarked = state.bookmarks.includes(moduleId);
      const target =
        typeof shouldBookmark === "boolean"
          ? shouldBookmark
          : !currentlyBookmarked;
      try {
        if (target) {
          await addAcademyBookmark(moduleId);
        } else {
          await removeAcademyBookmark(moduleId);
        }
        if (!mountedRef.current) return target;
        setState((prev) => {
          const set = new Set(prev.bookmarks);
          if (target) set.add(moduleId);
          else set.delete(moduleId);
          return { ...prev, bookmarks: Array.from(set) };
        });
        return target;
      } catch (err) {
        if (mountedRef.current) {
          setActionError(errorMessage(err, "Could not update bookmark."));
        }
        throw err;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [state.bookmarks]
  );

  const trackRecentlyViewed = useCallback(async (moduleId: string) => {
    try {
      const result = await recordAcademyRecentlyViewed(moduleId);
      if (!mountedRef.current) return;
      setState((prev) => ({
        ...prev,
        recently_viewed: result.recently_viewed,
        recently_viewed_items: result.items,
      }));
    } catch {
      // Viewing history is non-critical; keep the page usable if it fails.
    }
  }, []);

  const applyOnboarding = useCallback(
    (onboarding: AcademyOnboardingState) => {
      setState((prev) => ({ ...prev, onboarding }));
    },
    []
  );

  const handleDismissOnboarding = useCallback(
    async (reason: AcademyActionReason = "maybe_later") => {
      setActionError(null);
      try {
        const result = await dismissAcademyOnboarding(reason);
        if (!mountedRef.current) return;
        const next = result.onboarding ?? result;
        applyOnboarding(next);
      } catch (err) {
        if (mountedRef.current) {
          setActionError(
            errorMessage(err, "Could not save the welcome dismissal.")
          );
        }
        throw err;
      }
    },
    [applyOnboarding]
  );

  const handleOpenOnboarding = useCallback(async () => {
    setActionError(null);
    try {
      const result = await openAcademyOnboarding();
      if (!mountedRef.current) return;
      const next = result.onboarding ?? result;
      applyOnboarding(next);
      return next;
    } catch (err) {
      if (mountedRef.current) {
        setActionError(errorMessage(err, "Could not record welcome popup open."));
      }
      throw err;
    }
  }, [applyOnboarding]);

  const handleResetOnboarding = useCallback(async () => {
    setActionError(null);
    try {
      const result = await resetAcademyOnboarding();
      if (!mountedRef.current) return;
      const next = result.onboarding ?? result;
      applyOnboarding(next);
      return next;
    } catch (err) {
      if (mountedRef.current) {
        setActionError(errorMessage(err, "Could not reset welcome popup."));
      }
      throw err;
    }
  }, [applyOnboarding]);

  const applyTour = useCallback((tour: AcademyTourState) => {
    setState((prev) => ({
      ...prev,
      tours: { ...prev.tours, [tour.tour_id]: tour },
    }));
  }, []);

  const handleStartTour = useCallback(
    async (tourId: string, totalSteps: number) => {
      setActionError(null);
      try {
        const tour = await startAcademyTour(tourId, totalSteps);
        if (mountedRef.current) applyTour(tour);
        return tour;
      } catch (err) {
        if (mountedRef.current) {
          setActionError(errorMessage(err, "Could not start guided tour."));
        }
        throw err;
      }
    },
    [applyTour]
  );

  const handleUpdateTour = useCallback(
    async (
      tourId: string,
      payload: {
        status: "not_started" | "in_progress" | "completed" | "skipped";
        current_step: number;
        total_steps?: number;
      }
    ) => {
      setActionError(null);
      try {
        const tour = await updateAcademyTour(tourId, payload);
        if (mountedRef.current) applyTour(tour);
        return tour;
      } catch (err) {
        if (mountedRef.current) {
          setActionError(errorMessage(err, "Could not save guided tour state."));
        }
        throw err;
      }
    },
    [applyTour]
  );

  return {
    state,
    setState,
    loading,
    loaded,
    error,
    actionError,
    saving,
    refresh,
    setLessonCompleted,
    resetLessonProgress,
    toggleBookmark,
    trackRecentlyViewed,
    dismissOnboarding: handleDismissOnboarding,
    openOnboarding: handleOpenOnboarding,
    resetOnboarding: handleResetOnboarding,
    startTour: handleStartTour,
    updateTour: handleUpdateTour,
    setActionError,
  };
}
