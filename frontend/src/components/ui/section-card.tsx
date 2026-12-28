"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionCardProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  description?: string;
  padded?: boolean;
  bordered?: boolean;
  children?: ReactNode;
  accent?: "cyan" | "green" | "purple" | "magenta" | "orange" | "red";
}

export function SectionCard({
  className,
  title,
  description,
  padded = true,
  bordered = true,
  children,
  accent,
}: SectionCardProps) {
  const accentStyles: Record<string, string> = {
    cyan: "border-viz-cyan/30 bg-viz-cyan/5",
    green: "border-neon-green/30 bg-neon-green/5",
    purple: "border-viz-purple/30 bg-viz-purple/5",
    magenta: "border-viz-magenta/30 bg-viz-magenta/5",
    orange: "border-viz-orange/30 bg-viz-orange/5",
    red: "border-viz-red/30 bg-viz-red/5",
  };

  return (
    <div
      className={cn(
        "rounded-lg bg-surface transition-colors",
        bordered && "border border-border",
        padded && "p-6",
        accent && accentStyles[accent],
        className
      )}
    >
      {title || description ? (
        <div className="flex flex-col space-y-1 pb-4 mb-4 border-b border-border/50">
          {title && (
            <h3 className="text-sm font-semibold tracking-tight text-text-primary">
              {title}
            </h3>
          )}
          {description && (
            <p className="text-xs text-text-muted">{description}</p>
          )}
        </div>
      ) : null}
      <div className="pb-6">{children}</div>
    </div>
  );
}

export interface SectionCardGridProps {
  children: ReactNode;
  className?: string;
}

export function SectionCardGrid({ children, className }: SectionCardGridProps) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4", className)}>
      {children}
    </div>
  );
}
