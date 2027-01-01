"use client";

import {
  Bot,
  BookOpen,
  Brain,
  Code2,
  Compass,
  FolderGit2,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Layers,
  MessageCircle,
  Radar,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Target,
  Terminal,
  Workflow,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  Bot,
  BookOpen,
  Brain,
  Code2,
  Compass,
  FolderGit2,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Layers,
  MessageCircle,
  Radar,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Target,
  Terminal,
  Workflow,
  Wrench,
  Zap,
};

export function getAcademyIcon(name: string): LucideIcon {
  return ICONS[name] ?? BookOpen;
}

export function AcademyIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const Icon = ICONS[name] ?? BookOpen;
  return <Icon className={className} aria-hidden />;
}

export type AcademyAccent =
  | "green"
  | "cyan"
  | "purple"
  | "amber"
  | "red"
  | "orange";

export const ACCENT_STYLES: Record<
  AcademyAccent,
  {
    text: string;
    border: string;
    bg: string;
    chip: string;
    glow: string;
    bar: string;
  }
> = {
  green: {
    text: "text-neon-green",
    border: "border-neon-green/30",
    bg: "bg-neon-green/10",
    chip: "bg-neon-green/10 text-neon-green border-neon-green/25",
    glow: "shadow-[0_0_32px_-16px_rgba(0,255,136,0.55)]",
    bar: "bg-neon-green",
  },
  cyan: {
    text: "text-viz-cyan",
    border: "border-viz-cyan/30",
    bg: "bg-viz-cyan/10",
    chip: "bg-viz-cyan/10 text-viz-cyan border-viz-cyan/25",
    glow: "shadow-[0_0_32px_-16px_rgba(34,228,255,0.55)]",
    bar: "bg-viz-cyan",
  },
  purple: {
    text: "text-viz-purple",
    border: "border-viz-purple/30",
    bg: "bg-viz-purple/10",
    chip: "bg-viz-purple/10 text-viz-purple border-viz-purple/25",
    glow: "shadow-[0_0_32px_-16px_rgba(167,139,250,0.55)]",
    bar: "bg-viz-purple",
  },
  amber: {
    text: "text-viz-orange",
    border: "border-viz-orange/30",
    bg: "bg-viz-orange/10",
    chip: "bg-viz-orange/10 text-viz-orange border-viz-orange/25",
    glow: "shadow-[0_0_32px_-16px_rgba(255,176,32,0.55)]",
    bar: "bg-viz-orange",
  },
  red: {
    text: "text-viz-red",
    border: "border-viz-red/30",
    bg: "bg-viz-red/10",
    chip: "bg-viz-red/10 text-viz-red border-viz-red/25",
    glow: "shadow-[0_0_32px_-16px_rgba(255,92,108,0.55)]",
    bar: "bg-viz-red",
  },
  orange: {
    text: "text-viz-orange",
    border: "border-viz-orange/30",
    bg: "bg-viz-orange/10",
    chip: "bg-viz-orange/10 text-viz-orange border-viz-orange/25",
    glow: "shadow-[0_0_32px_-16px_rgba(255,176,32,0.55)]",
    bar: "bg-viz-orange",
  },
};

export function accentStyle(accent: string) {
  return ACCENT_STYLES[(accent as AcademyAccent) in ACCENT_STYLES ? (accent as AcademyAccent) : "green"];
}
