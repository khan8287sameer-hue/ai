"use client";

import { PlugZap, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface HeaderProps {
  sectionTitle: string;
  sectionSubtitle?: string;
  showConnection?: boolean;
}

export function Header({
  sectionTitle,
  sectionSubtitle,
  showConnection = true,
}: HeaderProps) {
  return (
    <header className="h-16 border-b border-border bg-black-deep/95 backdrop-blur flex items-center justify-between px-6 z-40">
      <div className="flex items-center gap-4">
        <div className="flex flex-col">
          <h1 className="text-sm font-semibold text-text-primary">{sectionTitle}</h1>
          {sectionSubtitle && (
            <p className="text-xs text-text-muted">{sectionSubtitle}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 md:gap-4">
        {showConnection && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-graphite/50 whitespace-nowrap">
            <PlugZap className="w-3 h-3 text-text-muted" />
            <span className="text-xs text-text-secondary">Runtime</span>
            <Badge variant="destructive" className="h-6 w-auto px-1.5">
              <span className="flex items-center gap-1 text-[10px]">
                <span className="w-1.5 h-1.5 rounded-full bg-status-disconnected"></span>
                Disconnected
              </span>
            </Badge>
          </div>
        )}

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-graphite/50 whitespace-nowrap">
          <Terminal className="w-3 h-3 text-text-muted" />
          <span className="text-xs text-text-secondary">Local-first</span>
        </div>
      </div>
    </header>
  );
}
