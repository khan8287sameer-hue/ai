"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { Bot } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";

export default function AgentsPage() {
  const { isCollapsed, toggleSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="agents"
        setActiveSection={() => {}}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          sectionTitle="Agents"
          sectionSubtitle="Autonomous agent configuration and management"
          showConnection
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Agents"
              description="Configure and manage AI agents. Agents will be able to execute tasks within defined permission boundaries."
              phase={3}
              icon={Bot}
              actionLabel="Coming in Phase 3+"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
