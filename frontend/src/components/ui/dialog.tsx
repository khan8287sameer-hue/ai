"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: DialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "Dialog"}
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={() => onOpenChange(false)}
        className="absolute right-4 top-4 rounded-md p-2 text-text-muted hover:bg-surface-hover hover:text-text-primary transition-colors"
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
      <div
        className="relative w-full max-w-lg bg-surface border border-border rounded-lg shadow-xl flex flex-col"
      >
        {title && (
          <div className="flex items-center justify-between gap-2 px-6 py-4 border-b border-border/60">
            <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
            {description && (
              <p className="text-xs text-text-muted">{description}</p>
            )}
          </div>
        )}
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}
