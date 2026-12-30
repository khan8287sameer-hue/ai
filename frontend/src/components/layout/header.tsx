"use client";

import { useEffect, useState } from "react";
import { PlugZap, Terminal, Menu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getRuntimeStatus } from "@/lib/api";
import { VpnHeaderButton } from "@/components/vpn/VpnHeaderButton";

interface HeaderProps {
  sectionTitle: string;
  sectionSubtitle?: string;
  showConnection?: boolean;
  onMenuToggle?: () => void;
}

export function Header({
  sectionTitle,
  sectionSubtitle,
  showConnection = true,
  onMenuToggle,
}: HeaderProps) {
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    if (!showConnection) return;
    let mounted = true;

    getRuntimeStatus()
      .then((status) => {
        if (mounted) setConnected(status.ollama_connected);
      })
      .catch(() => {
        if (mounted) setConnected(false);
      });

    return () => {
      mounted = false;
    };
  }, [showConnection]);

  const isConnected = connected === true;

  return (
    <header className="z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-black-deep/95 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {onMenuToggle && (
          <button
            type="button"
            onClick={onMenuToggle}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary md:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate text-sm font-semibold text-text-primary">
            {sectionTitle}
          </h1>
          {sectionSubtitle && (
            <p className="truncate text-xs text-text-muted">
              {sectionSubtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 md:gap-4">
        <VpnHeaderButton />
        {showConnection && (
          <div className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-graphite/50 px-3 py-1.5">
            <PlugZap className="h-3 w-3 text-text-muted" />
            <span className="hidden text-xs text-text-secondary sm:inline">
              Runtime
            </span>
            <Badge
              variant={isConnected ? "success" : "destructive"}
              className="h-6 w-auto px-1.5"
            >
              <span className="flex items-center gap-1 text-[10px]">
                <span
                  className={
                    isConnected
                      ? "h-1.5 w-1.5 rounded-full bg-neon-green"
                      : "h-1.5 w-1.5 rounded-full bg-status-disconnected"
                  }
                ></span>
                {connected === null
                  ? "Checking"
                  : isConnected
                    ? "Connected"
                    : "Disconnected"}
              </span>
            </Badge>
          </div>
        )}

        <div className="hidden items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-graphite/50 px-3 py-1.5 sm:flex">
          <Terminal className="h-3 w-3 text-text-muted" />
          <span className="text-xs text-text-secondary">Local-first</span>
        </div>
      </div>
    </header>
  );
}
