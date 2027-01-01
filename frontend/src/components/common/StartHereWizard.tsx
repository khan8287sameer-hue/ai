"use client";

import { useState, useEffect } from "react";
import { ArrowRight, ArrowLeft, Check, Sparkles, Shield, Zap, BookOpen, ExternalLink, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "./Modal";
import { useSettings } from "@/hooks/use-settings";

const STEPS = [
  {
    id: "welcome",
    title: "Welcome to elevyn.log",
    description:
      "A local-first AI + Cybersecurity platform. Everything runs on your machine — no cloud, no tracking.",
    icon: Sparkles,
    action: { label: "Continue", next: "beginner" },
  },
  {
    id: "beginner",
    title: "Beginner Mode",
    description:
      "Turn on Beginner Mode for safe tools, guided workflows, plain-language findings, and automatic safety checks. You can change this anytime in Settings.",
    icon: Shield,
    action: { label: "Enable Beginner Mode", next: "goals", onClick: "enable_beginner" },
  },
  {
    id: "goals",
    title: "What do you want to do first?",
    description:
      "Pick a goal and we'll guide you through the safe, step-by-step workflow.",
    icon: Zap,
    options: [
      { id: "domain_check", label: "Check my website / domain", icon: "🌐", description: "Passive DNS, TLS, headers check (safe & fast)" },
      { id: "secret_scan", label: "Scan my project for secrets", icon: "🔑", description: "Find committed keys, tokens, passwords in your code" },
      { id: "code_audit", label: "Audit my code for vulnerabilities", icon: "🛡️", description: "Run offline SAST scanners on your repository" },
      { id: "osint", label: "OSINT investigation", icon: "🔍", description: "Passive recon on a domain you own" },
      { id: "automation", label: "Schedule recurring scans", icon: "⏰", description: "Set up automatic monitoring & reports" },
    ],
    action: { label: "Continue", next: "telegram" },
  },
  {
    id: "telegram",
    title: "Stay Updated",
    description:
      "Join the elevyn.log Telegram channel for updates, security tips, and community support.",
    icon: "📢",
    action: { label: "Open Telegram", next: "done", onClick: "open_telegram", external: true },
  },
  {
    id: "done",
    title: "You're Ready!",
    description:
      "You're all set. Start with a safe check, run a mission, or explore the Academy.",
    icon: "✅",
    action: { label: "Start Exploring", next: null },
  },
];

const STORAGE_KEY = "elevyn.onboarding.completed";

export function StartHereWizard({
  onComplete,
}: { onComplete?: () => void }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const { settings } = useSettings();

  useEffect(() => {
    const completed = localStorage.getItem("elevyn.onboarding.completed");
    if (!completed && !settings?.beginner_mode) {
      setOpen(true);
    }
  }, []);

  const currentStep = STEPS[stepIndex];

  const handleNext = () => {
    if (currentStep.action.onClick === "enable_beginner") {
      // TODO: call settings API to enable beginner_mode
    } else if (currentStep.action.onClick === "open_telegram") {
      window.open("https://t.me/elevyn_log", "_blank", "noopener,noreferrer");
    }

    if (currentStep.action.next) {
      setStepIndex((prev) => prev + 1);
    } else {
      localStorage.setItem("elevyn.onboarding.completed", "true");
      setOpen(false);
      onComplete?.();
    }
  };

  const handlePrev = () => {
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  if (!open) return null;

  return (
    <Modal
      open={true}
      onOpenChange={(open) => { if (!open) { localStorage.setItem("elevyn.onboarding.completed", "true"); onComplete?.(); } setOpen(open); }}
      title={currentStep.title}
      description={currentStep.description}
      size="lg"
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-violet/20">
              <currentStep.icon className="h-5 w-5 text-brand-violet" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-semibold text-brand-violet">Step {stepIndex + 1} of {STEPS.length}</p>
              <p className="text-xs text-text-muted">{currentStep.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { localStorage.setItem("elevyn.onboarding.completed", "true"); setOpen(false); onComplete?.(); }}
            className="text-text-muted hover:text-text-primary"
            aria-label="Skip wizard"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="prose prose-invert max-w-none text-sm">
          <p className="text-text-secondary">{currentStep.description}</p>
        </div>

        {currentStep.options && (
          <div className="grid gap-3 sm:grid-cols-2">
            {currentStep.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="relative flex flex-col items-start gap-2 rounded-xl border border-border bg-black-deep p-4 hover:border-brand-violet/30 hover:bg-brand-violet/5 transition-colors"
              >
                <span className="text-2xl">{opt.icon}</span>
                <span className="font-medium text-text-primary">{opt.label}</span>
                <p className="text-xs text-text-muted">{opt.description}</p>
              </button>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t border-border">
          {stepIndex > 0 && (
            <button
              type="button"
              onClick={handlePrev}
              className="flex h-9 w-auto items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              Back
            </button>
          )}
          <div className="flex-1" />
          {currentStep.action.next ? (
            <button
              type="button"
              onClick={handleNext}
              className="flex h-9 w-auto items-center justify-center gap-2 rounded-lg bg-brand-violet text-black-deep font-medium px-4 py-2 transition-colors hover:bg-brand-violet-hover"
            >
              {currentStep.action.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNext}
              className="flex h-9 w-auto items-center justify-center gap-2 rounded-lg bg-brand-violet text-black-deep font-medium px-4 py-2 transition-colors hover:bg-brand-violet-hover"
            >
              {currentStep.action.label}
              <Check className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}