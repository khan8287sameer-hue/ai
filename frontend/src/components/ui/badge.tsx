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
      "border-status-warning/30 bg-status-warning/10 text-status-warning",
    destructive:
      "border-status-disconnected/30 bg-status-disconnected/10 text-status-disconnected",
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
