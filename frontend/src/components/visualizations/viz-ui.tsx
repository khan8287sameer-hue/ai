"use client";

import type { ReactNode } from "react";
import {
  AlertTriangle,
  CircleDot,
  LoaderCircle,
  Radio,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { colorWithAlpha } from "@/lib/viz-theme";

export type PillTone =
  | "live"
  | "demo"
  | "neutral"
  | "cyan"
  | "green"
  | "purple"
  | "orange"
  | "red";

const PILL_TONES: Record<PillTone, string> = {
  live: "border-neon-green/35 bg-neon-green/10 text-neon-green",
  demo: "border-viz-orange/40 bg-viz-orange/10 text-viz-orange",
  neutral: "border-white/10 bg-white/[0.04] text-text-secondary",
  cyan: "border-viz-cyan/35 bg-viz-cyan/10 text-viz-cyan",
  green: "border-neon-green/30 bg-neon-green/10 text-neon-green",
  purple: "border-viz-purple/40 bg-viz-purple/10 text-viz-purple",
  orange: "border-viz-orange/35 bg-viz-orange/10 text-viz-orange",
  red: "border-viz-red/40 bg-viz-red/10 text-viz-red",
};

export function VizPill({
  tone = "neutral",
  children,
  className,
  icon,
  title,
  ...rest
}: {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
  title?: string;
} & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.09em]",
        PILL_TONES[tone],
        className
      )}
      {...rest}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function LiveDot({ tone = "live" }: { tone?: "live" | "demo" | "off" }) {
  const color =
    tone === "live" ? "#00ff88" : tone === "demo" ? "#ffb020" : "#64748b";
  return (
    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
      <span
        className="absolute inline-flex h-full w-full rounded-full opacity-50 motion-safe:animate-ping"
        style={{ backgroundColor: color }}
      />
      <span
        className="relative inline-flex h-2 w-2 rounded-full"
        style={{ backgroundColor: color }}
      />
    </span>
  );
}

interface VizPanelProps {
  id: string;
  title: string;
  eyebrow?: string;
  subtitle?: string;
  icon?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  accent?: string;
}

/**
 * Consistent HUD-style panel used for every major visualization.
 * `data-testid` is derived from `id` for browser verification.
 */
export function VizPanel({
  id,
  title,
  eyebrow,
  subtitle,
  icon,
  badges,
  actions,
  children,
  footer,
  className,
  bodyClassName,
  accent = "#22e4ff",
}: VizPanelProps) {
  return (
    <section
      data-testid={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        "viz-panel relative overflow-hidden rounded-xl border border-white/[0.08]",
        className
      )}
      style={{
        background:
          "linear-gradient(180deg, rgba(12,17,24,0.94) 0%, rgba(7,10,15,0.96) 100%)",
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px"
        style={{
          background: `linear-gradient(90deg, transparent, ${colorWithAlpha(
            accent,
            0.55
          )}, transparent)`,
        }}
      />
      <header className="flex flex-col gap-3 border-b border-white/[0.06] px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {icon && (
            <div
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
              style={{
                borderColor: colorWithAlpha(accent, 0.3),
                backgroundColor: colorWithAlpha(accent, 0.08),
                color: accent,
              }}
            >
              {icon}
            </div>
          )}
          <div className="min-w-0">
            {eyebrow && (
              <p
                className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.18em]"
                style={{ color: accent }}
              >
                {eyebrow}
              </p>
            )}
            <h2
              id={`${id}-title`}
              className="text-base font-semibold tracking-tight text-text-primary sm:text-lg"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-text-secondary sm:text-[13px]">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 lg:shrink-0 lg:justify-end">
          {badges}
          {actions}
        </div>
      </header>
      <div className={cn("px-4 py-4 sm:px-5", bodyClassName)}>{children}</div>
      {footer && (
        <footer className="border-t border-white/[0.06] px-4 py-3 text-[11px] leading-relaxed text-text-muted sm:px-5">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function LoadingState({
  label = "Loading live data…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-white/10 bg-white/[0.02] p-6 text-center",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <LoaderCircle className="h-5 w-5 animate-spin text-viz-cyan" aria-hidden="true" />
      <p className="text-xs text-text-secondary">{label}</p>
    </div>
  );
}

export function ErrorState({
  title = "Could not load data",
  message,
  onRetry,
  testId,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      role="alert"
      className="flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-lg border border-viz-red/30 bg-viz-red/[0.06] p-6 text-center"
    >
      <AlertTriangle className="h-5 w-5 text-viz-red" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-text-primary">{title}</p>
        <p className="mt-1 max-w-xl text-xs leading-relaxed text-text-secondary">
          {message}
        </p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-viz-red/40 bg-viz-red/10 px-3 py-1.5 text-xs font-medium text-viz-red transition-colors hover:bg-viz-red/20"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  testId,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center",
        className
      )}
    >
      <div className="text-text-muted">{icon ?? <CircleDot className="h-5 w-5" />}</div>
      <p className="text-sm font-medium text-text-primary">{title}</p>
      {children && (
        <div className="max-w-md text-xs leading-relaxed text-text-secondary">
          {children}
        </div>
      )}
    </div>
  );
}

/** Small local-source watermark drawn over illustrative preview canvases. */
export function DemoWatermark({ text = "ILLUSTRATIVE PREVIEW · SYNTHETIC DATA" }: { text?: string }) {
  return (
    <div
      className="pointer-events-none absolute left-3 top-3 z-10 rounded-md border border-viz-orange/40 bg-black/70 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-viz-orange backdrop-blur-sm"
      data-testid="demo-watermark"
    >
      {text}
    </div>
  );
}

export function LiveWatermark({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded-md border border-neon-green/25 bg-black/65 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-neon-green backdrop-blur-sm">
      <Radio className="h-3 w-3" aria-hidden="true" />
      {children}
    </div>
  );
}

export function IntegrityNote({
  children,
  tone = "neutral",
  testId,
}: {
  children: ReactNode;
  tone?: "neutral" | "warn" | "info";
  testId?: string;
}) {
  const styles =
    tone === "warn"
      ? "border-viz-orange/25 bg-viz-orange/[0.05] text-viz-orange"
      : tone === "info"
        ? "border-viz-cyan/20 bg-viz-cyan/[0.04] text-viz-cyan"
        : "border-white/[0.07] bg-white/[0.02] text-text-secondary";
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[11px] leading-relaxed",
        styles
      )}
    >
      {tone === "warn" ? (
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <CircleDot className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function DetailRow({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.05] py-2 last:border-b-0">
      <dt className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.1em] text-text-muted">
        {label}
      </dt>
      <dd
        className={cn(
          "min-w-0 break-words text-right text-xs text-text-primary",
          mono && "font-mono text-[11px]"
        )}
      >
        {children}
      </dd>
    </div>
  );
}

export function MiniStat({
  label,
  value,
  hint,
  tone = "default",
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "cyan" | "purple" | "orange" | "green";
  testId?: string;
}) {
  const toneColor =
    tone === "cyan"
      ? "text-viz-cyan"
      : tone === "purple"
        ? "text-viz-purple"
        : tone === "orange"
          ? "text-viz-orange"
          : tone === "green"
            ? "text-neon-green"
            : "text-text-primary";
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5"
    >
      <p className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted">
        {label}
      </p>
      <p className={cn("mt-0.5 truncate text-lg font-semibold tabular-nums", toneColor)}>
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[10px] text-text-muted">{hint}</p>}
    </div>
  );
}

export function CanvasZoomControls({
  onZoomIn,
  onZoomOut,
  onReset,
  canReset,
  testIdPrefix,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  canReset?: boolean;
  testIdPrefix: string;
}) {
  const btn =
    "flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-black/60 text-sm font-semibold text-text-secondary backdrop-blur-sm transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan";
  return (
    <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
      <button
        type="button"
        onClick={onZoomIn}
        className={btn}
        aria-label="Zoom in"
        data-testid={`${testIdPrefix}-zoom-in`}
      >
        +
      </button>
      <button
        type="button"
        onClick={onZoomOut}
        className={btn}
        aria-label="Zoom out"
        data-testid={`${testIdPrefix}-zoom-out`}
      >
        −
      </button>
      <button
        type="button"
        onClick={onReset}
        className={cn(btn, "text-xs", canReset && "border-viz-cyan/30 text-viz-cyan")}
        aria-label="Reset view"
        title="Reset view"
        data-testid={`${testIdPrefix}-reset`}
      >
        ⤢
      </button>
    </div>
  );
}
