"use client";

import { useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderKanban,
  GitBranch,
  LayoutDashboard,
  MemoryStick,
  MessageCircle,
  PlugZap,
  Radar,
  Settings as SettingsIcon,
  ShieldAlert,
  Terminal as TerminalIcon,
  User,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavigationItem } from "@/types";

/**
 * Sidebar navigation definition. Each item maps 1:1 to an App Router route.
 * Order follows the product navigation spec.
 */
export const NAVIGATION_ITEMS: NavigationItem[] = [
  { id: "dashboard", label: "Dashboard", icon: "LayoutDashboard", href: "/" },
  {
    id: "intelligence",
    label: "Intelligence",
    icon: "Radar",
    href: "/intelligence",
  },
  { id: "chat", label: "AI Workspace", icon: "MessageCircle", href: "/chat" },
  { id: "projects", label: "Projects", icon: "FolderKanban", href: "/projects" },
  { id: "git", label: "Git", icon: "GitBranch", href: "/git" },
  { id: "agents", label: "Agents", icon: "Bot", href: "/agents" },
  { id: "models", label: "Models", icon: "Cpu", href: "/models" },
  { id: "tools", label: "Tools", icon: "PlugZap", href: "/tools" },
  { id: "skills", label: "Skills", icon: "BarChart3", href: "/skills" },
  {
    id: "knowledge",
    label: "Knowledge Base",
    icon: "BookOpen",
    href: "/knowledge",
  },
  { id: "memory", label: "Memory", icon: "MemoryStick", href: "/memory" },
  {
    id: "terminal",
    label: "Terminal",
    icon: "Terminal",
    href: "/terminal",
  },
  {
    id: "cybersecurity",
    label: "Cybersecurity",
    icon: "ShieldAlert",
    href: "/cybersecurity",
  },
  {
    id: "activity",
    label: "Activity Logs",
    icon: "Activity",
    href: "/activity",
  },
  {
    id: "settings",
    label: "Settings",
    icon: "Settings",
    href: "/settings",
  },
];

const ICON_MAP: Record<string, React.ElementType> = {
  LayoutDashboard,
  Radar,
  Bot,
  FolderKanban,
  GitBranch,
  Cpu,
  Settings: SettingsIcon,
  Activity,
  BookOpen,
  PlugZap,
  MessageCircle,
  BarChart3,
  MemoryStick,
  Terminal: TerminalIcon,
  ShieldAlert,
};

/**
 * Resolve the active navigation state from the current URL.
 * "/" only matches exactly; other routes also match nested paths.
 */
export function isNavigationItemActive(
  pathname: string | null,
  href: string
): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface SidebarProps {
  isCollapsed: boolean;
  toggleSidebar: () => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
}

export function Sidebar({
  isCollapsed,
  toggleSidebar,
  isMobileOpen,
  onMobileClose,
}: SidebarProps) {
  const pathname = usePathname();
  // Unique per Sidebar instance: Next.js keeps previously visited route trees
  // mounted (hidden), so a hard-coded id would be duplicated in the DOM.
  const sidebarId = useId();

  const handleNavigate = () => {
    if (isMobileOpen) {
      onMobileClose();
    }
  };

  return (
    <>
      {/* Mobile backdrop — only rendered while the drawer is open */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside
        id={sidebarId}
        aria-label="Primary navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-graphite shadow-xl transition-[transform,width] duration-300 ease-out md:translate-x-0 md:shadow-none",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
          isCollapsed ? "md:w-16" : "md:w-64"
        )}
      >
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center gap-3 border-b border-border bg-graphite px-4",
            isCollapsed && "md:justify-center md:px-2"
          )}
        >
          <div className="relative h-8 w-8 shrink-0">
            <div className="absolute inset-0 rounded-sm bg-neon-green opacity-20 blur"></div>
            <div className="relative flex h-full w-full items-center justify-center rounded-sm border border-neon-green/30 bg-black-deep">
              <span className="text-[10px] font-bold tracking-tighter text-neon-green">
                eL
              </span>
            </div>
          </div>
          <span
            className={cn(
              "truncate text-lg font-bold tracking-tight text-text-primary",
              isCollapsed && "md:hidden"
            )}
          >
            elevyn<span className="text-neon-green">.log</span>
          </span>
          <button
            type="button"
            onClick={onMobileClose}
            className="ml-auto rounded-md p-2 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary md:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation — scrolls independently when the viewport is short */}
        <nav
          aria-label="Main menu"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3"
        >
          <div
            className={cn(
              "mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-text-muted",
              isCollapsed && "md:hidden"
            )}
          >
            Navigation
          </div>
          <ul className="space-y-1">
            {NAVIGATION_ITEMS.map((item) => {
              const Icon = ICON_MAP[item.icon] ?? LayoutDashboard;
              const isActive = isNavigationItemActive(pathname, item.href);
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={handleNavigate}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={item.label}
                    title={isCollapsed ? item.label : undefined}
                    data-nav-id={item.id}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm transition-colors",
                      isActive
                        ? "border-neon-green bg-neon-green/10 font-medium text-neon-green"
                        : "border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary",
                      isCollapsed && "md:justify-center md:px-0"
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        "h-5 w-5 shrink-0",
                        isActive
                          ? "text-neon-green"
                          : "text-text-muted group-hover:text-text-secondary"
                      )}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        isCollapsed && "md:hidden"
                      )}
                    >
                      {item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Footer: local user profile */}
        <div className="shrink-0 border-t border-border p-3">
          <div
            className={cn(
              "flex items-center gap-3 rounded-lg px-2 py-2",
              isCollapsed && "md:justify-center md:px-0"
            )}
            title={
              isCollapsed ? "Local User — elevyn.log Platform" : undefined
            }
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border bg-surface">
              <User className="h-4 w-4 text-text-secondary" />
            </div>
            <div
              className={cn(
                "min-w-0 flex-1",
                isCollapsed && "md:hidden"
              )}
            >
              <p className="truncate text-sm font-medium text-text-primary">
                Local User
              </p>
              <p className="truncate text-xs text-text-muted">
                elevyn.log Platform
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Collapse toggle (desktop only), kept outside the aside so it is
          never clipped or covered by the drawer. */}
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-controls={sidebarId}
        aria-expanded={!isCollapsed}
        data-testid="sidebar-collapse-toggle"
        className={cn(
          "fixed top-1/2 z-[60] hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-text-secondary shadow-lg transition-colors hover:border-neon-green/40 hover:text-text-primary md:flex",
          isCollapsed ? "left-12" : "left-60"
        )}
      >
        {isCollapsed ? (
          <ChevronRight className="h-4 w-4" />
        ) : (
          <ChevronLeft className="h-4 w-4" />
        )}
      </button>
    </>
  );
}
