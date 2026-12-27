"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { Settings as SettingsIcon } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";

export default function SettingsPage() {
  const { isCollapsed, toggleSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="settings"
        setActiveSection={() => {}}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          sectionTitle="Settings"
          sectionSubtitle="Application configuration and preferences"
          showConnection
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Settings"
              description="Configure application preferences, runtime connection, and security settings."
              phase={1}
              icon={SettingsIcon}
              actionLabel="Configure"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
