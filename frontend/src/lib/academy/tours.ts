export interface TourStep {
  id: string;
  title: string;
  description: string;
  /** CSS selector for the real UI element to highlight. */
  target?: string;
}

export const DASHBOARD_TOUR_ID = "dashboard-onboarding";
export const ACADEMY_DASHBOARD_TOUR_ID = "academy-dashboard";
export const ACADEMY_MODULE_TOUR_ID = "academy-module";
export const ACADEMY_LESSON_TOUR_ID = "academy-lesson";

export const DASHBOARD_TOUR_STEPS: TourStep[] = [
  {
    id: "command-centre",
    title: "Command Centre",
    description:
      "This hero shows live host telemetry, runtime state, and model readiness from the local backend. It is not decorative — every value comes from a real API response.",
    target: '[data-testid="command-hero"]',
  },
  {
    id: "command-palette",
    title: "Command Palette",
    description:
      "Open the command palette from here or with Ctrl+K to jump between workspaces, search, refresh, or change the active model.",
    target: '[data-testid="hero-command-input"]',
  },
  {
    id: "command-controls",
    title: "Command Controls",
    description:
      "Start or stop the managed local Ollama process, open Chat, Terminal, Intelligence or Knowledge, and manage approvals and notifications.",
    target: '[data-testid="command-controls-panel"]',
  },
  {
    id: "academy-help",
    title: "Academy and Guided Tours",
    description:
      "Reopen this welcome, replay the Dashboard tour, or open ELEVYN ACADEMY from this strip. Academy progress, bookmarks, and tour state are stored in SQLite.",
    target: '[data-testid="dashboard-tour-hooks"]',
  },
];

export const ACADEMY_DASHBOARD_TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "Your learning dashboard",
    description:
      "Progress, bookmarks, and recently viewed modules come from /api/academy/state in the local SQLite database. Completed lessons and reading time update as you learn.",
    target: '[data-testid="academy-welcome"]',
  },
  {
    id: "search",
    title: "Global Academy search",
    description:
      "Search all 15 modules and 45 lessons by title, summary, objectives, tags, or lesson body. Filter by difficulty, category, or result kind.",
    target: '[data-testid="academy-search"]',
  },
  {
    id: "learning-paths",
    title: "Learning paths",
    description:
      "Curated sequences of modules for new users, AI builders, security investigators, and operations troubleshooters. Path progress is calculated from your real completed lessons.",
    target: '[data-testid="academy-learning-paths"]',
  },
  {
    id: "modules",
    title: "The 15 Academy modules",
    description:
      "Modules appear in curriculum order. Each card shows difficulty, category, lesson count, estimated time, real completion progress, and a persisted bookmark toggle.",
    target: '[data-testid="academy-modules"]',
  },
  {
    id: "recent-bookmarks",
    title: "Bookmarks and recently viewed",
    description:
      "Bookmarked modules and the five most recently opened modules are stored on the backend, so they survive reloads and backend restarts.",
    target: '[data-testid="academy-recent-bookmarks"]',
  },
];

export const ACADEMY_MODULE_TOUR_STEPS: TourStep[] = [
  {
    id: "module-hero",
    title: "Module overview",
    description:
      "Each module opens with its purpose, difficulty, category, API surface, real completion progress, bookmark control, and a continue button that jumps to your next incomplete lesson.",
    target: '[data-testid="module-hero"]',
  },
  {
    id: "module-progress",
    title: "Persisted module progress",
    description:
      "Completion is calculated from lesson progress records in SQLite. Opening the module records it in recently viewed — capped at five entries.",
    target: '[data-testid="module-progress-card"]',
  },
  {
    id: "module-lessons",
    title: "Lesson list",
    description:
      "Lessons show summary, reading time, difficulty label, and completion state. Select any lesson to open the full structured guide.",
    target: '[data-testid="module-lesson-list"]',
  },
  {
    id: "module-related",
    title: "Related modules",
    description:
      "Follow related modules to continue a learning path, or return to the Academy dashboard to search or review bookmarks.",
    target: '[data-testid="module-related"]',
  },
];

export const ACADEMY_LESSON_TOUR_STEPS: TourStep[] = [
  {
    id: "lesson-header",
    title: "Lesson header",
    description:
      "Breadcrumbs, difficulty, estimated reading time, module progress, and the module bookmark button are always visible at the top of the lesson.",
    target: '[data-testid="lesson-header"]',
  },
  {
    id: "lesson-objectives",
    title: "Objectives and structured content",
    description:
      "Every lesson states its learning objectives and renders structured explanations, tables, steps, examples, warnings, and copyable code blocks.",
    target: '[data-testid="lesson-objectives"]',
  },
  {
    id: "lesson-content",
    title: "Copyable commands and live data",
    description:
      "Code blocks include a Copy button. Lessons that describe live registries embed panels that read real tool, skill, agent, or ARTEX status from the backend.",
    target: '[data-testid="lesson-content"]',
  },
  {
    id: "lesson-knowledge-check",
    title: "Knowledge check",
    description:
      "Answer the knowledge check to verify understanding. Feedback explains the correct answer and can be retried; it never fakes a pass.",
    target: '[data-testid="lesson-knowledge-check"]',
  },
  {
    id: "lesson-complete-actions",
    title: "Complete and navigate",
    description:
      "Mark the lesson complete to persist progress, then move with Previous/Next lesson or follow related lessons.",
    target: '[data-testid="lesson-complete-actions"]',
  },
];
