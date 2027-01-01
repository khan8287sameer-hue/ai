"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Compass,
  GraduationCap,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAcademyState } from "@/hooks/use-academy-state";
import {
  DASHBOARD_TOUR_ID,
  DASHBOARD_TOUR_STEPS,
} from "@/lib/academy/tours";
import { GuidedTour } from "./guided-tour";
import {
  OnboardingPopup,
  type OnboardingDismissReason,
} from "./OnboardingPopup";

function messageOf(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

interface DashboardAcademyHooksProps {
  className?: string;
}

export function DashboardAcademyHooks({ className }: DashboardAcademyHooksProps) {
  const router = useRouter();
  const {
    state,
    loaded,
    error: stateError,
    openOnboarding,
    dismissOnboarding,
    startTour,
    updateTour,
    refresh,
  } = useAcademyState();

  const [manualWelcomeOpen, setManualWelcomeOpen] = useState(false);
  const [autoClosed, setAutoClosed] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [popupError, setPopupError] = useState<string | null>(null);
  const autoPromptedRef = useRef(false);

  const tourState = state.tours[DASHBOARD_TOUR_ID];
  const autoWelcomeOpen =
    loaded && !stateError && !state.onboarding.dismissed && !autoClosed;
  const welcomeOpen = manualWelcomeOpen || autoWelcomeOpen;

  // First launch: record that the welcome was shown when the persisted
  // dismissal flag is false. The popup itself is derived from state.
  useEffect(() => {
    if (autoPromptedRef.current || !loaded || stateError) return;
    autoPromptedRef.current = true;
    if (state.onboarding.dismissed) return;
    void openOnboarding().catch(() => {
      // Persistence errors are surfaced through actionError; keep the popup open.
    });
  }, [loaded, openOnboarding, state.onboarding.dismissed, stateError]);

  const dismiss = useCallback(
    async (reason: OnboardingDismissReason) => {
      setBusy(true);
      setPopupError(null);
      try {
        await dismissOnboarding(reason);
      } catch (err) {
        setPopupError(
          messageOf(err, "Could not record your welcome choice in the backend.")
        );
      } finally {
        setBusy(false);
        setAutoClosed(true);
        setManualWelcomeOpen(false);
      }
    },
    [dismissOnboarding]
  );

  const handleStartTour = useCallback(async () => {
    await dismiss("start_tour");
    setTourActive(true);
  }, [dismiss]);

  const handleExploreAcademy = useCallback(async () => {
    await dismiss("explore_academy");
    router.push("/academy");
  }, [dismiss, router]);

  const handleReopenWelcome = useCallback(async () => {
    setBusy(true);
    setPopupError(null);
    try {
      await openOnboarding();
    } catch {
      // Still show the popup; actionError is visible in the bar if persistence fails.
    } finally {
      setBusy(false);
    }
    setManualWelcomeOpen(true);
  }, [openOnboarding]);

  const handleReopenTour = useCallback(() => {
    setManualWelcomeOpen(false);
    setAutoClosed(true);
    setTourActive(true);
  }, []);

  const handleCloseTour = useCallback(() => {
    setTourActive(false);
    void refresh();
  }, [refresh]);

  let tourStatus: string | null = null;
  if (tourState?.status === "completed") {
    tourStatus = "Tour completed — replay anytime";
  } else if (tourState?.status === "skipped") {
    tourStatus = "Tour skipped — restart anytime";
  } else if (tourState?.status === "in_progress") {
    tourStatus = `Tour in progress · step ${Math.min(
      tourState.total_steps || DASHBOARD_TOUR_STEPS.length,
      tourState.current_step + 1
    )} of ${tourState.total_steps || DASHBOARD_TOUR_STEPS.length}`;
  }

  return (
    <>
      <section
        data-testid="dashboard-tour-hooks"
        aria-label="ELEVYN Academy and guided tour shortcuts"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neon-green/20 bg-gradient-to-r from-neon-green/[0.07] via-graphite to-graphite px-4 py-3",
          className
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-neon-green/25 bg-neon-green/10 text-neon-green">
            <GraduationCap className="h-4 w-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-text-primary">
              <span>New to elevyn.log?</span>
              {tourStatus && (
                <span
                  data-testid="dashboard-tour-status"
                  className="rounded-full border border-neon-green/25 bg-neon-green/5 px-2 py-0.5 text-[10px] font-medium text-neon-green"
                >
                  {tourStatus}
                </span>
              )}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-text-muted">
              Take the Dashboard tour, revisit the welcome, or open ELEVYN
              ACADEMY&apos;s 15 modules and 45 lessons.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={handleReopenTour}
            data-testid="dashboard-tour-button"
          >
            {tourState?.status === "in_progress" ? (
              <>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Resume tour
              </>
            ) : (
              <>
                <Compass className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {tourState?.status === "completed" || tourState?.status === "skipped"
                  ? "Replay tour"
                  : "Take the tour"}
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleReopenWelcome()}
            disabled={busy}
            data-testid="dashboard-welcome-button"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Welcome
          </Button>
          <Link
            href="/academy"
            data-testid="dashboard-open-academy"
            className="inline-flex h-8 items-center justify-center rounded bg-neon-green px-2.5 text-xs font-medium text-black-deep transition-colors hover:bg-neon-green-hover focus:outline-none focus:ring-2 focus:ring-neon-green focus:ring-offset-2 focus:ring-offset-black-deep"
          >
            <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Explore Academy
          </Link>
        </div>
      </section>

      <OnboardingPopup
        open={welcomeOpen}
        busy={busy}
        error={popupError}
        onDismiss={(reason) => {
          if (reason === "start_tour") void handleStartTour();
          else if (reason === "explore_academy") void handleExploreAcademy();
          else if (reason === "maybe_later" || reason === "closed")
            void dismiss(reason);
        }}
        onStartTour={() => void handleStartTour()}
        onExploreAcademy={() => void handleExploreAcademy()}
      />

      <GuidedTour
        active={tourActive}
        tourId={DASHBOARD_TOUR_ID}
        title="Dashboard tour"
        steps={DASHBOARD_TOUR_STEPS}
        onClose={handleCloseTour}
        onStart={startTour}
        onUpdate={updateTour}
      />
    </>
  );
}

export default DashboardAcademyHooks;
