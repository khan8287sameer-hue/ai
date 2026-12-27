"use client";

import { ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { LucideIcon } from "lucide-react";

interface PlaceholderScreenProps {
  title: string;
  description: string;
  phase?: number;
  icon?: LucideIcon;
  actionLabel?: string;
  onAction?: () => void;
}

export function PlaceholderScreen({
  title,
  description,
  phase,
  icon: Icon = ShieldAlert,
  actionLabel,
  onAction,
}: PlaceholderScreenProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center min-h-[400px]">
      <div className="w-16 h-16 rounded-lg bg-surface border border-border flex items-center justify-center mb-6">
        <Icon className="w-8 h-8 text-text-muted" />
      </div>
      <h2 className="text-2xl font-semibold text-text-primary mb-2">{title}</h2>
      <p className="text-text-secondary mb-6 max-w-md px-4">{description}</p>

      {phase && (
        <Badge
          variant="secondary"
          className="mb-6 uppercase tracking-wider text-xs font-bold"
        >
          Phase {phase} — Coming Soon
        </Badge>
      )}

      {actionLabel && onAction && (
        <Button variant="ghost" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
