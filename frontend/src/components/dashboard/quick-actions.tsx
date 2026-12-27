"use client";

import Link from "next/link";
import { MessageCircle, LayoutDashboard, Cpu, Terminal } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface QuickAction {
  label: string;
  description: string;
  icon: React.ElementType;
  href: string;
  disabled?: boolean;
}

const ACTIONS: QuickAction[] = [
  {
    label: "Start New Chat",
    description: "Open the AI workspace",
    icon: MessageCircle,
    href: "/chat",
  },
  {
    label: "View Dashboard",
    description: "System overview and status",
    icon: LayoutDashboard,
    href: "/",
  },
  {
    label: "Manage Models",
    description: "Placeholder - Phase 2",
    icon: Cpu,
    href: "/models",
    disabled: true,
  },
  {
    label: "Terminal Access",
    description: "Placeholder - Phase 3+",
    icon: Terminal,
    href: "/tools",
    disabled: true,
  },
];

export function QuickActions() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick Actions</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ACTIONS.map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className="flex flex-col items-center gap-2 p-3 rounded-lg border border-border bg-graphite/50 hover:bg-surface-hover hover:border-border-hover transition-colors"
            >
              <div className="w-10 h-10 rounded bg-surface flex items-center justify-center">
                <action.icon className="w-5 h-5 text-text-secondary" />
              </div>
              <span className="text-sm font-medium text-text-primary">{action.label}</span>
              <span className="text-xs text-text-muted">{action.description}</span>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
