"use client";

import { useState, useEffect } from "react";
import { Send, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function TelegramBanner() {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("elevyn.telegram_banner.dismissed");
    if (stored === "true") {
      setDismissed(true);
    }
  }, []);

  if (dismissed) {
    return null;
  }

  const handleDismiss = () => {
    localStorage.setItem("elevyn.telegram_banner.dismissed", "true");
    setDismissed(true);
  };

  return (
    <div
      className={cn(
        "relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-lg border border-brand-violet/30 bg-gradient-to-r from-brand-violet/10 via-brand-violet/5 to-purple-600/10 px-4 py-3 text-sm font-medium transition-all hover:border-brand-violet/50 hover:shadow-[0_0_20px_-5px_rgba(168,85,247,0.4)]"
      )}
      aria-label="Join elevyn.log on Telegram"
    >
      <a
        href="https://t.me/elevyn_log"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-2 flex-1"
        aria-label="Join elevyn.log on Telegram"
      >
        <Send className="h-4 w-4 text-brand-violet shrink-0" aria-hidden />
        <span className="text-brand-violet font-semibold">
          Join the elevyn.log Community on Telegram
        </span>
        <Send className="h-4 w-4 text-brand-violet shrink-0" aria-hidden />
      </a>
      <button
        type="button"
        onClick={() => {
          localStorage.setItem("elevyn.telegram_banner.dismissed", "true");
        }}
        className="absolute right-3 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-text-secondary transition-colors hover:border-brand-violet/40 hover:text-brand-violet hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-violet/50"
        aria-label="Dismiss Telegram banner"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}