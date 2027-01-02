"use client";

import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "elevyn.educational_warning.dismissed";

export function EducationalWarningPopup({
  onDismiss,
}: { onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    const dismissed = localStorage.getItem(STORAGE_KEY);
    if (!dismissed) {
      setTimeout(() => setOpen(true), 1500);
    }
  }, []);

  const handleDismiss = () => {
    // Always dismiss and store preference if checkbox is checked
    if (dontShowAgain) {
      localStorage.setItem(STORAGE_KEY, "true");
    }
    setOpen(false);
    onDismiss?.();
  };

  const handleContinue = () => {
    // "I Understand & Continue" - always dismiss and optionally store preference
    if (dontShowAgain) {
      localStorage.setItem(STORAGE_KEY, "true");
    }
    setOpen(false);
    onDismiss?.();
  };

  const handleCheckboxChange = (checked: boolean) => {
    setDontShowAgain(checked);
  };

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen);
    if (!newOpen) {
      handleDismiss();
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={handleOpenChange}
      title="Educational Purpose Notice"
      description="Please read this important information before using the platform."
      size="md"
    >
      <div className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-brand-violet/30 bg-brand-violet/10 p-4">
          <div className="flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-lg bg-brand-violet/20">
            <AlertCircle className="h-5 w-5 text-brand-violet" aria-hidden />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-brand-violet mb-2">
              For Educational and Authorized Use Only
            </h3>
            <ul className="text-sm text-text-secondary space-y-2">
              <li className="flex gap-2">
                <span className="text-brand-violet">✦</span>
                This platform is designed for <strong>educational purposes</strong> and authorized security testing only.
              </li>
              <li className="flex gap-2">
                <span className="text-brand-violet">✦</span>
                Only scan, test, or assess systems you <strong>own</strong> or have <strong>explicit written permission</strong> to assess.
              </li>
              <li className="flex gap-2">
                <span className="text-brand-violet">✦</span>
                Unauthorized scanning, probing, or exploitation of third-party systems is <strong>illegal</strong> and violates this platform's terms.
              </li>
              <li className="flex gap-2">
                <span className="text-brand-violet">✦</span>
                All findings must be verified and reported responsibly. This platform does not execute exploits or attacks.
              </li>
              <li className="flex gap-2">
                <span className="text-brand-violet">✦</span>
                You are solely responsible for ensuring your use complies with applicable laws and regulations.
              </li>
            </ul>
          </div>
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => handleCheckboxChange(e.target.checked)}
            className="h-4 w-4 rounded border-border bg-black-deep text-brand-violet focus:ring-2 focus:ring-brand-violet/50"
            aria-label="Don't show this again"
          />
          <span className="text-sm text-text-secondary">Don't show this again</span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-9 w-auto items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:border-white/[0.15] hover:bg-white/[0.05]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleContinue}
            className="flex h-9 w-auto items-center justify-center gap-2 rounded-lg bg-brand-violet text-black-deep font-medium px-4 py-2 text-sm transition-colors hover:bg-brand-violet-hover"
          >
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            I Understand & Continue
          </button>
        </div>
      </div>
    </Modal>
  );
}