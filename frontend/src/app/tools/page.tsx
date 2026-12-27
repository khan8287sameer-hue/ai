"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { PlugZap } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";

export default function ToolsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="tools"
        setActiveSection={() => {}}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Tools"
          sectionSubtitle="Controlled tool execution and approval"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Tools"
              description="Tool execution engine with explicit permission boundaries. All tool use requires user approval and is logged."
              phase={3}
              icon={PlugZap}
              actionLabel="Coming in Phase 3+"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
