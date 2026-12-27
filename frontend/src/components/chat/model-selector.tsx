"use client";

import React from "react";
import { Cpu, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface ModelSelectorProps {
  availableModels: string[];
  selectedModel: string;
  runtimeConnected: boolean;
  onModelChange: (modelId: string) => void;
}

export function ModelSelector({
  availableModels,
  selectedModel,
  runtimeConnected,
  onModelChange,
}: ModelSelectorProps) {
  const [isOpen, setIsOpen] = React.useState(false);

  const handleModelChange = (modelId: string) => {
    setIsOpen(false);
    onModelChange(modelId);
  };

  return (
    <Card className="w-full max-w-md">
      <div className="p-4 border-b border-border">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Model Selection
          </h3>
          <Badge
            variant={runtimeConnected ? "success" : "destructive"}
            className="text-[10px]"
          >
            {runtimeConnected ? "Ollama Connected" : "Ollama Disconnected"}
          </Badge>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full justify-between text-left"
          disabled={!runtimeConnected}
        >
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-text-secondary" />
            <span className="font-medium text-text-primary truncate">
              {selectedModel}
            </span>
          </div>
          <ChevronDown
            className={cn(
              "w-4 h-4 text-text-muted transition-transform",
              isOpen && "rotate-180"
            )}
          />
        </Button>
      </div>

      {isOpen && runtimeConnected && (
        <div className="p-4 space-y-3">
          {availableModels.length === 0 ? (
            <div className="p-3 rounded-lg border border-border/50 bg-surface/50">
              <p className="text-xs text-text-muted">
                No models installed. Pull a model via Ollama CLI:
              </p>
              <p className="text-xs font-mono text-text-primary mt-1">
                ollama pull qwen3.5:4b
              </p>
            </div>
          ) : (
            <>
              {availableModels.map((model) => {
                const isSelected = model === selectedModel;
                return (
                  <button
                    key={model}
                    onClick={() => handleModelChange(model)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg p-3 border transition-colors",
                      isSelected
                        ? "border-neon-green bg-neon-green/10"
                        : "border-transparent hover:border-border/50 hover:bg-surface-hover"
                    )}
                  >
                    <Cpu
                      className={cn(
                        "w-4 h-4",
                        isSelected ? "text-neon-green" : "text-text-muted"
                      )}
                    />
                    <div className="flex-1">
                      <p className="text-sm font-medium text-text-primary truncate">
                        {model}
                      </p>
                      <p className="text-xs text-text-muted">
                        Installed in Ollama
                      </p>
                    </div>
                    {isSelected && (
                      <span className="w-4 h-4 text-neon-green">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
              <div className="pt-2 border-t border-border/50">
                <p className="text-[10px] text-text-muted">
                  Models are discovered from your local Ollama instance.
                  Connection established via Phase 2 integration.
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {!runtimeConnected && (
        <div className="p-4 text-center">
          <p className="text-xs text-text-muted">
            Ollama runtime not connected. Start Ollama and refresh to see
            available models.
          </p>
        </div>
      )}
    </Card>
  );
}
