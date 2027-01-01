"use client";

import { Send } from "lucide-react";
import { cn } from "@/lib/utils";

export function TelegramBanner() {
  return (
    <a
      href="https://t.me/elevyn_log"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-lg border border-brand-violet/30 bg-gradient-to-r from-brand-violet/10 via-brand-violet/5 to-purple-600/10 px-4 py-3 text-sm font-medium transition-all hover:border-brand-violet/50 hover:shadow-[0_0_20px_-5px_rgba(168,85,247,0.4)]"
      )}
      aria-label="Join elevyn.log on Telegram"
    >
      <Send className="h-4 w-4 text-brand-violet shrink-0" aria-hidden />
      <span className="text-brand-violet font-semibold">
        Join the elevyn.log Community on Telegram
      </span>
      <Send className="h-4 w-4 text-brand-violet shrink-0" aria-hidden />
      <span className="absolute right-4 h-5 w-5 rounded-full bg-brand-violet/20 flex items-center justify-center">
        <Send className="h-3 w-3 text-brand-violet" aria-hidden />
      </span>
    </a>
  );
}