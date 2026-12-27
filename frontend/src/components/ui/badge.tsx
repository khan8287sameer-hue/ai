"use client";

import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "success" | "warning" | "destructive";
}

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  const variants = {
    default: "border-border bg-surface text-text-secondary",
    secondary:
      "border-border bg-surface-hover text-text-secondary hover:bg-surface-hover",
    success:
      "border-neon-green/30 bg-neon-green/10 text-neon-green",
    warning:
      "border-f59e0b/30 bg-f59e0b/10 text-f59e0b",
    destructive:
      "border-ef4444/30 bg-ef4444/10 text-ef4444",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider",
        variants[variant],
        className
      )}
      {...props}
    />
  );
}
