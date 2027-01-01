"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  RotateCcw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TourStep } from "@/lib/academy/tours";

interface GuidedTourProps {
  active: boolean;
  tourId: string;
  title: string;
  steps: TourStep[];
  onClose: () => void;
  onStart: (tourId: string, totalSteps: number) => Promise<unknown>;
  onUpdate: (
    tourId: string,
    payload: {
      status: "not_started" | "in_progress" | "completed" | "skipped";
      current_step: number;
      total_steps?: number;
    }
  ) => Promise<unknown>;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function sameRect(a: TargetRect | null, b: TargetRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

export function GuidedTour({
  active,
  tourId,
  title,
  steps,
  onClose,
  onStart,
  onUpdate,
}: GuidedTourProps) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"running" | "completed">("running");
  const [notice, setNotice] = useState<string | null>(null);
  const [targetFound, setTargetFound] = useState(false);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [busy, setBusy] = useState(false);
  const wasActiveRef = useRef(false);
  const lastSavedRef = useRef("");
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index];

  const safeStart = useCallback(async () => {
    try {
      await onStart(tourId, steps.length);
    } catch {
      setNotice("Tour position could not be saved to the backend.");
    }
  }, [onStart, steps.length, tourId]);

  const safeUpdate = useCallback(
    async (payload: {
      status: "not_started" | "in_progress" | "completed" | "skipped";
      current_step: number;
      total_steps?: number;
    }) => {
      try {
        await onUpdate(tourId, payload);
      } catch {
        setNotice("Tour state could not be saved to the backend.");
      }
    },
    [onUpdate, tourId]
  );

  // Begin (or restart) when the tour becomes active.
  useEffect(() => {
    if (active && !wasActiveRef.current) {
      wasActiveRef.current = true;
      lastSavedRef.current = `${tourId}:running:0`;
      setIndex(0);
      setPhase("running");
      setNotice(null);
      setTargetFound(false);
      setRect(null);
      void safeStart();
    }
    if (!active && wasActiveRef.current) {
      wasActiveRef.current = false;
    }
  }, [active, safeStart, tourId]);

  // Persist step changes while running. The start endpoint already stores step 0.
  useEffect(() => {
    if (!active || phase !== "running") return;
    const key = `${tourId}:running:${index}`;
    if (lastSavedRef.current === key) return;
    lastSavedRef.current = key;
    void safeUpdate({
      status: "in_progress",
      current_step: index,
      total_steps: steps.length,
    });
  }, [active, phase, index, safeUpdate, steps.length, tourId]);

  useEffect(() => {
    if (!active) return;
    const el = cardRef.current;
    if (el) el.focus({ preventScroll: true });
  }, [active, index, phase]);

  const measure = useCallback(() => {
    if (!active || phase !== "running") return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    setViewport((prev) =>
      prev.width === width && prev.height === height
        ? prev
        : { width, height }
    );

    const current = steps[index];
    if (!current?.target) {
      setTargetFound(false);
      setRect(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(current.target);
    if (!el) {
      setTargetFound(false);
      setRect(null);
      return;
    }
    const style = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const visible =
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity) !== 0 &&
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.top < height &&
      r.left < width;
    if (!visible) {
      setTargetFound(false);
      setRect(null);
      return;
    }
    const next: TargetRect = {
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    };
    setTargetFound(true);
    setRect((prev) => (sameRect(prev, next) ? prev : next));
  }, [active, index, phase, steps]);

  // Locate and scroll to the current target, then keep its rect in sync.
  useEffect(() => {
    if (!active || phase !== "running") return;
    const current = steps[index];

    if (current?.target) {
      const el = document.querySelector<HTMLElement>(current.target);
      if (el) {
        try {
          el.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
        } catch {
          el.scrollIntoView();
        }
      }
    }

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      measure();
      raf2 = window.requestAnimationFrame(measure);
    });
    const timer = window.setTimeout(measure, 280);
    const interval = window.setInterval(measure, 400);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => measure());
      observer.observe(document.documentElement);
      const target = current?.target
        ? document.querySelector<HTMLElement>(current.target)
        : null;
      if (target) observer.observe(target);
    }

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      observer?.disconnect();
    };
  }, [active, index, measure, phase, steps]);

  const handleNext = useCallback(() => {
    if (busy) return;
    if (index >= steps.length - 1) {
      setPhase("completed");
      setNotice(null);
      void safeUpdate({
        status: "completed",
        current_step: index,
        total_steps: steps.length,
      });
      return;
    }
    setNotice(null);
    setIndex((prev) => Math.min(steps.length - 1, prev + 1));
  }, [busy, index, safeUpdate, steps.length]);

  const handlePrev = useCallback(() => {
    if (busy) return;
    setNotice(null);
    setIndex((prev) => Math.max(0, prev - 1));
  }, [busy]);

  const handleRestart = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    lastSavedRef.current = `${tourId}:running:0`;
    setIndex(0);
    setPhase("running");
    setNotice(null);
    await safeStart();
    setBusy(false);
  }, [busy, safeStart, tourId]);

  const handleSkip = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    if (phase === "running") {
      await safeUpdate({
        status: "skipped",
        current_step: index,
        total_steps: steps.length,
      });
    }
    setBusy(false);
    onClose();
  }, [busy, index, onClose, phase, safeUpdate, steps.length]);

  const handleCloseCompleted = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (phase === "completed") handleCloseCompleted();
        else void handleSkip();
      } else if (event.key === "ArrowRight" && phase === "running") {
        event.preventDefault();
        handleNext();
      } else if (event.key === "ArrowLeft" && phase === "running") {
        event.preventDefault();
        handlePrev();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, handleCloseCompleted, handleNext, handlePrev, handleSkip, phase]);

  if (!active) return null;

  const cardWidth = Math.min(380, Math.max(260, viewport.width - 32));
  const pad = 8;
  const spot = rect
    ? {
        left: Math.max(4, rect.left - pad),
        top: Math.max(4, rect.top - pad),
        width: Math.min(
          viewport.width - Math.max(4, rect.left - pad) - 4,
          rect.width + pad * 2
        ),
        height: Math.min(
          viewport.height - Math.max(4, rect.top - pad) - 4,
          rect.height + pad * 2
        ),
      }
    : null;

  let cardLeft = Math.max(16, (viewport.width - cardWidth) / 2);
  let cardTop = Math.max(16, (viewport.height - 250) / 2);
  if (phase === "running" && targetFound && rect) {
    cardLeft = Math.max(
      16,
      Math.min(rect.left + rect.width / 2 - cardWidth / 2, viewport.width - cardWidth - 16)
    );
    const spaceBelow = viewport.height - (rect.top + rect.height);
    if (spaceBelow >= 280) {
      cardTop = rect.top + rect.height + 16;
    } else if (rect.top >= 270) {
      cardTop = Math.max(16, rect.top - 16 - 250);
    } else {
      cardTop = Math.max(16, viewport.height - 250 - 16);
    }
  }

  const isLast = index >= steps.length - 1;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[100]"
      data-testid="guided-tour"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} guided tour`}
    >
      {spot ? (
        <div
          data-testid="tour-highlight"
          aria-hidden
          className="pointer-events-none fixed z-[100] rounded-lg border-2 border-neon-green transition-[left,top,width,height] duration-150 ease-out"
          style={{
            left: spot.left,
            top: spot.top,
            width: spot.width,
            height: spot.height,
            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.74)",
          }}
        />
      ) : (
        <div
          className="pointer-events-none fixed inset-0 z-[100] bg-black/75"
          data-testid="tour-backdrop"
          aria-hidden
        />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        data-testid="tour-card"
        className="pointer-events-auto fixed z-[101] overflow-y-auto rounded-xl border border-neon-green/30 bg-graphite p-4 shadow-2xl shadow-black/70 outline-none"
        style={{
          left: cardLeft,
          top: cardTop,
          width: cardWidth,
          maxHeight: "min(70vh, 460px)",
        }}
      >
        {phase === "completed" ? (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neon-green">
                  Guided tour complete
                </p>
                <h3
                  className="mt-1 text-base font-semibold text-text-primary"
                  data-testid="tour-title"
                >
                  {title}
                </h3>
              </div>
              <CheckCircle2 className="h-5 w-5 shrink-0 text-neon-green" aria-hidden />
            </div>
            <p
              className="mt-2 text-xs leading-relaxed text-text-secondary"
              data-testid="tour-description"
            >
              You reviewed all {steps.length} steps. Completion is saved to the
              backend so the tour can resume or restart later.
            </p>
            {notice && (
              <p className="mt-2 rounded border border-status-warning/30 bg-status-warning/5 px-2 py-1.5 text-[11px] text-status-warning">
                {notice}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleRestart()}
                data-testid="tour-restart"
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Restart tour
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={handleCloseCompleted}
                data-testid="tour-close"
              >
                Close
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <Compass className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" aria-hidden />
                <div className="min-w-0">
                  <p
                    className="text-[10px] font-semibold uppercase tracking-[0.18em] text-neon-green"
                    data-testid="tour-step-counter"
                  >
                    Step {index + 1} of {steps.length}
                  </p>
                  <h3
                    className="mt-1 text-sm font-semibold text-text-primary"
                    data-testid="tour-title"
                  >
                    {step?.title ?? title}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSkip()}
                aria-label="Skip guided tour"
                className="rounded p-1 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <p
              className="mt-2 text-xs leading-relaxed text-text-secondary"
              data-testid="tour-description"
            >
              {step?.description}
            </p>

            {step?.target && !targetFound && (
              <p
                data-testid="tour-missing-target"
                className="mt-2 flex items-start gap-1.5 rounded border border-status-warning/30 bg-status-warning/5 px-2 py-1.5 text-[11px] leading-relaxed text-status-warning"
              >
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                This element is not visible in the current layout. No highlight is
                shown; continue to the next step or skip the tour.
              </p>
            )}

            {notice && (
              <p className="mt-2 rounded border border-status-warning/30 bg-status-warning/5 px-2 py-1.5 text-[11px] text-status-warning">
                {notice}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handlePrev}
                  disabled={index === 0 || busy}
                  data-testid="tour-prev"
                >
                  <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleNext}
                  disabled={busy}
                  data-testid="tour-next"
                >
                  {isLast ? "Finish" : "Next"}
                  {!isLast && (
                    <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden />
                  )}
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleRestart()}
                  disabled={busy}
                  data-testid="tour-restart"
                  title="Restart tour"
                >
                  <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Restart
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleSkip()}
                  disabled={busy}
                  data-testid="tour-skip"
                  className={cn("text-text-muted hover:text-text-primary")}
                >
                  Skip
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
