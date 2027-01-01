"use client";

/* eslint-disable @next/next/no-assign-module-variable -- local Academy module data objects, not webpack modules */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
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
import { getModule } from "@/lib/academy/modules";
import {
  ACADEMY_MODULE_TOUR_ID,
  ACADEMY_MODULE_TOUR_STEPS,
} from "@/lib/academy/tours";
import {
  BookmarkButton,
  DifficultyBadge,
  ModuleIcon,
  ModuleMeta,
  ProgressBar,
} from "./academy-common";
import { accentStyle } from "./academy-icons";
import { GuidedTour } from "./guided-tour";

export function AcademyModuleView({ moduleId }: { moduleId: string }) {
  const module = getModule(moduleId);
  const {
    state,
    loading,
    loaded,
    error,
    actionError,
    setActionError,
    refresh,
    toggleBookmark,
    trackRecentlyViewed,
    startTour,
    updateTour,
  } = useAcademyState({ enabled: Boolean(module) });
  const [tourActive, setTourActive] = useState(false);

  const trackView = useCallback(() => {
    if (!module) return;
    void trackRecentlyViewed(module.id);
  }, [module, trackRecentlyViewed]);

  useEffect(() => {
    trackView();
  }, [trackView]);

  const completedSet = useMemo(() => {
    if (!module) return new Set<string>();
    const validIds = new Set(module.lessons.map((lesson) => lesson.id));
    const saved = state.progress[module.id]?.completed_lesson_ids ?? [];
    return new Set(saved.filter((id) => validIds.has(id)));
  }, [module, state.progress]);

  if (!module) {
    return (
      <PageShell
        sectionTitle="ELEVYN Academy"
        sectionSubtitle="Module not found"
      >
        <div
          className="mx-auto flex max-w-2xl flex-col items-center justify-center px-4 py-24 text-center"
          data-testid="academy-module-not-found"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-viz-orange/30 bg-viz-orange/10 text-viz-orange">
            <AlertTriangle className="h-7 w-7" aria-hidden />
          </div>
          <h2 className="mt-4 text-xl font-semibold text-text-primary">
            Academy module not found
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">
            No module exists with the id{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 text-text-secondary">
              {moduleId}
            </code>
            . The Academy contains 15 modules, from Getting Started to Command
            Reference.
          </p>
          <Link
            href="/academy"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-lg bg-neon-green px-4 text-sm font-medium text-black-deep transition-colors hover:bg-neon-green-hover"
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden />
            Back to Academy
          </Link>
        </div>
      </PageShell>
    );
  }

  const progressReady = loaded && !error;
  const completedCount = completedSet.size;
  const lessonCount = module.lessons.length;
  const percent =
    lessonCount > 0 ? Math.round((completedCount / lessonCount) * 100) : 0;
  const firstIncomplete =
    module.lessons.find((lesson) => !completedSet.has(lesson.id)) ?? null;
  const continueLesson = firstIncomplete ?? module.lessons[0];
  const allComplete = progressReady && completedCount === lessonCount;
  const bookmarked = state.bookmarks.includes(module.id);
  const tourState = state.tours[ACADEMY_MODULE_TOUR_ID];
  const tourButtonLabel =
    tourState?.status === "completed" || tourState?.status === "skipped"
      ? "Replay module tour"
      : tourState?.status === "in_progress"
        ? "Resume module tour"
        : "Start module tour";
  const relatedModules = module.relatedModules
    .map((id) => getModule(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const accent = accentStyle(module.accent);

  return (
    <PageShell
      sectionTitle={module.title}
      sectionSubtitle={`ELEVYN Academy · Module ${module.order} of 15 · ${module.category}`}
    >
      <div
        className="mx-auto w-full max-w-[1240px] space-y-5 px-4 py-5 sm:px-6 lg:px-8"
        data-testid="academy-module-page"
      >
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted"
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
          <span className="text-text-secondary">{module.title}</span>
        </nav>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/35 bg-status-warning/[0.07] px-4 py-3 text-xs text-status-warning"
          >
            <span>
              Saved progress is unavailable right now: {error} The module
              content is still readable.
            </span>
            <Button size="sm" variant="secondary" onClick={() => void refresh()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Retry
            </Button>
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/35 bg-status-warning/[0.07] px-4 py-3 text-xs text-status-warning"
          >
            <span>{actionError}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </Button>
          </div>
        )}

        {/* Hero */}
        <section
          data-testid="module-hero"
          className={cn(
            "relative overflow-hidden rounded-2xl border bg-gradient-to-br from-graphite via-graphite to-black-deep p-5 sm:p-6",
            accent.border
          )}
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
              backgroundSize: "36px 36px",
              maskImage:
                "radial-gradient(90% 100% at 100% 0%, black 10%, transparent 74%)",
              WebkitMaskImage:
                "radial-gradient(90% 100% at 100% 0%, black 10%, transparent 74%)",
            }}
            aria-hidden
          />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <ModuleIcon module={module} size="lg" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-text-muted">
                    Module {module.order} · {module.category}
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
                    {module.title}
                  </h2>
                </div>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-text-secondary">
                {module.description}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-text-muted">
                {module.overview}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <DifficultyBadge difficulty={module.difficulty} />
                <Badge variant="secondary" className="text-[9px]">
                  {module.category}
                </Badge>
                <ModuleMeta module={module} completedCount={progressReady ? completedCount : undefined} />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Link
                  href={`/academy/${module.id}/${continueLesson.id}`}
                  data-testid="module-continue-button"
                  className="inline-flex h-10 items-center justify-center rounded-lg bg-neon-green px-4 text-sm font-semibold text-black-deep transition-colors hover:bg-neon-green-hover focus:outline-none focus:ring-2 focus:ring-neon-green focus:ring-offset-2 focus:ring-offset-black-deep"
                >
                  {!progressReady
                    ? "Open first lesson"
                    : allComplete
                      ? "Review module"
                      : completedCount > 0
                        ? "Continue module"
                        : "Start module"}
                  <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden />
                </Link>
                <BookmarkButton
                  moduleId={module.id}
                  moduleTitle={module.title}
                  bookmarked={bookmarked}
                  onToggle={() => {
                    void toggleBookmark(module.id).catch(() => {});
                  }}
                  disabled={loading}
                  size="md"
                />
                <Button
                  variant="secondary"
                  onClick={() => setTourActive(true)}
                  data-testid="academy-module-tour-button"
                >
                  <Compass className="mr-1.5 h-4 w-4" aria-hidden />
                  {tourButtonLabel}
                </Button>
              </div>
            </div>

            {/* Progress card */}
            <aside
              data-testid="module-progress-card"
              className="w-full shrink-0 rounded-2xl border border-border bg-black-deep/45 p-4 lg:w-[300px]"
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-text-muted">
                Module progress
              </p>
              {progressReady ? (
                <>
                  <p className="mt-1 flex items-baseline gap-1.5">
                    <span
                      data-testid="module-progress-value"
                      className="text-3xl font-bold text-neon-green"
                    >
                      {percent}%
                    </span>
                    <span className="text-[11px] text-text-muted">
                      {completedCount} of {lessonCount} lessons
                    </span>
                  </p>
                  <ProgressBar
                    value={percent}
                    label={`${module.title} progress`}
                    className="mt-3 h-2"
                    barClassName={accent.bar}
                    testId="module-progress-bar"
                  />
                </>
              ) : (
                <p className="mt-2 text-xs text-text-muted">
                  {loading
                    ? "Loading saved progress from the backend…"
                    : "Progress unavailable while the backend is offline."}
                </p>
              )}
              <dl className="mt-4 space-y-2 border-t border-border/60 pt-3 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-text-muted">Estimated reading</dt>
                  <dd className="text-text-primary">{module.estimatedMinutes} min</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-text-muted">Lessons</dt>
                  <dd className="text-text-primary">{lessonCount}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-text-muted">Difficulty</dt>
                  <dd className="text-text-primary">{module.difficulty}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-text-muted">Bookmarked</dt>
                  <dd className="text-text-primary">
                    {progressReady ? (bookmarked ? "Yes" : "No") : "…"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-text-muted">Module tour</dt>
                  <dd className="capitalize text-text-primary">
                    {tourState?.status?.replaceAll("_", " ") ?? "Not started"}
                  </dd>
                </div>
              </dl>
            </aside>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-5">
            {/* Lessons list */}
            <section
              data-testid="module-lesson-list"
              aria-labelledby="module-lessons-heading"
              className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3
                    id="module-lessons-heading"
                    className="flex items-center gap-2 text-sm font-semibold text-text-primary"
                  >
                    <BookOpen className="h-4 w-4 text-neon-green" aria-hidden />
                    Lessons in this module
                  </h3>
                  <p className="mt-1 text-xs text-text-muted">
                    {lessonCount} lessons · {module.estimatedMinutes} minutes
                    estimated · progress saved automatically when you mark a
                    lesson complete.
                  </p>
                </div>
              </div>

              <ol className="mt-4 space-y-3">
                {module.lessons.map((lesson, index) => {
                  const done = completedSet.has(lesson.id);
                  const lessonDifficulty = lesson.difficulty ?? module.difficulty;
                  return (
                    <li key={lesson.id}>
                      <Link
                        href={`/academy/${module.id}/${lesson.id}`}
                        data-testid={`module-lesson-${lesson.id}`}
                        className={cn(
                          "group flex h-full flex-col rounded-xl border p-4 transition-colors",
                          done
                            ? "border-neon-green/25 bg-neon-green/[0.04] hover:border-neon-green/40"
                            : "border-border bg-surface/55 hover:border-neon-green/35 hover:bg-surface-hover"
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={cn(
                              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold",
                              done
                                ? "border-neon-green/40 bg-neon-green/10 text-neon-green"
                                : "border-border bg-black-deep/40 text-text-muted"
                            )}
                          >
                            {done ? (
                              <CheckCircle2 className="h-4 w-4" aria-hidden />
                            ) : (
                              index + 1
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-text-primary transition-colors group-hover:text-neon-green">
                                {lesson.title}
                              </h4>
                              {done && (
                                <Badge
                                  variant="success"
                                  className="text-[9px]"
                                  data-testid={`module-lesson-completed-${lesson.id}`}
                                >
                                  Completed
                                </Badge>
                              )}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                              {lesson.summary}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                              <DifficultyBadge difficulty={lessonDifficulty} />
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" aria-hidden />
                                {lesson.estimatedMinutes} min read
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Target className="h-3 w-3" aria-hidden />
                                {lesson.knowledgeCheck ? "Knowledge check" : "Lesson"}
                              </span>
                            </div>
                          </div>
                          <ChevronRight
                            className="mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-neon-green"
                            aria-hidden
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* API endpoints */}
            <section className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <Layers className="h-4 w-4 text-viz-cyan" aria-hidden />
                Backend APIs referenced in this module
              </h3>
              <p className="mt-1 text-xs text-text-muted">
                These are real endpoints exercised by the lessons and workspace
                pages. Academy learner state itself uses /api/academy/*.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {module.apiEndpoints.map((endpoint) => (
                  <code
                    key={endpoint}
                    className="rounded-md border border-border bg-black-deep/55 px-2 py-1 font-mono text-[11px] text-viz-cyan"
                  >
                    {endpoint}
                  </code>
                ))}
              </div>
            </section>
          </div>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-border bg-graphite/70 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <Compass className="h-4 w-4 text-neon-green" aria-hidden />
                At a glance
              </h3>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-text-secondary">
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-neon-green" aria-hidden />
                  {lessonCount} lessons with objectives, explanations, examples,
                  and knowledge checks.
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-neon-green" aria-hidden />
                  Mark lessons complete to persist progress in SQLite.
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-neon-green" aria-hidden />
                  Bookmark this module to find it quickly on the Academy
                  dashboard.
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-neon-green" aria-hidden />
                  Opening this page records it in Recently viewed (last five
                  modules).
                </li>
              </ul>
            </section>

            <section
              data-testid="module-related"
              className="rounded-2xl border border-border bg-graphite/70 p-4"
            >
              <h3 className="text-sm font-semibold text-text-primary">
                Related modules
              </h3>
              <p className="mt-1 text-xs text-text-muted">
                Continue with a connected topic.
              </p>
              <div className="mt-3 space-y-2">
                {relatedModules.map((related) => (
                  <Link
                    key={related.id}
                    href={`/academy/${related.id}`}
                    data-testid={`module-related-link-${related.id}`}
                    className="flex items-center gap-2.5 rounded-xl border border-border bg-surface/55 px-3 py-2.5 transition-colors hover:border-neon-green/35 hover:bg-surface-hover"
                  >
                    <ModuleIcon module={related} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-text-primary">
                        {related.title}
                      </p>
                      <p className="text-[10px] text-text-muted">
                        {related.lessons.length} lessons · {related.difficulty}
                      </p>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
                  </Link>
                ))}
              </div>
              <Link
                href="/academy"
                className="mt-4 inline-flex w-full items-center justify-center rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                All Academy modules
              </Link>
            </section>
          </aside>
        </div>
      </div>

      <GuidedTour
        active={tourActive}
        tourId={ACADEMY_MODULE_TOUR_ID}
        title={`${module.title} module tour`}
        steps={ACADEMY_MODULE_TOUR_STEPS}
        onClose={() => setTourActive(false)}
        onStart={startTour}
        onUpdate={updateTour}
      />
    </PageShell>
  );
}

export default AcademyModuleView;
