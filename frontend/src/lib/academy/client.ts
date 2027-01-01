/**
 * Backend client for ELEVYN ACADEMY persistence APIs.
 * All learner state is stored in SQLite through /api/academy/*.
 */

import { fetchJson } from "@/lib/api";

export interface AcademyLessonProgressRow {
  lesson_id: string;
  completed: boolean;
  time_spent_seconds: number;
  completed_at: string | null;
  updated_at: string | null;
}

export interface AcademyModuleProgress {
  module_id: string;
  completed_lesson_ids: string[];
  completed_count: number;
  lessons: AcademyLessonProgressRow[];
  updated_at: string | null;
}

export interface AcademyBookmarkRow {
  module_id: string;
  created_at: string | null;
}

export interface AcademyRecentlyViewedRow {
  module_id: string;
  viewed_at: string | null;
}

export interface AcademyOnboardingState {
  profile_id: string;
  dismissed: boolean;
  dismissed_at: string | null;
  dismissed_by: string;
  last_opened_at: string | null;
  updated_at: string | null;
}

export interface AcademyTourState {
  tour_id: string;
  status: "not_started" | "in_progress" | "completed" | "skipped";
  current_step: number;
  total_steps: number;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string | null;
}

export interface AcademyState {
  progress: Record<string, AcademyModuleProgress>;
  bookmarks: string[];
  recently_viewed: string[];
  recently_viewed_items: AcademyRecentlyViewedRow[];
  onboarding: AcademyOnboardingState;
  tours: Record<string, AcademyTourState>;
}

export interface AcademyProgressUpdateResponse extends AcademyModuleProgress {
  lesson_id: string;
  completed: boolean;
}

export interface AcademyOnboardingResponse extends AcademyOnboardingState {
  onboarding: AcademyOnboardingState;
}

function sid(value: string): string {
  return encodeURIComponent(value.trim().toLowerCase());
}

export async function getAcademyState(signal?: AbortSignal): Promise<AcademyState> {
  return fetchJson<AcademyState>("/api/academy/state", { signal });
}

export async function updateAcademyLessonProgress(
  moduleId: string,
  lessonId: string,
  completed: boolean,
  timeSpentSeconds = 0
): Promise<AcademyProgressUpdateResponse> {
  return fetchJson<AcademyProgressUpdateResponse>(
    `/api/academy/progress/${sid(moduleId)}`,
    {
      method: "PUT",
      body: JSON.stringify({
        lesson_id: lessonId,
        completed,
        time_spent_seconds: Math.max(0, Math.round(timeSpentSeconds)),
      }),
    }
  );
}

export async function deleteAcademyLessonProgress(
  moduleId: string,
  lessonId: string
): Promise<AcademyModuleProgress> {
  return fetchJson<AcademyModuleProgress>(
    `/api/academy/progress/${sid(moduleId)}/${sid(lessonId)}`,
    { method: "DELETE" }
  );
}

export async function addAcademyBookmark(
  moduleId: string
): Promise<{ module_id: string; bookmarked: boolean; created_at: string | null }> {
  return fetchJson(`/api/academy/bookmarks/${sid(moduleId)}`, { method: "PUT" });
}

export async function removeAcademyBookmark(
  moduleId: string
): Promise<{ module_id: string; bookmarked: boolean }> {
  return fetchJson(`/api/academy/bookmarks/${sid(moduleId)}`, {
    method: "DELETE",
  });
}

export async function recordAcademyRecentlyViewed(
  moduleId: string
): Promise<{ recently_viewed: string[]; items: AcademyRecentlyViewedRow[] }> {
  return fetchJson(`/api/academy/recently-viewed/${sid(moduleId)}`, {
    method: "PUT",
  });
}

export async function getAcademyOnboarding(): Promise<AcademyOnboardingState> {
  return fetchJson<AcademyOnboardingState>("/api/academy/onboarding");
}

export async function openAcademyOnboarding(): Promise<AcademyOnboardingResponse> {
  return fetchJson<AcademyOnboardingResponse>("/api/academy/onboarding/open", {
    method: "POST",
  });
}

export async function dismissAcademyOnboarding(
  reason: "maybe_later" | "start_tour" | "explore_academy" | "closed" = "maybe_later"
): Promise<AcademyOnboardingResponse> {
  return fetchJson<AcademyOnboardingResponse>("/api/academy/onboarding/dismiss", {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function resetAcademyOnboarding(): Promise<AcademyOnboardingResponse> {
  return fetchJson<AcademyOnboardingResponse>("/api/academy/onboarding/reset", {
    method: "POST",
  });
}

export async function getAcademyTours(): Promise<{
  tours: Record<string, AcademyTourState>;
  total: number;
}> {
  return fetchJson("/api/academy/tours");
}

export async function getAcademyTour(tourId: string): Promise<AcademyTourState> {
  return fetchJson<AcademyTourState>(`/api/academy/tours/${sid(tourId)}`);
}

export async function startAcademyTour(
  tourId: string,
  totalSteps: number
): Promise<AcademyTourState> {
  return fetchJson<AcademyTourState>(`/api/academy/tours/${sid(tourId)}/start`, {
    method: "POST",
    body: JSON.stringify({ total_steps: Math.max(0, totalSteps) }),
  });
}

export async function updateAcademyTour(
  tourId: string,
  payload: {
    status: "not_started" | "in_progress" | "completed" | "skipped";
    current_step: number;
    total_steps?: number;
  }
): Promise<AcademyTourState> {
  return fetchJson<AcademyTourState>(`/api/academy/tours/${sid(tourId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function emptyAcademyState(): AcademyState {
  return {
    progress: {},
    bookmarks: [],
    recently_viewed: [],
    recently_viewed_items: [],
    onboarding: {
      profile_id: "local",
      dismissed: false,
      dismissed_at: null,
      dismissed_by: "",
      last_opened_at: null,
      updated_at: null,
    },
    tours: {},
  };
}

export function completedLessonIdsFor(
  state: AcademyState | null,
  moduleId: string
): string[] {
  if (!state) return [];
  return state.progress[moduleId]?.completed_lesson_ids ?? [];
}
