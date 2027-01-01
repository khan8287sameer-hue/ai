export type Difficulty = "beginner" | "intermediate" | "advanced";

export type ModuleCategory =
  | "Foundations"
  | "Platform"
  | "Build & Automate"
  | "Security"
  | "Operations";

export type CalloutTone = "info" | "warning" | "success" | "danger";

export type LiveWidgetKind = "tools" | "skills" | "agents" | "artex";

export type AcademyBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "code"; language?: string; label?: string; code: string; copyable?: boolean }
  | { type: "callout"; tone: CalloutTone; title: string; text: string }
  | { type: "steps"; title?: string; items: Array<{ title: string; detail: string }> }
  | { type: "table"; headers: string[]; rows: string[][]; caption?: string }
  | { type: "example"; title: string; input: string; output?: string; note?: string }
  | { type: "facts"; items: Array<{ label: string; value: string }> }
  | { type: "diagram"; title: string; nodes: string[]; note?: string }
  | { type: "live"; widget: LiveWidgetKind };

export interface KnowledgeCheck {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface PracticalExercise {
  title: string;
  scenario: string;
  steps: string[];
  successCriteria: string[];
}

export interface AcademyLesson {
  id: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  difficulty?: Difficulty;
  objectives: string[];
  blocks: AcademyBlock[];
  knowledgeCheck: KnowledgeCheck;
  exercise: PracticalExercise;
  relatedLessons: string[];
  tags: string[];
}

export interface AcademyModule {
  id: string;
  order: number;
  title: string;
  description: string;
  overview: string;
  difficulty: Difficulty;
  category: ModuleCategory;
  estimatedMinutes: number;
  icon: string;
  accent: string;
  apiEndpoints: string[];
  lessons: AcademyLesson[];
  relatedModules: string[];
}

export interface LearningPath {
  id: string;
  title: string;
  description: string;
  moduleIds: string[];
  difficulty: Difficulty;
  icon: string;
  accent: string;
}

export interface SearchResult {
  kind: "module" | "lesson";
  moduleId: string;
  lessonId?: string;
  title: string;
  snippet: string;
  moduleTitle: string;
  difficulty: Difficulty;
  estimatedMinutes: number;
  score: number;
}
