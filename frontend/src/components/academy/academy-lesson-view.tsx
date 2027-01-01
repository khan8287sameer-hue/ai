"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Compass,
  Layers,
  RefreshCw,
  Target,
} from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAcademyState } from "@/hooks/use-academy-state";
import {
  getLesson,
  getModule,
  parseLessonRef,
} from "@/lib/academy/modules";
import {
  ACADEMY_LESSON_TOUR_ID,
  ACADEMY_LESSON_TOUR_STEPS,
} from "@/lib/academy/tours";
import {
  BookmarkButton,
  DifficultyBadge,
  ModuleIcon,
  ProgressBar,
} from "./academy-common";
import { accentStyle } from "./academy-icons";
import { GuidedTour } from "./guided-tour";
import {
  KnowledgeCheckCard,
  LessonBlocks,
  PracticalExerciseCard,
} from "./lesson-blocks";

function errorMessageOf(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function AcademyLessonView({
  moduleId,
  lessonId,
}: {
  moduleId: string;
  lessonId: string;
}) {
  const found = getLesson(moduleId, lessonId);
  const academyModule = found?.module ?? getModule(moduleId);
  const {
    state,
    loading,
    loaded,
    error,
    actionError,
    setActionError,
    saving,
    refresh,
    setLessonCompleted,
    resetLessonProgress,
    toggleBookmark,
    trackRecentlyViewed,
    startTour,
    updateTour,
  } = useAcademyState({ enabled: Boolean(found) });

  const [tourActive, setTourActive] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const startedAtRef = useRef<number>(0);

  const foundModuleId = found?.module.id;
  const foundLessonId = found?.lesson.id;

  useEffect(() => {
    startedAtRef.current = Date.now();
  }, [foundModuleId, foundLessonId]);

  const trackView = useCallback(() => {
    if (!foundModuleId) return;
    void trackRecentlyViewed(foundModuleId);
  }, [foundModuleId, trackRecentlyViewed]);

  useEffect(() => {
    trackView();
  }, [trackView]);

  const completedSet = useMemo(() => {
    if (!academyModule) return new Set<string>();
    const validIds = new Set(academyModule.lessons.map((lesson) => lesson.id));
    const saved = state.progress[academyModule.id]?.completed_lesson_ids ?? [];
    return new Set(saved.filter((id) => validIds.has(id)));
  }, [academyModule, state.progress]);

  const handleToggleComplete = useCallback(async () => {
    if (!found) return;
    setLocalError(null);
    const elapsedSeconds = Math.max(
      1,
      Math.round((Date.now() - startedAtRef.current) / 1000)
    );
    try {
      if (completedSet.has(found.lesson.id)) {
        await resetLessonProgress(found.module.id, found.lesson.id);
      } else {
        await setLessonCompleted(
          found.module.id,
          found.lesson.id,
          true,
          elapsedSeconds
        );
      }
    } catch (err) {
      setLocalError(errorMessageOf(err, "Could not save lesson progress."));
    }
  }, [completedSet, found, resetLessonProgress, setLessonCompleted]);

  if (!found) {
    return (
      <PageShell
        sectionTitle="ELEVYN Academy"
        sectionSubtitle="Lesson not found"
      >
        <div
          className="mx-auto flex max-w-2xl flex-col items-center justify-center px-4 py-24 text-center"
          data-testid="academy-lesson-not-found"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-viz-orange/30 bg-viz-orange/10 text-viz-orange">
            <AlertTriangle className="h-7 w-7" aria-hidden />
          </div>
          <h2 className="mt-4 text-xl font-semibold text-text-primary">
            Academy lesson not found
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">
            No lesson exists with module{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 text-text-secondary">
              {moduleId}
            </code>{" "}
            and lesson{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 text-text-secondary">
              {lessonId}
            </code>
            .
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {academyModule && (
              <Link
                href={`/academy/${academyModule.id}`}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-neon-green px-4 text-sm font-medium text-black-deep transition-colors hover:bg-neon-green-hover"
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden />
                Open {academyModule.title}
              </Link>
            )}
            <Link
              href="/academy"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-medium text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
            >
              Back to Academy
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  const { lesson, index } = found;
  const activeModule = found.module;
  const progressReady = loaded && !error;
  const isCompleted = completedSet.has(lesson.id);
  const completedCount = completedSet.size;
  const lessonCount = activeModule.lessons.length;
  const modulePercent =
    lessonCount > 0 ? Math.round((completedCount / lessonCount) * 100) : 0;
  const bookmarked = state.bookmarks.includes(activeModule.id);
  const lessonDifficulty = lesson.difficulty ?? activeModule.difficulty;
  const accent = accentStyle(activeModule.accent);
  const prevLesson = index > 0 ? activeModule.lessons[index - 1] : null;
  const nextLesson =
    index < activeModule.lessons.length - 1
      ? activeModule.lessons[index + 1]
      : null;
  const relatedRefs = lesson.relatedLessons
    .map(parseLessonRef)
    .filter((ref): ref is { moduleId: string; lessonId: string } => Boolean(ref));
  const relatedLessons = relatedRefs
    .map((ref) => getLesson(ref.moduleId, ref.lessonId))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <PageShell
      sectionTitle={`${lesson.title} · ${activeModule.title}`}
      sectionSubtitle={`ELEVYN Academy · Module ${activeModule.order} · Lesson ${
        index + 1
      } of ${lessonCount}`}
    >
      <div
        className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 lg:px-8"
        data-testid="academy-lesson-page"
      >
        <nav
          aria-label="Breadcrumb"
          className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-text-muted"
        >
          <Link href="/" className="transition-colors hover:text-text-primary">
            Dashboard
          </Link>
          <ChevronRight className="h-3 w-3" aria-hidden />
          <Link
            href="/academy"
            className="transition-colors hover:text-text-primary"
          >
            Academy
          </Link>
          <ChevronRight className="h-3 w-3" aria-hidden />
          <Link
            href={`/academy/${activeModule.id}`}
            className="transition-colors hover:text-text-primary"
          >
            {activeModule.title}
          </Link>
          <ChevronRight className="h-3 w-3" aria-hidden />
          <span className="text-text-secondary">{lesson.title}</span>
        </nav>

        {error && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/35 bg-status-warning/[0.07] px-4 py-3 text-xs text-status-warning"
          >
            <span>
              Saved progress is unavailable right now: {error} The lesson
              content is still readable.
            </span>
            <Button size="sm" variant="secondary" onClick={() => void refresh()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Retry
            </Button>
          </div>
        )}
        {(actionError || localError) && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/35 bg-status-warning/[0.07] px-4 py-3 text-xs text-status-warning"
          >
            <span>{localError ?? actionError}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setLocalError(null);
                setActionError(null);
              }}
            >
              Dismiss
            </Button>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
          {/* Module lesson navigation */}
          <aside
            data-testid="lesson-sidebar"
            className="space-y-4 lg:sticky lg:top-4"
          >
            <section className="rounded-2xl border border-border bg-graphite/70 p-4">
              <Link
                href={`/academy/${activeModule.id}`}
                className="flex items-center gap-2.5 rounded-xl border border-border bg-surface/55 p-2.5 transition-colors hover:border-neon-green/35 hover:bg-surface-hover"
              >
                <ModuleIcon module={activeModule} size="sm" />
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">
                    Module {activeModule.order}
                  </p>
                  <p className="truncate text-xs font-semibold text-text-primary">
                    {activeModule.title}
                  </p>
                </div>
              </Link>

              <div className="mt-3">
                <div className="flex items-center justify-between text-[10px] text-text-muted">
                  <span>Module progress</span>
                  <span className="font-medium text-text-secondary">
                    {progressReady ? `${completedCount}/${lessonCount}` : "…"}
                  </span>
                </div>
                <ProgressBar
                  value={progressReady ? modulePercent : 0}
                  label={`${activeModule.title} module progress`}
                  className="mt-1.5"
                  barClassName={accent.bar}
                  testId="lesson-module-progress"
                />
              </div>

              <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                Lessons in this module
              </p>
              <ol className="mt-2 space-y-1.5">
                {activeModule.lessons.map((item, itemIndex) => {
                  const done = completedSet.has(item.id);
                  const current = item.id === lesson.id;
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/academy/${activeModule.id}/${item.id}`}
                        data-testid={`lesson-nav-${item.id}`}
                        aria-current={current ? "page" : undefined}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                          current
                            ? "border-neon-green/40 bg-neon-green/[0.08] text-text-primary"
                            : "border-transparent text-text-secondary hover:border-border hover:bg-surface/60 hover:text-text-primary"
                        )}
                      >
                        {done ? (
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neon-green"
                            aria-hidden
                          />
                        ) : (
                          <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-border font-mono text-[8px] text-text-muted">
                            {itemIndex + 1}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "block leading-snug",
                              current && "font-semibold"
                            )}
                          >
                            {item.title}
                          </span>
                          <span className="mt-0.5 block text-[10px] text-text-muted">
                            {item.estimatedMinutes} min
                            {done ? " · completed" : ""}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>

              <Link
                href={`/academy/${activeModule.id}`}
                className="mt-4 inline-flex w-full items-center justify-center rounded-lg border border-border bg-surface px-3 py-2 text-[11px] font-medium text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
              >
                <ArrowLeft className="mr-1.5 h-3 w-3" aria-hidden />
                Module overview
              </Link>
            </section>
          </aside>

          {/* Main lesson column */}
          <main className="min-w-0 space-y-5">
            <header
              data-testid="lesson-header"
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-gradient-to-br from-graphite via-graphite to-black-deep p-5 sm:p-6",
                accent.border
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="secondary"
                  className="text-[9px] uppercase tracking-wider"
                >
                  Lesson {index + 1} of {lessonCount}
                </Badge>
                <DifficultyBadge difficulty={lessonDifficulty} />
                <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                  <Clock className="h-3 w-3" aria-hidden />
                  {lesson.estimatedMinutes} min read
                </span>
                {progressReady && isCompleted && (
                  <Badge
                    variant="success"
                    className="text-[9px]"
                    data-testid="lesson-completed-badge"
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden />
                    Completed
                  </Badge>
                )}
              </div>

              <h2 className="mt-3 text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
                {lesson.title}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-text-secondary">
                {lesson.summary}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <BookmarkButton
                  moduleId={activeModule.id}
                  moduleTitle={activeModule.title}
                  bookmarked={bookmarked}
                  onToggle={() => {
                    void toggleBookmark(activeModule.id).catch(() => {});
                  }}
                  disabled={loading}
                  size="md"
                />
                <Button
                  variant="secondary"
                  onClick={() => setTourActive(true)}
                  data-testid="lesson-tour-button"
                >
                  <Compass className="mr-1.5 h-4 w-4" aria-hidden />
                  Tour this lesson
                </Button>
              </div>
            </header>

            <section
              data-testid="lesson-objectives"
              aria-labelledby="lesson-objectives-heading"
              className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
            >
              <h3
                id="lesson-objectives-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Target className="h-4 w-4 text-neon-green" aria-hidden />
                Learning objectives
              </h3>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {lesson.objectives.map((objective, objectiveIndex) => (
                  <li
                    key={objectiveIndex}
                    className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface/45 px-3 py-2 text-xs leading-relaxed text-text-secondary"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neon-green"
                      aria-hidden
                    />
                    {objective}
                  </li>
                ))}
              </ul>
            </section>

            <article
              data-testid="lesson-content"
              className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-6"
            >
              <LessonBlocks blocks={lesson.blocks} />
            </article>

            <div data-testid="lesson-knowledge-check">
              <KnowledgeCheckCard key={lesson.id} check={lesson.knowledgeCheck} />
            </div>

            <PracticalExerciseCard key={`exercise-${lesson.id}`} exercise={lesson.exercise} />

            {/* Completion + prev/next */}
            <section
              data-testid="lesson-complete-actions"
              className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">
                    Lesson completion
                  </h3>
                  <p
                    data-testid="lesson-completion-status"
                    className="mt-1 text-xs text-text-muted"
                  >
                    {!progressReady
                      ? loading
                        ? "Loading saved progress from the backend…"
                        : "Progress unavailable while the backend is offline."
                      : isCompleted
                        ? "Completed — saved to the local SQLite database."
                        : "Not completed yet. Mark complete to persist your progress."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={isCompleted ? "secondary" : "primary"}
                    onClick={() => void handleToggleComplete()}
                    disabled={saving || loading || !progressReady}
                    isLoading={saving}
                    data-testid="lesson-complete-button"
                    aria-pressed={isCompleted}
                    className={cn(
                      isCompleted &&
                        "border-neon-green/35 bg-neon-green/10 text-neon-green hover:bg-neon-green/15"
                    )}
                  >
                    {isCompleted ? (
                      <>
                        <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />
                        Completed — click to undo
                      </>
                    ) : (
                      <>
                        <Circle className="mr-1.5 h-4 w-4" aria-hidden />
                        Mark as completed
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
                {prevLesson ? (
                  <Link
                    href={`/academy/${activeModule.id}/${prevLesson.id}`}
                    data-testid="lesson-prev"
                    className="inline-flex max-w-[48%] items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-left text-xs text-text-secondary transition-colors hover:border-neon-green/35 hover:text-text-primary"
                  >
                    <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-wider text-text-muted">
                        Previous lesson
                      </span>
                      <span className="block truncate font-medium">
                        {prevLesson.title}
                      </span>
                    </span>
                  </Link>
                ) : (
                  <span
                    data-testid="lesson-prev"
                    aria-disabled="true"
                    className="inline-flex items-center gap-2 rounded-xl border border-border/50 bg-surface/30 px-3 py-2 text-xs text-text-muted opacity-60"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden />
                    <span>
                      <span className="block text-[10px] uppercase tracking-wider">
                        Previous lesson
                      </span>
                      <span className="block">Start of module</span>
                    </span>
                  </span>
                )}

                {nextLesson ? (
                  <Link
                    href={`/academy/${activeModule.id}/${nextLesson.id}`}
                    data-testid="lesson-next"
                    className="inline-flex max-w-[48%] items-center gap-2 rounded-xl border border-neon-green/35 bg-neon-green/10 px-3 py-2 text-right text-xs text-neon-green transition-colors hover:bg-neon-green/15"
                  >
                    <span className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-wider text-neon-green/70">
                        Next lesson
                      </span>
                      <span className="block truncate font-medium">
                        {nextLesson.title}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                  </Link>
                ) : (
                  <Link
                    href={`/academy/${activeModule.id}`}
                    data-testid="lesson-next"
                    className="inline-flex max-w-[48%] items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-right text-xs text-text-secondary transition-colors hover:border-neon-green/35 hover:text-neon-green"
                  >
                    <span className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-wider text-text-muted">
                        End of module
                      </span>
                      <span className="block truncate font-medium">
                        Back to {activeModule.title}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
                  </Link>
                )}
              </div>
            </section>

            {/* Related lessons */}
            <section
              data-testid="lesson-related"
              aria-labelledby="lesson-related-heading"
              className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
            >
              <h3
                id="lesson-related-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <BookOpen className="h-4 w-4 text-viz-cyan" aria-hidden />
                Related lessons
              </h3>
              <p className="mt-1 text-xs text-text-muted">
                Continue with lessons connected to this topic.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {relatedLessons.map((related) => (
                  <Link
                    key={`${related.module.id}-${related.lesson.id}`}
                    href={`/academy/${related.module.id}/${related.lesson.id}`}
                    data-testid={`lesson-related-link-${related.module.id}-${related.lesson.id}`}
                    className="group rounded-xl border border-border bg-surface/55 p-3 transition-colors hover:border-viz-cyan/35 hover:bg-surface-hover"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[9px]">
                        {related.module.title}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-[10px] text-text-muted">
                        <Clock className="h-3 w-3" aria-hidden />
                        {related.lesson.estimatedMinutes} min
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-semibold text-text-primary group-hover:text-viz-cyan">
                      {related.lesson.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-text-muted">
                      {related.lesson.summary}
                    </p>
                  </Link>
                ))}
                {relatedLessons.length === 0 && (
                  <Link
                    href={`/academy/${activeModule.id}`}
                    className="rounded-xl border border-dashed border-border px-3 py-4 text-xs text-text-muted transition-colors hover:border-viz-cyan/35 hover:text-text-secondary"
                  >
                    Browse all lessons in {activeModule.title}.
                  </Link>
                )}
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pb-2 pt-1 text-[10px] text-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3 w-3" aria-hidden />
                {activeModule.title} · {activeModule.lessons.length} lessons ·{" "}
                {activeModule.estimatedMinutes} min module estimate
              </span>
              <Link
                href="/academy"
                className="inline-flex items-center gap-1 text-neon-green hover:underline"
              >
                Academy dashboard
                <ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
          </main>
        </div>
      </div>

      <GuidedTour
        active={tourActive}
        tourId={ACADEMY_LESSON_TOUR_ID}
        title={`${lesson.title} lesson tour`}
        steps={ACADEMY_LESSON_TOUR_STEPS}
        onClose={() => setTourActive(false)}
        onStart={startTour}
        onUpdate={updateTour}
      />
    </PageShell>
  );
}

export default AcademyLessonView;
