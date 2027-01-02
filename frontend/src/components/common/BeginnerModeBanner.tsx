"use client";

import { useState } from "react";
import { Shield, Zap, HelpCircle, X, Settings, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettings } from "@/hooks/use-settings";

export function BeginnerModeBanner({ onHelp }: { onHelp: () => void }) {
  const { settings, loading: settingsLoading, update } = useSettings();
  const beginnerMode = settings?.beginner_mode === "true";
  const [toggling, setToggling] = useState(false);

  if (settingsLoading) return null;

  const handleToggle = async () => {
    setToggling(true);
    try {
      await update({ beginner_mode: beginnerMode ? "false" : "true" });
    } catch (err) {
      console.error("Failed to toggle beginner mode:", err);
    } finally {
      setToggling(false);
    }
  };

  if (settingsLoading) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-40 animate-dash-fade-in"
      role="status"
      aria-live="polite"
    >
      <div
        className="flex max-w-xs items-center gap-3 rounded-xl border border-brand-violet/30 bg-gradient-to-r from-brand-violet/10 via-brand-violet/5 to-purple-600/10 px-4 py-3 shadow-[0_10px_40px_-15px_rgba(168,85,247,0.3)] animate-dash-rise"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-violet/20">
            <Sparkles className="h-4 w-4 text-brand-violet" aria-hidden />
          </div>
          <div>
            <p className="text-xs font-semibold text-brand-violet">Beginner Mode</p>
            <p className="text-[11px] text-text-secondary">
              {beginnerMode
                ? "Safe tools & guided workflows active"
                : "Advanced mode — all tools visible"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={onHelp}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-text-secondary transition-colors hover:border-brand-violet/40 hover:text-brand-violet hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-violet/50"
            aria-label="Beginner guide"
            title="What is Beginner Mode?"
          >
            <HelpCircle className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={handleToggle}
            disabled={toggling}
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-violet/50",
              beginnerMode
                ? "border-brand-violet/30 bg-brand-violet/10 text-brand-violet hover:bg-brand-violet/20"
                : "border-white/[0.08] bg-white/[0.03] text-text-secondary hover:border-brand-violet/40 hover:text-brand-violet hover:bg-white/[0.05]"
            )}
            aria-label={beginnerMode ? "Disable Beginner Mode" : "Enable Beginner Mode"}
            title={beginnerMode ? "Disable Beginner Mode" : "Enable Beginner Mode"}
          >
            <Shield className={cn("h-4 w-4", beginnerMode ? "text-brand-violet" : "")} aria-hidden />
            <Zap className={cn("h-4 w-4", !beginnerMode ? "text-viz-orange" : "")} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}