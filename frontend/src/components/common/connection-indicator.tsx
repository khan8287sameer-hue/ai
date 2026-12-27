"use client";

import { PlugZap, Database } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface ConnectionIndicatorProps {
  ollamaConnected?: boolean;
  currentModel?: string | null;
}

export function ConnectionIndicator({
  ollamaConnected = false,
  currentModel = null,
}: ConnectionIndicatorProps) {
  return (
    <div className="flex items-center gap-4 text-xs">
      <div className="flex items-center gap-1.5">
        <PlugZap className="w-3 h-3" />
        <span className={cn("font-mono", ollamaConnected ? "text-status-connected" : "text-text-muted")}>
          {ollamaConnected ? "Ollama connected" : "Ollama disconnected"}
        </span>
      </div>
      <Badge
        variant={ollamaConnected ? "success" : "destructive"}
        className={cn("h-6 px-2", ollamaConnected ? "text-status-connected" : "text-status-disconnected")}
      >
        {ollamaConnected ? "Connected" : "Disconnected"}
      </Badge>
      <div className="flex items-center gap-1.5">
        <Database className="w-3 h-3" />
        <span className="font-mono text-text-muted">
          {currentModel ? `Model: ${currentModel}` : "Model: Not initialized"}
        </span>
      </div>
    </div>
  );
}
