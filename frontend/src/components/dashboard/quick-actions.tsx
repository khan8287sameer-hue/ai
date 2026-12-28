"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Cpu,
  FolderKanban,
  GitBranch,
  MessageCircle,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface QuickAction {
  label: string;
  description: string;
  icon: React.ElementType;
  href: string;
  accent: string;
}

const ACTIONS: QuickAction[] = [
  {
    label: "New Chat",
    description: "Open the AI Workspace and start a local conversation.",
    icon: MessageCircle,
    href: "/chat",
    accent: "group-hover:border-neon-green/30 group-hover:text-neon-green",
  },
  {
    label: "Projects",
    description: "Organise work, instructions and project files.",
    icon: FolderKanban,
    href: "/projects",
    accent: "group-hover:border-sky-400/30 group-hover:text-sky-300",
  },
  {
    label: "Git",
    description: "Clone GitHub repos, commit, branch and sync safely.",
    icon: GitBranch,
    href: "/git",
    accent: "group-hover:border-amber-400/30 group-hover:text-amber-300",
  },
  {
    label: "Knowledge Base",
    description: "Keep local notes and documents searchable offline.",
    icon: BookOpen,
    href: "/knowledge",
    accent: "group-hover:border-violet-400/30 group-hover:text-violet-300",
  },
  {
    label: "Models",
    description: "Inspect local Ollama models and runtime status.",
    icon: Cpu,
    href: "/models",
    accent: "group-hover:border-neon-green/30 group-hover:text-neon-green",
  },
  {
    label: "Tools",
    description: "Review controlled tool definitions and boundaries.",
    icon: Wrench,
    href: "/tools",
    accent: "group-hover:border-neon-green/30 group-hover:text-neon-green",
  },
];

export function QuickActions() {
  return (
    <Card className="p-5">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle className="text-base">Quick Actions</CardTitle>
          <p className="text-[11px] text-text-muted">
            Jump straight into the tools you use most
          </p>
        </div>
      </CardHeader>
      <CardContent className="pb-0">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.label}
                href={action.href}
                className="group flex h-full min-h-[92px] items-start gap-3 rounded-lg border border-border bg-graphite/50 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-neon-green/40 hover:bg-surface-hover focus-visible:border-neon-green"
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-text-secondary transition-colors ${action.accent}`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="break-words text-sm font-semibold leading-5 text-text-primary">
                      {action.label}
                    </p>
                    <ArrowUpRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-neon-green"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 break-words text-xs leading-relaxed text-text-muted">
                    {action.description}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
