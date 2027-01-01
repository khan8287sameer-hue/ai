"use client";

/* eslint-disable @next/next/no-assign-module-variable -- local Academy module data objects, not webpack modules */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Cpu,
  GraduationCap,
  History,
  Layers,
  RefreshCw,
  RotateCcw,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Terminal,
  X,
  type LucideIcon,
} from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAcademyState } from "@/hooks/use-academy-state";
import {
  ACADEMY_MODULES,
  ACADEMY_MODULE_IDS,
  DIFFICULTY_LABELS,
  LEARNING_PATHS,
  TOTAL_ESTIMATED_MINUTES,
  TOTAL_LESSON_COUNT,
  searchAcademy,
} from "@/lib/academy/modules";
import {
  ACADEMY_DASHBOARD_TOUR_ID,
  ACADEMY_DASHBOARD_TOUR_STEPS,
} from "@/lib/academy/tours";
import type {
  AcademyModule,
  Difficulty,
  LearningPath,
  SearchResult,
} from "@/lib/academy/types";
import {
  BookmarkButton,
  DifficultyBadge,
  ModuleIcon,
  ModuleMeta,
  ProgressBar,
} from "./academy-common";
import { AcademyIcon, accentStyle } from "./academy-icons";
import { GuidedTour } from "./guided-tour";

function errorMessageOf(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function formatViewed(value: string | null): string {
  if (!value) return "Recently viewed";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently viewed";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function computeContinueTarget(
  completedByModule: Record<string, Set<string>>,
  recentlyViewed: string[]
): {
  module: AcademyModule;
  lesson: { id: string; title: string; estimatedMinutes: number };
  review: boolean;
} {
  const recentIds = recentlyViewed.filter((id) =>
    ACADEMY_MODULE_IDS.includes(id)
  );
  const recentModules = recentIds
    .map((id) => ACADEMY_MODULES.find((item) => item.id === id))
    .filter((item): item is AcademyModule => Boolean(item));
  const remaining = ACADEMY_MODULES.filter(
    (item) => !recentIds.includes(item.id)
  );
  const ordered = [...recentModules, ...remaining];
  for (const item of ordered) {
    const done = completedByModule[item.id] ?? new Set<string>();
    const lesson = item.lessons.find((entry) => !done.has(entry.id));
    if (lesson) {
      return { module: item, lesson, review: false };
    }
  }
  const first = ACADEMY_MODULES[0];
  return { module: first, lesson: first.lessons[0], review: true };
}

function pathProgress(
  path: LearningPath,
  completedByModule: Record<string, Set<string>>
): {
  completed: number;
  total: number;
  percent: number;
  next: { module: AcademyModule; lessonId: string } | null;
} {
  let completed = 0;
  let total = 0;
  let next: { module: AcademyModule; lessonId: string } | null = null;
  for (const moduleId of path.moduleIds) {
    const module = ACADEMY_MODULES.find((item) => item.id === moduleId);
    if (!module) continue;
    const done = completedByModule[module.id] ?? new Set<string>();
    total += module.lessons.length;
    completed += module.lessons.filter((lesson) => done.has(lesson.id)).length;
    if (!next) {
      const incomplete = module.lessons.find((lesson) => !done.has(lesson.id));
      if (incomplete) next = { module, lessonId: incomplete.id };
    }
  }
  return {
    completed,
    total,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    next,
  };
}

const TROUBLESHOOTING_SHORTCUTS: Array<{
  slug: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  accent: string;
}> = [
  {
    slug: "troubleshooting-centre",
    title: "Troubleshooting Centre",
    description: "Layered triage: frontend, backend, diagnostics, runtime, and services.",
    href: "/academy/troubleshooting",
    icon: Stethoscope,
    accent: "amber",
  },
  {
    slug: "first-response",
    title: "First-response checklist",
    description: "A deterministic triage order with real health and diagnostics endpoints.",
    href: "/academy/troubleshooting/first-response-checklist",
    icon: Activity,
    accent: "green",
  },
  {
    slug: "runtime-ai",
    title: "Runtime and AI failures",
    description: "Diagnose disconnected Ollama, missing models, timeouts, and provider errors.",
    href: "/academy/troubleshooting/runtime-and-ai-issues",
    icon: Cpu,
    accent: "cyan",
  },
  {
    slug: "services-ui",
    title: "Services and UI issues",
    description: "ARTEX, VPN, missing tools, pending skills, proxy, and frontend regressions.",
    href: "/academy/troubleshooting/services-and-ui-issues",
    icon: AlertTriangle,
    accent: "red",
  },
];

const WORKSPACE_SHORTCUTS: Array<{
  slug: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
}> = [
  {
    slug: "diagnostics",
    title: "Diagnostics",
    description: "Inspect live environment and dependency checks.",
    href: "/diagnostics",
    icon: Activity,
  },
  {
    slug: "settings",
    title: "Settings",
    description: "Validated settings, providers, and backups.",
    href: "/settings",
    icon: Settings,
  },
  {
    slug: "terminal",
    title: "Terminal",
    description: "Approval-gated terminal — not OS-level sandboxed.",
    href: "/terminal",
    icon: Terminal,
  },
  {
    slug: "artex",
    title: "ARTEX",
    description: "Check integration status and capability classifications.",
    href: "/artex",
    icon: Rocket,
  },
];

export function AcademyDashboard() {
  const router = useRouter();
  const {
    state,
    loading,
    loaded,
    error,
    actionError,
    setActionError,
    refresh,
    toggleBookmark,
    resetOnboarding,
    startTour,
    updateTour,
  } = useAcademyState();

  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");
  const [category, setCategory] = useState<string>("all");
  const [kind, setKind] = useState<"all" | "module" | "lesson">("all");
  const [tourActive, setTourActive] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(
    () => Array.from(new Set(ACADEMY_MODULES.map((module) => module.category))),
    []
  );

  const progressReady = loaded && !error;

  const completedByModule = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    for (const module of ACADEMY_MODULES) {
      const saved = state.progress[module.id]?.completed_lesson_ids ?? [];
      const validIds = new Set(module.lessons.map((lesson) => lesson.id));
      map[module.id] = new Set(saved.filter((id) => validIds.has(id)));
    }
    return map;
  }, [state.progress]);

  const totalCompleted = useMemo(() => {
    let count = 0;
    for (const module of ACADEMY_MODULES) {
      count += completedByModule[module.id]?.size ?? 0;
    }
    return count;
  }, [completedByModule]);

  const overallPercent =
    TOTAL_LESSON_COUNT > 0
      ? Math.round((totalCompleted / TOTAL_LESSON_COUNT) * 100)
      : 0;

  const continueTarget = computeContinueTarget(
    completedByModule,
    state.recently_viewed
  );

  const hasFilters =
    query.trim().length > 0 ||
    difficulty !== "all" ||
    category !== "all" ||
    kind !== "all";

  const searchResults = useMemo(
    () =>
      searchAcademy(query, {
        difficulty,
        category,
        kind,
        limit: 60,
      }),
    [query, difficulty, category, kind]
  );

  const showSearchResults = hasFilters;

  const filteredModules = useMemo(
    () =>
      ACADEMY_MODULES.filter(
        (module) =>
          (difficulty === "all" || module.difficulty === difficulty) &&
          (category === "all" || module.category === category)
      ),
    [difficulty, category]
  );

  const bookmarkedModules = useMemo(
    () =>
      state.bookmarks
        .map((id) => ACADEMY_MODULES.find((module) => module.id === id))
        .filter((module): module is AcademyModule => Boolean(module)),
    [state.bookmarks]
  );

  const recentViewed = useMemo(() => {
    const timestampById = new Map(
      state.recently_viewed_items.map((item) => [item.module_id, item.viewed_at])
    );
    return state.recently_viewed
      .map((id) => ACADEMY_MODULES.find((module) => module.id === id))
      .filter((module): module is AcademyModule => Boolean(module))
      .map((module) => ({
        module,
        viewedAt: timestampById.get(module.id) ?? null,
      }));
  }, [state.recently_viewed, state.recently_viewed_items]);

  const clearFilters = useCallback(() => {
    setQuery("");
    setDifficulty("all");
    setCategory("all");
    setKind("all");
  }, []);

  const handleBookmark = useCallback(
    (moduleId: string) => {
      void toggleBookmark(moduleId).catch(() => {
        // Error is stored in hook actionError and shown in the page banner.
      });
    },
    [toggleBookmark]
  );

  const handleReopenWelcome = useCallback(async () => {
    setReopening(true);
    setReopenError(null);
    try {
      await resetOnboarding();
      router.push("/");
    } catch (err) {
      setReopenError(
        errorMessageOf(err, "Could not reset the welcome popup state.")
      );
    } finally {
      setReopening(false);
    }
  }, [resetOnboarding, router]);

  // Ctrl/Cmd+K focuses the Academy search field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.scrollIntoView({ block: "center" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const tourState = state.tours[ACADEMY_DASHBOARD_TOUR_ID];
  const tourButtonLabel =
    tourState?.status === "completed" || tourState?.status === "skipped"
      ? "Replay Academy tour"
      : tourState?.status === "in_progress"
        ? "Resume Academy tour"
        : "Start Academy tour";

  return (
    <PageShell
      sectionTitle="ELEVYN Academy"
      sectionSubtitle="Learning centre · 15 modules · 45 lessons · persisted in SQLite"
    >
      <div
        className="mx-auto w-full max-w-[1400px] space-y-6 px-4 py-5 sm:px-6 lg:px-8"
        data-testid="academy-dashboard"
      >
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/35 bg-status-warning/[0.07] px-4 py-3 text-xs text-status-warning"
          >
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                Saved learning state is unavailable right now: {error} Modules
                and lessons remain readable, but progress, bookmarks, and tours
                cannot be saved until the backend is reachable.
              </span>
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

        {/* Premium welcome + real progress */}
        <section
          data-testid="academy-welcome"
          className="relative overflow-hidden rounded-2xl border border-neon-green/20 bg-gradient-to-br from-neon-green/[0.09] via-graphite to-black-deep p-5 sm:p-7"
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-50"
            style={{
              backgroundImage:
                "linear-gradient(rgba(0,255,136,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,136,0.06) 1px, transparent 1px)",
              backgroundSize: "42px 42px",
              maskImage:
                "radial-gradient(95% 90% at 15% 0%, black 15%, transparent 78%)",
              WebkitMaskImage:
                "radial-gradient(95% 90% at 15% 0%, black 15%, transparent 78%)",
            }}
            aria-hidden
          />
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-viz-cyan/10 blur-3xl"
            aria-hidden
          />
          <div className="relative grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-stretch">
            <div className="flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="default"
                    className="border-neon-green/30 bg-neon-green/10 text-[10px] text-neon-green"
                  >
                    <GraduationCap className="mr-1.5 h-3 w-3" aria-hidden />
                    ELEVYN ACADEMY
                  </Badge>
                  <span className="text-[10px] uppercase tracking-[0.18em] text-text-muted">
                    Local-first learning centre
                  </span>
                </div>
                <h2 className="mt-4 max-w-2xl text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
                  Learn every workspace — with{" "}
                  <span className="text-neon-green">real status</span>, not
                  fabricated features.
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-text-secondary">
                  Fifteen modules and forty-five structured lessons cover the
                  Dashboard, Intelligence Centre, Chat, Projects and Git,
                  Tools, Skills, Agents, OSINT, ARTEX, Terminal, Security,
                  Settings, Troubleshooting, and a copy-ready Command Reference.
                  Your progress, bookmarks, recent modules, welcome dismissal,
                  and tour positions are stored in the local SQLite database.
                </p>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  {
                    icon: Layers,
                    label: "Modules",
                    value: String(ACADEMY_MODULES.length),
                  },
                  {
                    icon: BookOpen,
                    label: "Lessons",
                    value: String(TOTAL_LESSON_COUNT),
                  },
                  {
                    icon: Clock,
                    label: "Est. reading",
                    value: `${TOTAL_ESTIMATED_MINUTES} min`,
                  },
                  {
                    icon: CheckCircle2,
                    label: "Completed",
                    value: progressReady
                      ? `${totalCompleted}/${TOTAL_LESSON_COUNT}`
                      : loading
                        ? "…"
                        : "—",
                  },
                ].map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-border/80 bg-black-deep/35 px-3 py-2.5"
                    >
                      <Icon className="h-3.5 w-3.5 text-neon-green" aria-hidden />
                      <p className="mt-1.5 text-lg font-semibold leading-none text-text-primary">
                        {stat.value}
                      </p>
                      <p className="mt-1 text-[10px] uppercase tracking-wider text-text-muted">
                        {stat.label}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => setTourActive(true)}
                  data-testid="academy-start-tour"
                >
                  <Compass className="mr-1.5 h-4 w-4" aria-hidden />
                  {tourButtonLabel}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleReopenWelcome()}
                  disabled={reopening}
                  data-testid="academy-reopen-welcome"
                >
                  <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
                  {reopening ? "Resetting welcome…" : "Reopen welcome on Dashboard"}
                </Button>
                {tourState?.status && (
                  <span
                    data-testid="academy-tour-status"
                    className="rounded-full border border-border bg-surface px-2.5 py-1 text-[10px] capitalize text-text-muted"
                  >
                    Tour: {tourState.status.replaceAll("_", " ")}
                    {tourState.status === "in_progress" &&
                    tourState.total_steps > 0
                      ? ` · step ${Math.min(
                          tourState.total_steps,
                          tourState.current_step + 1
                        )}/${tourState.total_steps}`
                      : ""}
                  </span>
                )}
              </div>
              {reopenError && (
                <p className="mt-2 text-xs text-status-warning" role="alert">
                  {reopenError}
                </p>
              )}
            </div>

            {/* Progress + continue learning */}
            <div
              data-testid="academy-total-progress"
              className="flex flex-col rounded-2xl border border-border bg-black-deep/45 p-4 backdrop-blur-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-text-muted">
                    Your learning progress
                  </p>
                  {progressReady ? (
                    <p className="mt-1 flex items-baseline gap-1.5">
                      <span
                        data-testid="academy-overall-percent"
                        className="text-4xl font-bold tracking-tight text-neon-green"
                      >
                        {overallPercent}%
                      </span>
                      <span className="text-xs text-text-muted">
                        {totalCompleted} of {TOTAL_LESSON_COUNT} lessons
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 text-sm font-medium text-text-secondary">
                      {loading
                        ? "Loading saved progress from the backend…"
                        : "Progress unavailable while the backend is offline."}
                    </p>
                  )}
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-neon-green/25 bg-neon-green/10">
                  <Sparkles className="h-5 w-5 text-neon-green" aria-hidden />
                </div>
              </div>

              <ProgressBar
                value={progressReady ? overallPercent : 0}
                label="Overall Academy progress"
                className="mt-4 h-2"
                testId="academy-overall-progress"
              />

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1">
                  <Bookmark className="h-3 w-3" aria-hidden />
                  {progressReady
                    ? `${bookmarkedModules.length} bookmarked`
                    : "Bookmarks loading"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <History className="h-3 w-3" aria-hidden />
                  {progressReady
                    ? `${recentViewed.length} recently viewed`
                    : "History loading"}
                </span>
              </div>

              <div className="mt-4 rounded-xl border border-border bg-surface/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-viz-cyan">
                    {continueTarget.review ? "Review next" : "Continue learning"}
                  </p>
                  <ModuleIcon module={continueTarget.module} size="sm" />
                </div>
                <p className="mt-2 text-xs font-semibold text-text-primary">
                  {continueTarget.module.title}
                </p>
                <p className="mt-0.5 text-sm font-semibold leading-snug text-text-primary">
                  {continueTarget.lesson.title}
                </p>
                <p className="mt-1 text-[11px] text-text-muted">
                  {continueTarget.lesson.estimatedMinutes} min read ·{" "}
                  {continueTarget.module.lessons.length} lessons in module
                </p>
                <Link
                  href={`/academy/${continueTarget.module.id}/${continueTarget.lesson.id}`}
                  data-testid="academy-continue-button"
                  className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-lg bg-neon-green px-3 text-xs font-semibold text-black-deep transition-colors hover:bg-neon-green-hover focus:outline-none focus:ring-2 focus:ring-neon-green focus:ring-offset-2 focus:ring-offset-black-deep"
                >
                  {continueTarget.review
                    ? "Review lesson"
                    : totalCompleted > 0
                      ? "Continue learning"
                      : "Start learning"}
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Global search + filters */}
        <section
          data-testid="academy-search"
          aria-labelledby="academy-search-heading"
          className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2
                id="academy-search-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Search className="h-4 w-4 text-neon-green" aria-hidden />
                Global Academy search
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Search titles, summaries, objectives, tags, and full lesson
                bodies across all 15 modules and 45 lessons. Press Ctrl/⌘+K to
                focus this field.
              </p>
            </div>
            {hasFilters && (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearFilters}
                data-testid="academy-search-clear"
              >
                <X className="mr-1 h-3.5 w-3.5" aria-hidden />
                Clear search &amp; filters
              </Button>
            )}
          </div>

          <div className="mt-4 grid gap-2.5 lg:grid-cols-[1fr_auto_auto_auto]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                aria-hidden
              />
              <Input
                ref={searchInputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setQuery("");
                }}
                placeholder="Search modules, lessons, commands, endpoints, OSINT, ARTEX, terminal..."
                aria-label="Search Academy modules and lessons"
                data-testid="academy-search-input"
                className="h-10 pl-9 pr-8 text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search query"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted hover:bg-surface-hover hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>

            <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wider text-text-muted">
              Difficulty
              <select
                value={difficulty}
                onChange={(event) =>
                  setDifficulty(event.target.value as Difficulty | "all")
                }
                data-testid="academy-filter-difficulty"
                className="h-10 rounded-lg border border-border bg-surface px-3 text-xs text-text-primary focus:border-neon-green/50 focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="all">All difficulties</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wider text-text-muted">
              Category
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                data-testid="academy-filter-category"
                className="h-10 rounded-lg border border-border bg-surface px-3 text-xs text-text-primary focus:border-neon-green/50 focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="all">All categories</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wider text-text-muted">
              Result type
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.target.value as "all" | "module" | "lesson")
                }
                data-testid="academy-filter-kind"
                className="h-10 rounded-lg border border-border bg-surface px-3 text-xs text-text-primary focus:border-neon-green/50 focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="all">Modules &amp; lessons</option>
                <option value="module">Modules only</option>
                <option value="lesson">Lessons only</option>
              </select>
            </label>
          </div>

          {showSearchResults ? (
            <div className="mt-4" data-testid="academy-search-results">
              <p className="mb-2 text-xs text-text-muted">
                {searchResults.length} result
                {searchResults.length === 1 ? "" : "s"}
                {query.trim() ? ` for “${query.trim()}”` : " matching filters"}
              </p>
              {searchResults.length === 0 ? (
                <div
                  data-testid="academy-search-empty"
                  className="rounded-xl border border-dashed border-border bg-black-deep/30 px-4 py-8 text-center"
                >
                  <Search className="mx-auto h-6 w-6 text-text-muted" aria-hidden />
                  <p className="mt-2 text-sm font-medium text-text-primary">
                    No modules or lessons match this search.
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    Try a shorter keyword, another difficulty/category, or clear
                    the filters.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3"
                    onClick={clearFilters}
                  >
                    Reset search and filters
                  </Button>
                </div>
              ) : (
                <ul className="grid max-h-[520px] gap-2 overflow-y-auto pr-1 md:grid-cols-2">
                  {searchResults.map((result: SearchResult) => {
                    const href =
                      result.kind === "lesson" && result.lessonId
                        ? `/academy/${result.moduleId}/${result.lessonId}`
                        : `/academy/${result.moduleId}`;
                    const resultId = `${result.kind}-${result.moduleId}${
                      result.lessonId ? `-${result.lessonId}` : ""
                    }`;
                    return (
                      <li key={resultId}>
                        <Link
                          href={href}
                          data-testid={`academy-search-result-${resultId}`}
                          className="group flex h-full flex-col rounded-xl border border-border bg-surface/60 p-3 transition-colors hover:border-neon-green/35 hover:bg-surface-hover"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="secondary"
                              className="text-[9px] uppercase"
                            >
                              {result.kind}
                            </Badge>
                            <DifficultyBadge difficulty={result.difficulty} />
                            <span className="ml-auto text-[10px] text-text-muted">
                              {result.estimatedMinutes} min
                            </span>
                          </div>
                          <p className="mt-2 text-sm font-semibold text-text-primary group-hover:text-neon-green">
                            {result.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {result.moduleTitle}
                          </p>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-text-secondary">
                            {result.snippet}
                          </p>
                          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-neon-green">
                            Open {result.kind}
                            <ChevronRight className="h-3 w-3" aria-hidden />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <p className="mt-3 text-[11px] text-text-muted">
              Showing all 15 modules below. Enter a query or choose filters to
              search the full Academy content.
            </p>
          )}
        </section>

        {/* Learning paths */}
        <section
          data-testid="academy-learning-paths"
          aria-labelledby="academy-paths-heading"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2
                id="academy-paths-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Compass className="h-4 w-4 text-neon-green" aria-hidden />
                Learning paths
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Curated module sequences. Progress uses your real completed
                lessons.
              </p>
            </div>
            <span className="text-[11px] text-text-muted">
              {LEARNING_PATHS.length} paths
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {LEARNING_PATHS.map((path) => {
              const accent = accentStyle(path.accent);
              const info = pathProgress(path, completedByModule);
              const pathModules = path.moduleIds
                .map((id) => ACADEMY_MODULES.find((item) => item.id === id))
                .filter((item): item is AcademyModule => Boolean(item));
              return (
                <article
                  key={path.id}
                  data-testid={`academy-path-${path.id}`}
                  className="flex flex-col rounded-2xl border border-border bg-graphite/70 p-4"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                        accent.border,
                        accent.bg,
                        accent.text
                      )}
                    >
                      <AcademyIcon name={path.icon} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-text-primary">
                          {path.title}
                        </h3>
                        <DifficultyBadge difficulty={path.difficulty} />
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                        {path.description}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] text-text-muted">
                    <span>
                      {pathModules.length} modules · {info.completed}/
                      {info.total} lessons complete
                    </span>
                    <span className="font-medium text-text-secondary">
                      {info.percent}%
                    </span>
                  </div>
                  <ProgressBar
                    value={info.percent}
                    label={`${path.title} progress`}
                    className="mt-1.5"
                    barClassName={accent.bar}
                    testId={`academy-path-progress-${path.id}`}
                  />

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {pathModules.map((module) => (
                      <Link
                        key={module.id}
                        href={`/academy/${module.id}`}
                        className="rounded-md border border-border bg-surface px-2 py-1 text-[10px] text-text-secondary transition-colors hover:border-neon-green/35 hover:text-text-primary"
                      >
                        {module.title}
                      </Link>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                    <span className="text-[11px] text-text-muted">
                      {info.completed === info.total && info.total > 0
                        ? "Path complete"
                        : info.next
                          ? `Next: ${info.next.module.title}`
                          : "Start this path"}
                    </span>
                    <Link
                      href={
                        info.next
                          ? `/academy/${info.next.module.id}/${info.next.lessonId}`
                          : `/academy/${pathModules[0]?.id ?? ACADEMY_MODULES[0].id}`
                      }
                      data-testid={`academy-path-continue-${path.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-neon-green/30 bg-neon-green/10 px-2.5 py-1.5 text-[11px] font-medium text-neon-green transition-colors hover:bg-neon-green/15"
                    >
                      {info.next ? "Continue path" : "Review path"}
                      <ArrowRight className="h-3 w-3" aria-hidden />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Modules grid */}
        <section
          data-testid="academy-modules"
          aria-labelledby="academy-modules-heading"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="academy-modules-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Layers className="h-4 w-4 text-neon-green" aria-hidden />
                Academy modules
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                All 15 modules in curriculum order. Filtered by difficulty and
                category: {filteredModules.length} of {ACADEMY_MODULES.length}
                {difficulty !== "all"
                  ? ` · ${DIFFICULTY_LABELS[difficulty]}`
                  : ""}
                {category !== "all" ? ` · ${category}` : ""}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "beginner", "intermediate", "advanced"] as const).map(
                (level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setDifficulty(level)}
                    data-testid={`academy-level-${level}`}
                    aria-pressed={difficulty === level}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                      difficulty === level
                        ? "border-neon-green/45 bg-neon-green/10 text-neon-green"
                        : "border-border bg-surface text-text-secondary hover:border-border-hover"
                    )}
                  >
                    {level === "all" ? "All levels" : DIFFICULTY_LABELS[level]}
                  </button>
                )
              )}
            </div>
          </div>

          {filteredModules.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-graphite/40 px-4 py-10 text-center">
              <Layers className="mx-auto h-6 w-6 text-text-muted" aria-hidden />
              <p className="mt-2 text-sm font-medium text-text-primary">
                No modules match these module filters.
              </p>
              <Button
                size="sm"
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  setDifficulty("all");
                  setCategory("all");
                }}
              >
                Reset module filters
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredModules.map((module) => {
                const done = completedByModule[module.id] ?? new Set<string>();
                const completed = done.size;
                const percent = Math.round(
                  (completed / module.lessons.length) * 100
                );
                const accent = accentStyle(module.accent);
                const bookmarked = state.bookmarks.includes(module.id);
                return (
                  <article
                    key={module.id}
                    data-testid={`academy-module-card-${module.id}`}
                    className={cn(
                      "group relative flex flex-col rounded-2xl border border-border bg-graphite/75 p-4 transition-all hover:border-border-hover hover:bg-graphite",
                      accent.glow
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <ModuleIcon module={module} />
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                            Module {module.order} · {module.category}
                          </p>
                          <Link
                            href={`/academy/${module.id}`}
                            data-testid={`academy-module-link-${module.id}`}
                            className="mt-0.5 block text-sm font-semibold leading-snug text-text-primary transition-colors hover:text-neon-green"
                          >
                            {module.title}
                          </Link>
                        </div>
                      </div>
                      <BookmarkButton
                        moduleId={module.id}
                        moduleTitle={module.title}
                        bookmarked={bookmarked}
                        onToggle={() => handleBookmark(module.id)}
                        disabled={loading}
                        className="px-2"
                      />
                    </div>

                    <p className="mt-3 flex-1 text-xs leading-relaxed text-text-secondary">
                      {module.description}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <DifficultyBadge difficulty={module.difficulty} />
                      <ModuleMeta module={module} completedCount={completed} />
                    </div>

                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[10px] text-text-muted">
                        <span>
                          {progressReady
                            ? `${completed} of ${module.lessons.length} lessons complete`
                            : loading
                              ? "Loading saved progress…"
                              : "Progress unavailable"}
                        </span>
                        <span className="font-medium text-text-secondary">
                          {progressReady ? `${percent}%` : "—"}
                        </span>
                      </div>
                      <ProgressBar
                        value={progressReady ? percent : 0}
                        label={`${module.title} progress`}
                        className="mt-1.5"
                        barClassName={accent.bar}
                        testId={`academy-module-progress-${module.id}`}
                      />
                    </div>

                    <Link
                      href={`/academy/${module.id}`}
                      className="mt-4 inline-flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-neon-green/35 hover:text-neon-green"
                    >
                      Open module
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Bookmarks + recently viewed */}
        <section
          data-testid="academy-recent-bookmarks"
          aria-labelledby="academy-recent-heading"
          className="grid gap-4 lg:grid-cols-2"
        >
          <div
            data-testid="academy-bookmarks-section"
            className="rounded-2xl border border-border bg-graphite/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="academy-bookmarks-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Bookmark className="h-4 w-4 text-neon-green" aria-hidden />
                Bookmarked modules
              </h2>
              <span className="text-[11px] text-text-muted">
                {progressReady ? bookmarkedModules.length : "…"} saved
              </span>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              Stored in SQLite through /api/academy/bookmarks. Use any module
              card&apos;s Bookmark button to add or remove a module.
            </p>
            <div className="mt-3 space-y-2">
              {!progressReady ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs text-text-muted">
                  {loading
                    ? "Loading bookmarks from the local backend…"
                    : "Bookmarks unavailable while the backend is offline."}
                </p>
              ) : bookmarkedModules.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs text-text-muted">
                  No bookmarks yet. Bookmark a module to keep it within reach —
                  bookmarks survive reloads and backend restarts.
                </p>
              ) : (
                bookmarkedModules.map((module) => {
                  const done = completedByModule[module.id] ?? new Set<string>();
                  const percent = Math.round(
                    (done.size / module.lessons.length) * 100
                  );
                  return (
                    <Link
                      key={module.id}
                      href={`/academy/${module.id}`}
                      data-testid={`academy-bookmark-item-${module.id}`}
                      className="flex items-center gap-3 rounded-xl border border-border bg-surface/60 px-3 py-2.5 transition-colors hover:border-neon-green/35 hover:bg-surface-hover"
                    >
                      <ModuleIcon module={module} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-text-primary">
                          {module.title}
                        </p>
                        <p className="mt-0.5 text-[10px] text-text-muted">
                          {module.lessons.length} lessons · {percent}% complete
                        </p>
                      </div>
                      <Bookmark className="h-4 w-4 shrink-0 text-neon-green" aria-hidden />
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          <div
            data-testid="academy-recent-section"
            className="rounded-2xl border border-border bg-graphite/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="academy-recent-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <History className="h-4 w-4 text-viz-cyan" aria-hidden />
                Recently viewed
              </h2>
              <span className="text-[11px] text-text-muted">
                {progressReady ? `${recentViewed.length}/5` : "…"}
              </span>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              The five most recently opened modules, recorded when you open a
              module or lesson.
            </p>
            <div className="mt-3 space-y-2">
              {!progressReady ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs text-text-muted">
                  {loading
                    ? "Loading recently viewed modules…"
                    : "Recently viewed modules are unavailable while the backend is offline."}
                </p>
              ) : recentViewed.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs text-text-muted">
                  Nothing viewed yet. Open any module or lesson and it will
                  appear here in most-recent-first order.
                </p>
              ) : (
                recentViewed.map(({ module, viewedAt }) => (
                  <Link
                    key={module.id}
                    href={`/academy/${module.id}`}
                    data-testid={`academy-recent-item-${module.id}`}
                    className="flex items-center gap-3 rounded-xl border border-border bg-surface/60 px-3 py-2.5 transition-colors hover:border-viz-cyan/35 hover:bg-surface-hover"
                  >
                    <ModuleIcon module={module} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-text-primary">
                        {module.title}
                      </p>
                      <p className="mt-0.5 text-[10px] text-text-muted">
                        Viewed {formatViewed(viewedAt)}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
                  </Link>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Troubleshooting shortcuts */}
        <section
          data-testid="academy-troubleshooting-shortcuts"
          aria-labelledby="academy-troubleshooting-heading"
          className="rounded-2xl border border-border bg-graphite/70 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2
                id="academy-troubleshooting-heading"
                className="flex items-center gap-2 text-sm font-semibold text-text-primary"
              >
                <Stethoscope className="h-4 w-4 text-viz-orange" aria-hidden />
                Troubleshooting shortcuts
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Jump directly to evidence-first troubleshooting lessons or the
                real workspace tools they reference.
              </p>
            </div>
            <Link
              href="/academy/troubleshooting"
              className="inline-flex items-center gap-1 text-xs font-medium text-neon-green hover:underline"
            >
              Open Troubleshooting Centre
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {TROUBLESHOOTING_SHORTCUTS.map((shortcut) => {
              const Icon = shortcut.icon;
              const accent = accentStyle(shortcut.accent);
              return (
                <Link
                  key={shortcut.slug}
                  href={shortcut.href}
                  data-testid={`academy-troubleshooting-link-${shortcut.slug}`}
                  className="group rounded-xl border border-border bg-surface/60 p-3 transition-colors hover:border-viz-orange/35 hover:bg-surface-hover"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-lg border",
                        accent.border,
                        accent.bg,
                        accent.text
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <p className="text-xs font-semibold text-text-primary group-hover:text-viz-orange">
                      {shortcut.title}
                    </p>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
                    {shortcut.description}
                  </p>
                </Link>
              );
            })}
          </div>

          <div className="mt-3 border-t border-border/60 pt-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              Workspace diagnostics shortcuts
            </p>
            <div className="flex flex-wrap gap-2">
              {WORKSPACE_SHORTCUTS.map((shortcut) => {
                const Icon = shortcut.icon;
                return (
                  <Link
                    key={shortcut.slug}
                    href={shortcut.href}
                    data-testid={`academy-workspace-link-${shortcut.slug}`}
                    title={shortcut.description}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {shortcut.title}
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pb-2 pt-1 text-[10px] text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3 w-3" aria-hidden />
            Academy learner state persists through /api/academy/* in the local
            SQLite database (schema v24).
          </span>
          <span>
            Content snapshot verified 2026-12-30 · live registry panels read
            current backend status
          </span>
        </footer>
      </div>

      <GuidedTour
        active={tourActive}
        tourId={ACADEMY_DASHBOARD_TOUR_ID}
        title="Academy dashboard tour"
        steps={ACADEMY_DASHBOARD_TOUR_STEPS}
        onClose={() => setTourActive(false)}
        onStart={startTour}
        onUpdate={updateTour}
      />
    </PageShell>
  );
}

export default AcademyDashboard;
