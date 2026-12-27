"use client";

import { Cpu, MemoryStick, Activity as ActivityIcon, Bot } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConnectionIndicator } from "@/components/common/connection-indicator";

export function SystemOverview() {
  const stats = [
    {
      label: "Ollama Runtime",
      value: "Disconnected",
      icon: ActivityIcon,
      status: "disconnected",
      subtext: "Local AI runtime not connected",
    },
    {
      label: "Current Model",
      value: "Not initialized",
      icon: Cpu,
      status: "unavailable",
      subtext: "No model loaded by application",
    },
    {
      label: "CPU Usage",
      value: "N/A",
      icon: MemoryStick,
      status: "unavailable",
      subtext: "System metrics not yet available",
    },
    {
      label: "RAM Usage",
      value: "N/A",
      icon: Bot,
      status: "unavailable",
      subtext: "Memory tracking pending",
    },
  ];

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
                  variant={stat.status === "disconnected" ? "destructive" : "secondary"}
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
        </div>
        <div className="mt-6 pt-6 border-t border-border">
          <ConnectionIndicator />
        </div>
      </CardContent>
    </Card>
  );
}
