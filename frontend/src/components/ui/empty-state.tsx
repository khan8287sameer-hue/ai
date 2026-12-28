"use client";

import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  accent?: "cyan" | "green" | "purple" | "magenta" | "orange" | "red";
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon: Icon,
  accent = "green",
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  const accentStyles: Record<string, string> = {
    cyan: "text-viz-cyan border-viz-cyan/20 bg-viz-cyan/5",
    green: "text-neon-green border-neon-green/20 bg-neon-green/5",
    purple: "text-viz-purple border-viz-purple/20 bg-viz-purple/5",
    magenta: "text-viz-magenta border-viz-magenta/20 bg-viz-magenta/5",
    orange: "text-viz-orange border-viz-orange/20 bg-viz-orange/5",
    red: "text-viz-red border-viz-red/20 bg-viz-red/5",
  };

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center py-20",
        className
      )}
    >
      {Icon && (
        <div
          className={cn(
            "w-16 h-16 rounded-xl flex items-center justify-center mb-5",
            accentStyles[accent]
          )}
        >
          <Icon className="w-8 h-8" />
        </div>
      )}
      <h2 className="text-sm font-semibold text-text-primary mb-2">
        {title}
      </h2>
      {description && (
        <p className="text-xs text-text-muted mb-6 max-w-md px-4 leading-relaxed">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <Button variant="ghost" onClick={onAction} className="text-[11px]">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  title: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title,
  message,
  onRetry,
  retryLabel = "Retry",
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center py-16",
        className
      )}
    >
      <div className="w-16 h-16 rounded-xl border border-viz-red/30 bg-viz-red/5 flex items-center justify-center mb-4">
        <span className="text-viz-red" aria-hidden>
          !
        </span>
      </div>
      <h2 className="text-sm font-semibold text-text-primary mb-2">{title}</h2>
      <p className="text-xs text-text-muted mb-6 max-w-md px-4 leading-relaxed">
        {message}
      </p>
      {onRetry && (
        <Button variant="ghost" onClick={onRetry} className="text-[11px]">
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

interface LoadingStateProps {
  message?: string;
  className?: string;
}

export function LoadingState({
  message = "Loading…",
  className,
}: LoadingStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center py-16", className)}>
      <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
      <p className="text-xs text-text-muted">{message}</p>
    </div>
  );
}
