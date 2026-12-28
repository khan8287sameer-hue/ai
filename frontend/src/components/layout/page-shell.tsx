"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";
import { useEffect, useState, type ReactNode } from "react";
import { Terminal } from "lucide-react";

interface PageShellProps {
  sectionTitle: string;
  sectionSubtitle?: string;
  showConnection?: boolean;
  children: ReactNode;
  className?: string;
}

export function PageShell({
  sectionTitle,
  sectionSubtitle,
  showConnection = true,
  children,
  className,
}: PageShellProps) {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden",
          isCollapsed ? "md:ml-16" : "md:ml-64",
          className
        )}
      >
        <Header
          sectionTitle={sectionTitle}
          sectionSubtitle={sectionSubtitle}
          showConnection={showConnection}
          onMenuToggle={openMobileSidebar}
        />
        <main
          className={cn(
            "flex-1 min-w-0 bg-black-deep overflow-y-auto",
            mounted ? "opacity-100 transition-opacity duration-300" : "opacity-0"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
