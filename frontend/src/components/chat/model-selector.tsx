"use client";

import React from "react";
import { Cpu, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface ModelSelectorProps {
  onModelChange?: (modelId: string) => void;
}

const MODELS = [
  {
    id: "qwen3.5-4b",
    name: "Qwen 3.5 4B",
    provider: "Ollama (local)",
    status: "installed" as const,
    contextWindow: 32768,
  },
  {
    id: "llama3.1-8b",
    name: "Llama 3.1 8B",
    provider: "Ollama (local)",
    status: "unavailable" as const,
    contextWindow: 131072,
  },
];

export function ModelSelector({ onModelChange }: ModelSelectorProps) {
  const [selectedModel, setSelectedModel] = React.useState(MODELS[0]);
  const [isOpen, setIsOpen] = React.useState(false);

  return (
    <Card className="w-full max-w-md">
      <div className="p-4 border-b border-border">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Model Selection
          </h3>
          <Badge variant="secondary">Local Only</Badge>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-text-secondary" />
            <span className="font-medium text-text-primary">
              {selectedModel.name}
            </span>
          </div>
          <ChevronDown className={cn("w-4 h-4 text-text-muted transition-transform", isOpen && "rotate-180")} />
        </Button>
      </div>

      {isOpen && (
        <div className="p-4 space-y-3">
          {MODELS.map((model) => {
            const isSelected = model.id === selectedModel.id;
            const isInstalled = model.status === "installed";
            return (
              <button
                key={model.id}
                onClick={() => {
                  setSelectedModel(model);
                  setIsOpen(false);
                  if (onModelChange) onModelChange(model.id);
                }}
                className={cn(
                  "flex items-center gap-3 rounded-lg p-3 border transition-colors",
                  isSelected
                    ? "border-neon-green bg-neon-green/10"
                    : "border-transparent hover:border-border/50 hover:bg-surface-hover"
                )}
              >
                <Cpu className={cn("w-4 h-4", isSelected ? "text-neon-green" : "text-text-muted")} />
                <div className="flex-1">
                  <p className="text-sm font-medium text-text-primary">
                    {model.name}
                  </p>
                  <p className="text-xs text-text-muted">
                    {model.provider} • {model.contextWindow?.toLocaleString()} ctx
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={isInstalled ? "success" : "destructive"}
                    className="text-[10px]"
                  >
                    {model.status}
                  </Badge>
                  {isSelected && (
                    <span className="w-4 h-4 text-neon-green">
                      ✓
                    </span>
                  )}
                </div>
              </button>
            );
          })}
          <div className="pt-2 border-t border-border/50">
            <p className="text-[10px] text-text-muted">
              Models are discovered from your local Ollama instance.
              Connection established in Phase 2.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
