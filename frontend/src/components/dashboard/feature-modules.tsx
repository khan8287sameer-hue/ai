"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Shield,
  Zap,
  ShieldCheck,
  Activity,
  Sparkles as SparklesIcon,
  BookOpen,
  FileText,
  Wrench,
  Target,
  Play,
  Shield as ShieldIcon,
  Clock,
  GraduationCap,
  ExternalLink,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/ui/section-card";

interface FeatureModule {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  href: string;
  badge?: string;
  badgeVariant?: "brand" | "success" | "warning" | "destructive" | "secondary";
  comingSoon?: boolean;
}

const FEATURE_MODULES: FeatureModule[] = [
  {
    id: "start-here",
    label: "Start Here Wizard",
    description: "Guided 5-step onboarding: welcome, beginner mode, goals, Telegram, done",
    icon: <Sparkles className="h-5 w-5" aria-hidden />,
    href: "/",
    badge: "New",
    badgeVariant: "brand",
  },
  {
    id: "beginner-mode",
    label: "Beginner Mode",
    description: "Safe tools, guided workflows, plain-language findings, auto safety checks",
    icon: <Shield className="h-5 w-5" aria-hidden />,
    href: "/",
    badge: "On",
    badgeVariant: "success",
  },
  {
    id: "safe-checks",
    label: "One-Click Safe Scans",
    description: "Domain check (DNS, TLS, headers) & Secret scan (keys, tokens, .env) — one click",
    icon: <Zap className="h-5 w-5" aria-hidden />,
    href: "/",
    badge: "Safe",
    badgeVariant: "brand",
  },
  {
    id: "monitoring",
    label: "Continuous Monitoring",
    description: "Watch domains/folders → auto snapshots → change alerts (DNS, cert, files)",
    icon: <Activity className="h-5 w-5" aria-hidden />,
    href: "/monitoring",
    badge: "Live",
    badgeVariant: "success",
  },
  {
    id: "mitre-score",
    label: "MITRE ATT&CK + Risk Score",
    description: "Findings mapped to MITRE tactics, 0-100 security score with fix checklist",
    icon: <Target className="h-5 w-5" aria-hidden />,
    href: "/audit-chain",
    badge: "Score",
    badgeVariant: "warning",
  },
  {
    id: "playbooks",
    label: "Pre-built Security Playbooks",
    description: "Full Website Recon, Repo Security Sweep, New Project Launch Checklist",
    icon: <BookOpen className="h-5 w-5" aria-hidden />,
    href: "/automation",
    badge: "3 Packs",
    badgeVariant: "brand",
  },
  {
    id: "practice-lab",
    label: "Safe Practice Lab",
    description: "Local vulnerable apps + Academy lessons for hands-on learning safely",
    icon: <SparklesIcon className="h-5 w-5" aria-hidden />,
    href: "/academy",
    badge: "Lab",
    badgeVariant: "destructive",
  },
  {
    id: "reports",
    label: "Branded PDF Reports",
    description: "One-click professional PDF (logo, score, findings, fixes) — share ready",
    icon: <FileText className="h-5 w-5" aria-hidden />,
    href: "/reports",
    badge: "PDF",
    badgeVariant: "secondary",
  },
  {
    id: "tool-setup",
    label: "Tool Setup Center",
    description: "Curated install plans (pip/winget/go) → approval queue → one-click install",
    icon: <Wrench className="h-5 w-5" aria-hidden />,
    href: "/tool-setup",
    badge: "Setup",
    badgeVariant: "secondary",
  },
  {
    id: "mission-mode",
    label: "Agent Mission Mode",
    description: "'Check my website' → Case + agent job with safety constraints + approval gates",
    icon: <Target className="h-5 w-5" aria-hidden />,
    href: "/",
    badge: "Mission",
    badgeVariant: "brand",
  },
];

export function FeatureModulesGrid() {
  const router = useRouter();

  const navigate = (href: string, external = false) => {
    if (external) {
      window.open(href, "_blank", "noopener,noreferrer");
    } else {
      router.push(href);
    }
  };

  return (
    <SectionCard
      title="Feature Modules"
      description="10 beginner-friendly security modules — click to explore"
      accent="purple"
      className="mb-6"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {FEATURE_MODULES.map((module: FeatureModule) => (
          <div
            key={module.id}
            className="group relative flex flex-col h-full rounded-xl border border-border bg-black-deep/50 p-5 transition-all hover:border-brand-violet/30 hover:bg-brand-violet/5 hover:shadow-[0_0_20px_-5px_rgba(168,85,247,0.15)]"
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brand-violet/20 bg-brand-violet/10 text-brand-violet">
                {module.icon}
              </div>
              {module.badge && (
                <Badge variant={module.badgeVariant}>{module.badge}</Badge>
              )}
            </div>
            <h3 className="font-semibold text-text-primary mb-1 group-hover:text-brand-violet transition-colors">
              {module.label}
            </h3>
            <p className="text-sm text-text-secondary flex-1 mb-4">{module.description}</p>
            <div className="mt-auto pt-3 border-t border-white/[0.05]">
              <Button
                variant="primary"
                size="sm"
                className="w-full"
                onClick={() => window.open(module.href, "_blank")}
                disabled={false}
              >
                Open Module
                <ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}