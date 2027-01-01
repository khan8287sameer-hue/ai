"use client";

/**
 * Shared Command Centre UI primitives: panel frame with data-provenance
 * header, status badges, fullscreen support, and small formatting helpers.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AlertTriangle,
  Maximize2,
  Minimize2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatClock, formatDateTime, relativeTimeFromNow } from "@/lib/viz-theme";

export function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

export function formatUptime(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(totalSeconds)) {
    return "—";
  }
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  if (days > 0) return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
  if (hours > 0) return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatGiB(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(1)} GB`;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? `${singular}s`}`;
}

export type DashStatus =
  | "live"
  | "violet"
  | "loading"
  | "error"
  | "empty"
  | "paused"
  | "degraded"
  | "unsupported";

const STATUS_STYLES: Record<DashStatus, { dot: string; text: string; bg: string; border: string; label: string }> = {
  live: {
    dot: "bg-viz-green",
    text: "text-viz-green",
    bg: "bg-viz-green/10",
    border: "border-viz-green/30",
    label: "Live",
  },
  loading: {
    dot: "bg-viz-cyan animate-pulse",
    text: "text-viz-cyan",
    bg: "bg-viz-cyan/10",
    border: "border-viz-cyan/30",
    label: "Loading",
  },
  error: {
    dot: "bg-viz-red",
    text: "text-viz-red",
    bg: "bg-viz-red/10",
    border: "border-viz-red/35",
    label: "Error",
  },
  violet: {
    dot: "bg-brand-violet",
    text: "text-brand",
    bg: "bg-brand-violet/10",
    border: "border-brand-violet/30",
    label: "Active",
  },
  empty: {
    dot: "bg-slate-400",
    text: "text-slate-300",
    bg: "bg-slate-400/10",
    border: "border-slate-400/25",
    label: "No data yet",
  },
  paused: {
    dot: "bg-viz-orange",
    text: "text-viz-orange",
    bg: "bg-viz-orange/10",
    border: "border-viz-orange/30",
    label: "Paused",
  },
  degraded: {
    dot: "bg-viz-orange",
    text: "text-viz-orange",
    bg: "bg-viz-orange/10",
    border: "border-viz-orange/30",
    label: "Degraded",
  },
  unsupported: {
    dot: "bg-viz-purple",
    text: "text-viz-purple",
    bg: "bg-viz-purple/10",
    border: "border-viz-purple/30",
    label: "Unsupported",
  },
};

export function StatusBadge({
  status,
  label,
  testId,
}: {
  status: DashStatus;
  label?: string;
  testId?: string;
}) {
  const style = STATUS_STYLES[status];
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]",
        style.bg,
        style.border,
        style.text
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
      {label ?? style.label}
    </span>
  );
}

export function SourceChip({
  source,
  updatedAt,
  testId,
}: {
  source: string;
  updatedAt?: string | null;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      title={updatedAt ? `Last updated ${formatDateTime(updatedAt)}` : undefined}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-text-muted"
    >
      <span className="shrink-0 text-viz-cyan/80">SRC</span>
      <span className="truncate">{source}</span>
      {updatedAt && (
        <span className="shrink-0 text-text-muted/70">· {formatClock(updatedAt)}</span>
      )}
    </span>
  );
}

export function useFullscreen<T extends HTMLElement>(
  ref: RefObject<T | null>
): { isFullscreen: boolean; supported: boolean; toggle: () => void } {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSupported(typeof document !== "undefined" && document.fullscreenEnabled === true);
    }, 0);
    const onChange = () => {
      setIsFullscreen(Boolean(ref.current && document.fullscreenElement === ref.current));
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [ref]);

  const toggle = useCallback(() => {
    const el = ref.current;
    if (!el || typeof document === "undefined" || !document.fullscreenEnabled) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen().catch(() => undefined);
    }
  }, [ref]);

  return { isFullscreen, supported, toggle };
}

const ACCENTS: Record<string, { line: string; icon: string; glow: string }> = {
  cyan: {
    line: "from-viz-cyan/70 via-viz-blue/40 to-transparent",
    icon: "border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan",
    glow: "shadow-[0_24px_70px_-40px_rgba(34,228,255,0.45)]",
  },
  green: {
    line: "from-viz-green/70 via-viz-teal/40 to-transparent",
    icon: "border-viz-green/30 bg-viz-green/10 text-viz-green",
    glow: "shadow-[0_24px_70px_-40px_rgba(0,255,136,0.4)]",
  },
  violet: {
    line: "from-brand-violet/70 via-brand-blue/40 to-transparent",
    icon: "border-brand-violet/30 bg-brand-violet/10 text-brand",
    glow: "shadow-[0_24px_70px_-40px_rgba(168,85,247,0.45)]",
  },
  purple: {
    line: "from-viz-purple/70 via-viz-magenta/40 to-transparent",
    icon: "border-viz-purple/30 bg-viz-purple/10 text-viz-purple",
    glow: "shadow-[0_24px_70px_-40px_rgba(167,139,250,0.45)]",
  },
  magenta: {
    line: "from-viz-magenta/70 via-viz-purple/40 to-transparent",
    icon: "border-viz-magenta/30 bg-viz-magenta/10 text-viz-magenta",
    glow: "shadow-[0_24px_70px_-40px_rgba(255,79,216,0.45)]",
  },
  orange: {
    line: "from-viz-orange/70 via-viz-red/35 to-transparent",
    icon: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
    glow: "shadow-[0_24px_70px_-40px_rgba(255,176,32,0.4)]",
  },
};

export interface DashPanelProps {
  testId: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  source: string;
  updatedAt?: string | null;
  status?: DashStatus;
  statusLabel?: string;
  accent?: keyof typeof ACCENTS;
  allowFullscreen?: boolean;
  onRetry?: () => void;
  actions?: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export function DashPanel({
  testId,
  eyebrow,
  title,
  subtitle,
  icon: Icon,
  source,
  updatedAt,
  status = "live",
  statusLabel,
  accent = "cyan",
  allowFullscreen = true,
  onRetry,
  actions,
  footer,
  className,
  bodyClassName,
  children,
}: DashPanelProps) {
  const frameRef = useRef<HTMLElement | null>(null);
  const { isFullscreen, supported, toggle } = useFullscreen(frameRef);
  const accentStyle = ACCENTS[accent] ?? ACCENTS.cyan;

  return (
    <section
      ref={frameRef}
      data-testid={testId}
      className={cn(
        "dash-panel viz-panel relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-[#070b12]/95",
        accentStyle.glow,
        className
      )}
    >
      <div className={cn("h-px w-full bg-gradient-to-r", accentStyle.line)} />
      <header className="flex flex-col gap-3 border-b border-white/[0.06] px-4 pb-3 pt-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={cn(
              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
              accentStyle.icon
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-text-muted">
              {eyebrow}
            </p>
            <h2 className="mt-0.5 text-base font-semibold tracking-tight text-text-primary sm:text-lg">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-text-secondary">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:max-w-[56%] lg:justify-end">
          <StatusBadge status={status} label={statusLabel} testId={`${testId}-status`} />
          <SourceChip source={source} updatedAt={updatedAt} testId={`${testId}-source`} />
          {updatedAt && (
            <span
              data-testid={`${testId}-updated`}
              title={formatDateTime(updatedAt)}
              className="font-mono text-[10px] text-text-muted"
            >
              upd {relativeTimeFromNow(updatedAt)}
            </span>
          )}
          {actions}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              aria-label={`Refresh ${title}`}
              data-testid={`${testId}-retry`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-text-secondary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          {allowFullscreen && supported && (
            <button
              type="button"
              onClick={toggle}
              aria-label={isFullscreen ? `Exit fullscreen for ${title}` : `View ${title} in fullscreen`}
              aria-pressed={isFullscreen}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-text-secondary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </header>
      <div className={cn("relative flex-1 p-4 sm:p-5", bodyClassName)}>{children}</div>
      {footer && (
        <footer className="border-t border-white/[0.05] bg-black/20 px-4 py-2.5 text-[11px] leading-relaxed text-text-muted sm:px-5">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function DashError({
  message,
  onRetry,
  testId,
}: {
  message: string;
  onRetry?: () => void;
  testId?: string;
}) {
  return (
    <div
      role="alert"
      data-testid={testId}
      className="flex flex-col items-start gap-3 rounded-xl border border-viz-red/30 bg-viz-red/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-viz-red" aria-hidden />
        <div>
          <p className="text-sm font-medium text-text-primary">Data source unreachable</p>
          <p className="mt-0.5 break-words text-xs text-text-secondary">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-viz-red/40 bg-viz-red/10 px-3 py-1.5 text-xs font-medium text-viz-red transition-colors hover:bg-viz-red/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-red/50"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          Retry
        </button>
      )}
    </div>
  );
}

export function DashEmpty({
  icon: Icon,
  title,
  description,
  action,
  testId,
  compact = false,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  testId?: string;
  compact?: boolean;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.09] bg-white/[0.015] text-center",
        compact ? "gap-1.5 px-4 py-5" : "gap-2 px-6 py-9"
      )}
    >
      {Icon && (
        <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-text-muted">
          <Icon className="h-4 w-4" aria-hidden />
        </div>
      )}
      <p className="text-sm font-medium text-text-primary">{title}</p>
      {description && (
        <p className="max-w-md text-xs leading-relaxed text-text-secondary">{description}</p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function LoadingPulse({ label = "Loading real local data…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 px-4 py-10 text-xs text-text-secondary" role="status">
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-viz-cyan/60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-viz-cyan" />
      </span>
      {label}
    </div>
  );
}

export function MetricChip({
  label,
  value,
  sublabel,
  tone = "cyan",
  testId,
}: {
  label: string;
  value: ReactNode;
  sublabel?: string;
  tone?: "cyan" | "green" | "purple" | "magenta" | "orange" | "red" | "slate";
  testId?: string;
}) {
  const tones: Record<string, string> = {
    cyan: "text-viz-cyan",
    green: "text-viz-green",
    purple: "text-viz-purple",
    magenta: "text-viz-magenta",
    orange: "text-viz-orange",
    red: "text-viz-red",
    slate: "text-slate-300",
  };
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5"
    >
      <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
        {label}
      </p>
      <p className={cn("mt-1 font-mono text-lg font-semibold tabular-nums tracking-tight", tones[tone])}>
        {value}
      </p>
      {sublabel && <p className="mt-0.5 truncate text-[11px] text-text-secondary">{sublabel}</p>}
    </div>
  );
}
