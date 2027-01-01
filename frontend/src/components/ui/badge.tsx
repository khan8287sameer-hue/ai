"use client";

import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "success" | "warning" | "destructive" | "brand";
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
      "border-green-500/30 bg-green-500/10 text-green-500",
    warning:
      "border-amber-500/30 bg-amber-500/10 text-amber-500",
    destructive:
      "border-red-500/30 bg-red-500/10 text-red-500",
    brand:
      "border-brand-violet/30 bg-brand-violet/10 text-brand",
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
