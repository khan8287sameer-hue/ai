"use client";

import {
  LayoutDashboard,
  Bot,
  FileText,
  GitBranch,
  Cpu,
  Settings as SettingsIcon,
  Activity,
  BookOpen,
  ShieldAlert,
  PlugZap,
  ChevronLeft,
  ChevronRight,
  LogOut,
  User,
  MessageCircle,
  Terminal,
  BarChart3,
  X,
  MemoryStick,
  Save,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavigationItem } from "@/types";

const NAVIGATION_ITEMS: NavigationItem[] = [
  { id: "dashboard", label: "Dashboard", icon: "LayoutDashboard", href: "/" },
  { id: "chat", label: "AI Workspace", icon: "MessageCircle", href: "/chat" },
  { id: "projects", label: "Projects", icon: "GitBranch", href: "/projects" },
  { id: "memory", label: "Memory", icon: "MemoryStick", href: "/memory" },
  { id: "agents", label: "Agents", icon: "Bot", href: "/agents", comingSoon: true },
  { id: "models", label: "Models", icon: "Cpu", href: "/models" },
  { id: "tools", label: "Tools", icon: "PlugZap", href: "/tools", comingSoon: true },
  { id: "skills", label: "Skills", icon: "BarChart3", href: "/skills", comingSoon: true },
  { id: "knowledge", label: "Knowledge Base", icon: "BookOpen", href: "/knowledge", comingSoon: true },
  { id: "activity", label: "Activity Logs", icon: "Activity", href: "/activity" },
  { id: "settings", label: "Settings", icon: "Settings", href: "/settings" },
];

const ICON_MAP: Record<string, React.ElementType> = {
  LayoutDashboard,
  Bot,
  FileText,
  GitBranch,
  Cpu,
  Settings: SettingsIcon,
  Activity,
  BookOpen,
  ShieldAlert,
  PlugZap,
  ChevronLeft,
  ChevronRight,
  LogOut,
  User,
  MessageCircle,
  Terminal,
  BarChart3,
  MemoryStick,
  Save,
  Search,
};

interface SidebarProps {
  isCollapsed: boolean;
  toggleSidebar: () => void;
  activeSection: string;
  setActiveSection: (id: string) => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
}

export function Sidebar({
  isCollapsed,
  toggleSidebar,
  activeSection,
  setActiveSection,
  isMobileOpen,
  onMobileClose,
}: SidebarProps) {
  return (
    <>
      {/* Mobile backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed left-0 top-0 bottom-0 z-50 flex flex-col border-r border-border transition-all duration-300",
          "md:translate-x-0",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
          isCollapsed ? "md:w-16" : "md:w-64",
          isMobileOpen ? "w-64" : ""
        )}
      >
        <div className="flex flex-col h-full">
          {/* Brand */}
          <div
            className={cn(
              "flex items-center gap-3 h-14 px-4 border-b border-border bg-graphite",
              isCollapsed ? "justify-center px-0" : "justify-start"
            )}
          >
            <div className="relative w-8 h-8">
              <div className="absolute inset-0 bg-neon-green rounded-sm opacity-20 blur"></div>
              <div className="relative flex items-center justify-center w-full h-full border border-neon-green/30 bg-black-deep rounded-sm">
                <span className="text-[10px] font-bold text-neon-green tracking-tighter">eL</span>
              </div>
            </div>
            {!isCollapsed && (
              <span className="font-bold text-lg tracking-tight text-text-primary">
                elevyn<span className="text-neon-green">.log</span>
              </span>
            )}
            {/* Mobile close button */}
            {isMobileOpen && (
              <button
                onClick={onMobileClose}
                className="ml-auto p-2 md:hidden text-text-muted hover:text-text-primary"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto px-2 py-4">
            <div className="mx-2 mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">
              Navigation
            </div>
            {NAVIGATION_ITEMS.map((item) => {
              const Icon = ICON_MAP[item.icon];
              const isActive = activeSection === item.id;
              const isComingSoon = item.comingSoon || (item.phase && item.phase > 1);
              return (
                <div key={item.id} className="mb-1">
                  <button
                    onClick={() => {
                      if (!item.disabled) {
                        setActiveSection(item.id);
                        if (isMobileOpen) onMobileClose();
                      }
                    }}
                    disabled={item.disabled}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                      isActive
                        ? "bg-neon-green/10 text-neon-green border-l-2 border-neon-green"
                        : "text-text-secondary hover:text-text-primary hover:bg-surface-hover",
                      item.disabled && "opacity-50 cursor-not-allowed"
                    )}
                  >
                    <Icon className={cn("w-5 h-5", isActive && "text-neon-green")} />
                    {!isCollapsed && (
                      <span className="flex-1 truncate">{item.label}</span>
                    )}
                    {isComingSoon && !isCollapsed && (
                      <span className="text-[10px] bg-status-warning/10 text-status-warning px-1.5 py-0.5 rounded">
                        Soon
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Conversation History */}
          {!isCollapsed && (
            <div className="border-t border-border pt-4 px-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Conversations
                </h3>
                <button className="text-xs text-text-muted hover:text-text-primary transition-colors">
                  New chat
                </button>
              </div>
              <div className="space-y-1">
                {[1, 2, 3].map((i) => (
                  <button
                    key={i}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span className="truncate">Conversation {i}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* User Profile */}
          <div className="p-4 border-t border-border">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded bg-surface border border-border flex items-center justify-center">
                <User className="w-5 h-5 text-text-secondary" />
              </div>
              {!isCollapsed && (
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">
                    Local User
                  </p>
                  <p className="text-xs text-text-muted truncate">
                    elevyn.log Platform
                  </p>
                </div>
              )}
            </div>
            <div className="mt-3">
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors">
                <SettingsIcon className="w-4 h-4" />
                <span>Settings</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapse toggle (desktop only) */}
        {!isMobileOpen && (
          <button
            onClick={toggleSidebar}
            className={cn(
              "absolute right-0 top-1/2 -right-2 h-8 w-8 rounded-full bg-surface border border-border flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors shadow-lg z-10 md:block hidden",
              isCollapsed ? "-right-2" : "-right-2"
            )}
            aria-label="Toggle sidebar"
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        )}
      </aside>
    </>
  );
}
