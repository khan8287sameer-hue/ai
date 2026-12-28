"use client";

import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps extends HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function PageHeader({
  className,
  title,
  subtitle,
  actions,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 mb-6",
        className
      )}
    >
      <div className="flex flex-col">
        <h2 className="text-sm font-semibold tracking-tight text-text-primary">
          {title}
        </h2>
        {subtitle && <p className="text-xs text-text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

interface PageSectionProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

export function PageSection({
  className,
  title,
  description,
  children,
}: PageSectionProps) {
  return (
    <section
      className={cn("space-y-4 mb-8", className)}
    >
      {title || description ? (
        <div className="flex flex-col space-y-1 pb-3 mb-4 border-b border-border/50">
          {title && (
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {title}
            </h3>
          )}
          {description && (
            <p className="text-xs text-text-secondary">{description}</p>
          )}
        </div>
      ) : null}
      {children}
    </section>
  );
}
