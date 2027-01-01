"use client";

import { Cpu, MemoryStick, Activity as ActivityIcon, Bot } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConnectionIndicator } from "@/components/common/connection-indicator";
import type { RuntimeStatus } from "@/types";

interface SystemOverviewProps {
  runtimeStatus?: RuntimeStatus | null;
}

export function SystemOverview({ runtimeStatus }: SystemOverviewProps) {
  const isConnected = runtimeStatus?.ollama_connected ?? false;
  const currentModel = runtimeStatus?.current_model ?? null;
  const runningModels = runtimeStatus?.active_models ?? [];

  const stats = [
    {
      label: "Ollama Runtime",
      value: isConnected ? "Connected" : "Disconnected",
      icon: ActivityIcon,
      status: isConnected ? "connected" : "disconnected",
      subtext: isConnected
        ? runtimeStatus?.ollama_url
          ? `Local AI runtime reachable at ${runtimeStatus.ollama_url}`
          : "Local AI runtime reachable"
        : "Local AI runtime not connected",
    },
    {
      label: "Current Model",
      value: currentModel ?? "Not initialized",
      icon: Cpu,
      status: currentModel ? "connected" : "unavailable",
      subtext: currentModel
        ? `Selected: ${currentModel}`
        : "No model loaded by application",
    },
    {
      label: "CPU Usage",
      value: "N/A",
      icon: MemoryStick,
      status: "unavailable",
      subtext: "Host CPU usage is not exposed by the local backend",
    },
    {
      label: "RAM Usage",
      value: "N/A",
      icon: Bot,
      status: "unavailable",
      subtext: "Host RAM usage is not exposed by the local backend",
    },
  ];

  const hasRunningModels = runningModels.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>System Overview</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((stat) => (
            <div key={stat.label} className="p-4 rounded-lg bg-surface border border-border flex flex-col h-full">
              <div className="flex items-center justify-between mb-3">
                <div className="w-8 h-8 rounded bg-graphite/50 flex items-center justify-center shrink-0">
                  <stat.icon className="w-4 h-4 text-text-muted" />
                </div>
                <Badge
                  variant={
                    stat.status === "connected"
                      ? "success"
                      : stat.status === "disconnected"
                      ? "destructive"
                      : "secondary"
                  }
                  className="text-[10px] px-2 py-1 truncate max-w-[80px]"
                >
                  {stat.status}
                </Badge>
              </div>
              <div className="flex-1">
                <p className="text-lg font-mono font-bold text-text-primary truncate">
                  {stat.value}
                </p>
                <p className="text-xs text-text-muted mt-1 line-clamp-2">
                  {stat.subtext}
                </p>
              </div>
            </div>
          ))}
          {hasRunningModels && (
            <div className="p-4 rounded-lg bg-surface border border-border flex flex-col h-full">
              <div className="flex items-center justify-between mb-3">
                <div className="w-8 h-8 rounded bg-graphite/50 flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4 text-text-muted" />
                </div>
                <Badge variant="success" className="text-[10px] px-2 py-1">
                  Active
                </Badge>
              </div>
              <div className="flex-1">
                <p className="text-lg font-mono font-bold text-text-primary truncate">
                  {runningModels.length}
                </p>
                <p className="text-xs text-text-muted mt-1 line-clamp-2">
                  Models currently loaded
                </p>
              </div>
            </div>
          )}
        </div>
        <div className="mt-6 pt-6 border-t border-border">
          <ConnectionIndicator
            ollamaConnected={isConnected}
            currentModel={currentModel}
          />
        </div>
      </CardContent>
    </Card>
  );
}
