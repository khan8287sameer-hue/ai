/* eslint-disable @next/next/no-assign-module-variable -- local Academy module data objects, not webpack modules */

import type {
  AcademyBlock,
  AcademyLesson,
  AcademyModule,
  Difficulty,
  LearningPath,
  SearchResult,
} from "./types";
import { CORE_MODULES } from "./modules-core";
import { PLATFORM_MODULES } from "./modules-platform";
import { OPS_MODULES } from "./modules-ops";

export const ACADEMY_MODULES: AcademyModule[] = [
  ...CORE_MODULES,
  ...PLATFORM_MODULES,
  ...OPS_MODULES,
].sort((a, b) => a.order - b.order);

export const ACADEMY_MODULE_IDS = ACADEMY_MODULES.map((m) => m.id);

export const DIFFICULTY_ORDER: Record<Difficulty, number> = {
  beginner: 0,
  intermediate: 1,
  advanced: 2,
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

export const LEARNING_PATHS: LearningPath[] = [
  {
    id: "new-to-elevyn",
    title: "New to elevyn.log",
    description:
      "Start here: orient yourself, learn the Dashboard, complete a safe first workflow, and navigate the app shell with confidence.",
    moduleIds: [
      "getting-started",
      "dashboard-guide",
      "chat-ai-workspace",
      "settings-academy",
    ],
    difficulty: "beginner",
    icon: "Rocket",
    accent: "green",
  },
  {
    id: "ai-automation-builder",
    title: "AI & Automation Builder",
    description:
      "Work with projects and Git, understand the real capability registry, run wired skills, and coordinate specialist agents safely.",
    moduleIds: [
      "chat-ai-workspace",
      "projects-git",
      "tools-academy",
      "skills-academy",
      "agents-academy",
    ],
    difficulty: "intermediate",
    icon: "Workflow",
    accent: "purple",
  },
  {
    id: "security-investigator",
    title: "Security Investigator",
    description:
      "Learn evidence-led OSINT, ARTEX integration boundaries, the terminal approval gateway, and the Security Center evidence workflow.",
    moduleIds: [
      "osint-academy",
      "artex-academy",
      "terminal-academy",
      "security-integrations",
      "agents-academy",
    ],
    difficulty: "advanced",
    icon: "ShieldCheck",
    accent: "red",
  },
  {
    id: "operations-troubleshooter",
    title: "Operations & Troubleshooter",
    description:
      "Read Intelligence honestly, diagnose runtime and service issues, manage settings and backups, and keep a copy-ready command reference.",
    moduleIds: [
      "intelligence-centre",
      "troubleshooting",
      "settings-academy",
      "command-reference",
    ],
    difficulty: "intermediate",
    icon: "Stethoscope",
    accent: "amber",
  },
];

export function getModule(moduleId: string): AcademyModule | undefined {
  return ACADEMY_MODULES.find((m) => m.id === moduleId);
}

export function getLesson(
  moduleId: string,
  lessonId: string
): { module: AcademyModule; lesson: AcademyLesson; index: number } | undefined {
  const module = getModule(moduleId);
  if (!module) return undefined;
  const index = module.lessons.findIndex((l) => l.id === lessonId);
  if (index < 0) return undefined;
  return { module, lesson: module.lessons[index], index };
}

export function getAllLessonRefs(): Array<{
  module: AcademyModule;
  lesson: AcademyLesson;
  lessonIndex: number;
}> {
  const refs: Array<{
    module: AcademyModule;
    lesson: AcademyLesson;
    lessonIndex: number;
  }> = [];
  for (const module of ACADEMY_MODULES) {
    module.lessons.forEach((lesson, lessonIndex) => {
      refs.push({ module, lesson, lessonIndex });
    });
  }
  return refs;
}

export const TOTAL_LESSON_COUNT = ACADEMY_MODULES.reduce(
  (sum, module) => sum + module.lessons.length,
  0
);

export const TOTAL_ESTIMATED_MINUTES = ACADEMY_MODULES.reduce(
  (sum, module) => sum + module.estimatedMinutes,
  0
);

export function parseLessonRef(
  ref: string
): { moduleId: string; lessonId: string } | null {
  const [moduleId, lessonId] = ref.split("/");
  if (!moduleId || !lessonId) return null;
  return { moduleId, lessonId };
}

export function blockToPlainText(block: AcademyBlock): string {
  switch (block.type) {
    case "paragraph":
    case "heading":
      return block.text;
    case "list":
      return block.items.join(" ");
    case "code":
      return `${block.label ?? ""} ${block.code}`;
    case "callout":
      return `${block.title} ${block.text}`;
    case "steps":
      return `${block.title ?? ""} ${block.items
        .map((item) => `${item.title} ${item.detail}`)
        .join(" ")}`;
    case "table":
      return `${block.caption ?? ""} ${block.headers.join(" ")} ${block.rows
        .map((row) => row.join(" "))
        .join(" ")}`;
    case "example":
      return `${block.title} ${block.input} ${block.output ?? ""} ${block.note ?? ""}`;
    case "facts":
      return block.items.map((i) => `${i.label} ${i.value}`).join(" ");
    case "diagram":
      return `${block.title} ${block.nodes.join(" ")} ${block.note ?? ""}`;
    case "live":
      return `live ${block.widget} registry panel`;
    default:
      return "";
  }
}

function makeSnippet(text: string, query: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const lower = normalized.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx < 0) return `${normalized.slice(0, maxLength - 1)}...`;
  const start = Math.max(0, idx - 50);
  const end = Math.min(normalized.length, start + maxLength);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < normalized.length ? "..." : "";
  return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
}

export interface SearchOptions {
  difficulty?: Difficulty | "all";
  category?: string;
  kind?: "all" | "module" | "lesson";
  limit?: number;
}

export function searchAcademy(
  rawQuery: string,
  options: SearchOptions = {}
): SearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  const tokens = query.split(/\s+/).filter(Boolean);
  const { difficulty = "all", category = "all", kind = "all", limit = 50 } = options;
  const results: SearchResult[] = [];

  const matchesFilters = (module: AcademyModule) => {
    if (difficulty !== "all" && module.difficulty !== difficulty) return false;
    if (category !== "all" && category !== "" && module.category !== category) {
      return false;
    }
    return true;
  };

  for (const module of ACADEMY_MODULES) {
    if (!matchesFilters(module)) continue;
    const lessonPlain = module.lessons
      .map((lesson) =>
        [
          lesson.title,
          lesson.summary,
          lesson.objectives.join(" "),
          lesson.tags.join(" "),
          lesson.blocks.map(blockToPlainText).join(" "),
        ].join(" ")
      )
      .join(" ");

    const moduleHaystack = [
      module.title,
      module.description,
      module.overview,
      module.category,
      module.difficulty,
      module.apiEndpoints.join(" "),
      lessonPlain,
    ]
      .join(" ")
      .toLowerCase();

    const moduleTitleLower = module.title.toLowerCase();
    const moduleBodyLower = [module.description, module.overview]
      .join(" ")
      .toLowerCase();

    if (kind !== "lesson") {
      let score = 0;
      let matched = tokens.length === 0;
      if (tokens.length === 0) {
        score = 1;
      } else {
        const allTokens = tokens.every((token) => moduleHaystack.includes(token));
        if (allTokens) {
          matched = true;
          for (const token of tokens) {
            if (moduleTitleLower.includes(token)) score += 12;
            else if (moduleBodyLower.includes(token)) score += 5;
            else if (module.id.includes(token)) score += 6;
            else score += 1;
          }
          if (moduleTitleLower.includes(query)) score += 25;
        }
      }
      if (matched) {
        results.push({
          kind: "module",
          moduleId: module.id,
          title: module.title,
          snippet:
            tokens.length === 0
              ? module.description
              : makeSnippet(`${module.description} ${module.overview}`, query),
          moduleTitle: module.title,
          difficulty: module.difficulty,
          estimatedMinutes: module.estimatedMinutes,
          score: score + 4,
        });
      }
    }

    if (kind === "module") continue;

    for (const lesson of module.lessons) {
      const titleLower = lesson.title.toLowerCase();
      const summaryLower = lesson.summary.toLowerCase();
      const objectivesLower = lesson.objectives.join(" ").toLowerCase();
      const tagsLower = lesson.tags.join(" ").toLowerCase();
      const bodyLower = lesson.blocks.map(blockToPlainText).join(" ").toLowerCase();
      const haystack = `${titleLower} ${summaryLower} ${objectivesLower} ${tagsLower} ${bodyLower}`;

      let score = 0;
      let matched = tokens.length === 0;
      if (tokens.length === 0) {
        score = 1;
      } else {
        const allTokens = tokens.every(
          (token) => haystack.includes(token) || module.title.toLowerCase().includes(token)
        );
        if (allTokens) {
          matched = true;
          for (const token of tokens) {
            if (titleLower.includes(token)) score += 16;
            else if (tagsLower.includes(token)) score += 9;
            else if (summaryLower.includes(token)) score += 8;
            else if (objectivesLower.includes(token)) score += 5;
            else if (bodyLower.includes(token)) score += 2;
            else if (module.title.toLowerCase().includes(token)) score += 1;
          }
          if (titleLower.includes(query)) score += 30;
          if (summaryLower.includes(query)) score += 10;
        }
      }
      if (!matched) continue;

      const source =
        bodyLower.includes(query) || tokens.length === 0
          ? `${lesson.summary} ${lesson.blocks.map(blockToPlainText).join(" ")}`
          : lesson.summary;
      results.push({
        kind: "lesson",
        moduleId: module.id,
        lessonId: lesson.id,
        title: lesson.title,
        snippet: makeSnippet(source, query || lesson.summary),
        moduleTitle: module.title,
        difficulty: lesson.difficulty ?? module.difficulty,
        estimatedMinutes: lesson.estimatedMinutes,
        score,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.kind !== b.kind) return a.kind === "lesson" ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  return results.slice(0, limit);
}

export function moduleLessonCount(module: AcademyModule): number {
  return module.lessons.length;
}

export function moduleProgressPercent(
  module: AcademyModule,
  completedLessonIds: string[]
): number {
  if (module.lessons.length === 0) return 0;
  const completed = new Set(completedLessonIds);
  const count = module.lessons.filter((l) => completed.has(l.id)).length;
  return Math.round((count / module.lessons.length) * 100);
}
