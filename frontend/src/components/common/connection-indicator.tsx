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
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
      <div className="flex items-center gap-1.5 w-full sm:w-auto">
        <PlugZap className="w-3 h-3 text-text-muted" />
        <span className={cn("font-mono", ollamaConnected ? "text-status-connected" : "text-text-muted")}>
          {ollamaConnected ? "Ollama connected" : "Ollama disconnected"}
        </span>
      </div>
      <Badge
        variant={ollamaConnected ? "success" : "destructive"}
        className={cn("h-6 w-auto px-2", ollamaConnected ? "text-status-connected" : "text-status-disconnected")}
      >
        {ollamaConnected ? "Connected" : "Disconnected"}
      </Badge>
      <div className="flex items-center gap-1.5 w-full sm:w-auto">
        <Database className="w-3 h-3 text-text-muted" />
        <span className="font-mono text-text-muted truncate">
          {currentModel ? `Model: ${currentModel}` : "Model: Not initialized"}
        </span>
      </div>
    </div>
  );
}
