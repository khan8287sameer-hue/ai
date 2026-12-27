"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import {
  ConversationSidebar,
  MessageArea,
  MessageComposer,
  ModelSelector,
} from "@/components/chat";
import { useConversation } from "@/hooks/use-conversation";
import { useSidebar } from "@/hooks/use-sidebar";
import { useEffect, useState } from "react";
import { getRuntimeStatus, getModels, RuntimeStatus } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const {
    conversations,
    activeConversation,
    activeConversationId,
    messages,
    isTyping,
    streamError,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
  } = useConversation();

  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("qwen3.5:4b");

  useEffect(() => {
    let mounted = true;
    getRuntimeStatus()
      .then((status) => {
        if (mounted) setRuntimeStatus(status);
      })
      .catch(() => {
        if (mounted) setRuntimeStatus(null);
      });

    getModels()
      .then((res) => {
        if (mounted) setAvailableModels(res.models.map((m) => m.name));
      })
      .catch(() => {
        if (mounted) setAvailableModels([]);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const modelIsAvailable = availableModels.includes(selectedModel);
  const effectiveModel = modelIsAvailable && selectedModel
    ? selectedModel
    : availableModels[0] || "qwen3.5:4b";

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="chat"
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
          sectionTitle={
            activeConversation?.title || "New Conversation"
          }
          sectionSubtitle="AI Workspace — Local chat interface"
          showConnection
          onMenuToggle={openMobileSidebar}
        />

        <div className="flex-1 flex min-w-0">
          {/* Conversation sidebar (always visible in chat view) */}
          <div className="hidden lg:flex flex-col border-r border-border bg-graphite/50 w-80">
            <ConversationSidebar
              conversations={conversations}
              activeId={activeConversationId || null}
              onSelect={selectConversation}
              onNew={newConversation}
            />
          </div>

          {/* Main chat area */}
          <PageWrapper className="flex-1 flex flex-col min-w-0">
            <ContentArea className="flex-1 flex flex-col min-w-0">
              <div className="flex-1 overflow-hidden flex flex-col">
                <MessageArea
                  messages={messages}
                  isTyping={isTyping}
                  streamError={streamError}
                  onStop={stop}
                />
                <MessageComposer
                  onSend={(content) => sendMessage(content, effectiveModel)}
                  isDisabled={!modelIsAvailable || !availableModels.length}
                />
              </div>
            </ContentArea>

            {/* Model selector panel (right side, collapsible) */}
            <div className="hidden lg:flex flex-col w-72 border-l border-border bg-black-deep">
              <ModelSelector
                availableModels={availableModels}
                selectedModel={selectedModel}
                runtimeConnected={runtimeStatus?.ollama_connected ?? false}
                onModelChange={setSelectedModel}
              />
            </div>
          </PageWrapper>
        </div>
      </div>
    </div>
  );
}
