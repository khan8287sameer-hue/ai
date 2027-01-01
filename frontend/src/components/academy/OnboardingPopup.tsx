"use client";

import {
  BookOpen,
  Compass,
  GraduationCap,
  Layers,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type OnboardingDismissReason =
  | "maybe_later"
  | "start_tour"
  | "explore_academy"
  | "closed";

interface OnboardingPopupProps {
  open: boolean;
  busy?: boolean;
  error?: string | null;
  onDismiss: (reason: OnboardingDismissReason) => void;
  onStartTour: () => void;
  onExploreAcademy: () => void;
}

const HIGHLIGHTS = [
  {
    icon: BookOpen,
    title: "15 guided modules",
    detail: "From Getting Started to Troubleshooting and Command Reference.",
  },
  {
    icon: Layers,
    title: "45 structured lessons",
    detail: "Explanations, copyable commands, exercises, and knowledge checks.",
  },
  {
    icon: ShieldCheck,
    title: "Evidence-first learning",
    detail: "Live registry panels show real tool, skill, agent, and ARTEX status.",
  },
];

export function OnboardingPopup({
  open,
  busy = false,
  error = null,
  onDismiss,
  onStartTour,
  onExploreAcademy,
}: OnboardingPopupProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss("closed");
      }}
      title="WELCOME TO ELEVYN.LOG"
      description="Your local-first AI command centre includes a full learning centre."
      titleClassName="text-lg font-bold tracking-tight sm:text-xl"
      descriptionClassName="text-xs sm:text-sm"
    >
      <div data-testid="onboarding-popup" className="space-y-5">
        <div className="relative overflow-hidden rounded-xl border border-neon-green/25 bg-gradient-to-br from-neon-green/10 via-graphite to-black-deep p-4">
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(rgba(0,255,136,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,136,0.08) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
            aria-hidden
          />
          <div className="relative flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neon-green/30 bg-neon-green/10 text-neon-green">
              <GraduationCap className="h-6 w-6" aria-hidden />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-neon-green" aria-hidden />
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-neon-green">
                  ELEVYN ACADEMY
                </p>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                ELEVYN ACADEMY is the built-in learning centre for this
                workspace. Learn how the Dashboard, Intelligence Centre, Chat
                and AI workspaces, Projects and Git, tools, skills, agents,
                OSINT, ARTEX, the terminal, security, settings, and
                troubleshooting actually work — with no fabricated statuses and
                no invented features.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-text-muted">
                Take the short guided tour of this Dashboard, explore the
                Academy, or dismiss this welcome. Returning users are not
                interrupted again automatically, and you can reopen this popup
                or replay the tour from the Dashboard or Academy at any time.
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-lg border border-border bg-surface/70 p-3"
              >
                <Icon className="h-4 w-4 text-viz-cyan" aria-hidden />
                <p className="mt-2 text-xs font-semibold text-text-primary">
                  {item.title}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-status-warning/30 bg-status-warning/5 px-3 py-2 text-xs text-status-warning"
          >
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            variant="primary"
            className="w-full sm:w-auto"
            onClick={onStartTour}
            disabled={busy}
            data-testid="onboarding-start-tour"
          >
            <Compass className="mr-1.5 h-4 w-4" aria-hidden />
            Start Guided Tour
          </Button>
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={onExploreAcademy}
            disabled={busy}
            data-testid="onboarding-explore-academy"
          >
            <GraduationCap className="mr-1.5 h-4 w-4" aria-hidden />
            Explore Academy
          </Button>
          <Button
            variant="ghost"
            className={cn("w-full sm:ml-auto sm:w-auto")}
            onClick={() => onDismiss("maybe_later")}
            disabled={busy}
            data-testid="onboarding-maybe-later"
          >
            Maybe Later
          </Button>
        </div>

        <p className="border-t border-border/60 pt-3 text-[11px] leading-relaxed text-text-muted">
          Popup dismissal and tour progress are stored in the local SQLite
          database through /api/academy/onboarding and /api/academy/tours.
        </p>
      </div>
    </Dialog>
  );
}

export default OnboardingPopup;
