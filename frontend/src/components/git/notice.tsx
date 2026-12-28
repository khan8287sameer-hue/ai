"use client";

import type { ElementType, ReactNode } from "react";
import { AlertCircle, CircleCheck, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type NoticeKind = "success" | "error" | "info";

interface NoticeProps {
  kind: NoticeKind;
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const STYLES: Record<NoticeKind, string> = {
  success: "border-neon-green/30 bg-neon-green/10 text-neon-green",
  error:
    "border-status-disconnected/40 bg-status-disconnected/10 text-red-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-200",
};

const ICONS: Record<NoticeKind, ElementType> = {
  success: CircleCheck,
  error: AlertCircle,
  info: Info,
};

export function Notice({ kind, children, onDismiss, className }: NoticeProps) {
  const Icon = ICONS[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-relaxed",
        STYLES[kind],
        className
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
        {children}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
