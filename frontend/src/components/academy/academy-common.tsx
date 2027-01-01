"use client";

import { Bookmark, BookmarkCheck, Clock, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AcademyModule, Difficulty } from "@/lib/academy/types";
import { DIFFICULTY_LABELS } from "@/lib/academy/modules";
import { AcademyIcon, accentStyle } from "./academy-icons";

export const DIFFICULTY_STYLES: Record<Difficulty, string> = {
  beginner: "border-neon-green/30 bg-neon-green/10 text-neon-green",
  intermediate: "border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan",
  advanced: "border-viz-purple/35 bg-viz-purple/10 text-viz-purple",
};

export function DifficultyBadge({
  difficulty,
  className,
}: {
  difficulty: Difficulty;
  className?: string;
}) {
  return (
    <Badge
      variant="default"
      className={cn(
        "border text-[9px] uppercase tracking-wider",
        DIFFICULTY_STYLES[difficulty],
        className
      )}
    >
      {DIFFICULTY_LABELS[difficulty]}
    </Badge>
  );
}

export function ProgressBar({
  value,
  label,
  className,
  barClassName,
  testId,
}: {
  value: number;
  label: string;
  className?: string;
  barClassName?: string;
  testId?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-testid={testId}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-hover", className)}
    >
      <div
        className={cn("h-full rounded-full bg-neon-green transition-[width] duration-300", barClassName)}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function BookmarkButton({
  moduleId,
  moduleTitle,
  bookmarked,
  onToggle,
  disabled = false,
  size = "sm",
  className,
}: {
  moduleId: string;
  moduleTitle: string;
  bookmarked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={bookmarked}
      aria-label={
        bookmarked
          ? `Remove bookmark for ${moduleTitle}`
          : `Bookmark ${moduleTitle}`
      }
      title={bookmarked ? "Remove bookmark" : "Bookmark module"}
      data-testid={`academy-bookmark-${moduleId}`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-neon-green disabled:pointer-events-none disabled:opacity-50",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-xs",
        bookmarked
          ? "border-neon-green/35 bg-neon-green/10 text-neon-green hover:bg-neon-green/15"
          : "border-border bg-surface text-text-secondary hover:border-border-hover hover:text-text-primary",
        className
      )}
    >
      {bookmarked ? (
        <BookmarkCheck className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Bookmark className="h-3.5 w-3.5" aria-hidden />
      )}
      <span>{bookmarked ? "Bookmarked" : "Bookmark"}</span>
    </button>
  );
}

export function ModuleIcon({
  module,
  size = "md",
}: {
  module: AcademyModule;
  size?: "sm" | "md" | "lg";
}) {
  const accent = accentStyle(module.accent);
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl border",
        accent.border,
        accent.bg,
        accent.text,
        size === "sm" && "h-9 w-9",
        size === "md" && "h-11 w-11",
        size === "lg" && "h-14 w-14"
      )}
    >
      <AcademyIcon
        name={module.icon}
        className={cn(
          size === "sm" && "h-4 w-4",
          size === "md" && "h-5 w-5",
          size === "lg" && "h-7 w-7"
        )}
      />
    </div>
  );
}

export function ModuleMeta({
  module,
  completedCount,
  className,
}: {
  module: AcademyModule;
  completedCount?: number;
  className?: string;
}) {
  const total = module.lessons.length;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted",
        className
      )}
    >
      <span className="inline-flex items-center gap-1">
        <Layers className="h-3 w-3" aria-hidden />
        {total} lesson{total === 1 ? "" : "s"}
        {typeof completedCount === "number" && completedCount > 0
          ? ` · ${completedCount} complete`
          : ""}
      </span>
      <span className="inline-flex items-center gap-1">
        <Clock className="h-3 w-3" aria-hidden />
        {module.estimatedMinutes} min
      </span>
    </div>
  );
}
