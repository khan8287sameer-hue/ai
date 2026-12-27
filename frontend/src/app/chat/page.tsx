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
import { getRuntimeStatus, getModels, RuntimeStatus, Message } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const {
    messages,
    isTyping,
    streamError,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
    deleteMessage,
    editAndResend,
    clearError,
  } = useConversation();

  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("qwen3.5:4b");
  const [activeConversationId, setActiveConversationId] = useState<number | null>(
    null
  );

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

  const handleSend = (content: string) => {
    if (activeConversationId !== null) {
      sendMessage(activeConversationId, content, effectiveModel);
    }
  };

  const handleCopy = (content: string) => {
    navigator.clipboard.writeText(content);
  };

  const handleRegenerate = (messageId: number) => {
    const msg = messages.find((m) => m.id === messageId);
    if (!msg || msg.role !== "assistant") return;

    const msgIndex = messages.findIndex((m) => m.id === messageId);
    const userMsg = messages.slice(0, msgIndex).findLast((m) => m.role === "user");
    if (!userMsg) return;

    deleteMessage(messageId);
    sendMessage(activeConversationId!, userMsg.content, effectiveModel);
  };

  const handleEditMessage = (message: Message) => {
    deleteMessage(message.id);
    if (activeConversationId !== null) {
      sendMessage(activeConversationId, message.content, effectiveModel);
    }
  };

  const handleDeleteMessage = (messageId: number) => {
    deleteMessage(messageId);
  };

  const tokenCount = messages.reduce((acc, m) => acc + (m.content?.length || 0), 0);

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
            activeConversationId !== null ? "Conversation" : "New Conversation"
          }
          sectionSubtitle="AI Workspace — Local chat interface"
          showConnection
          onMenuToggle={openMobileSidebar}
        />

        <div className="flex-1 flex min-w-0">
          {/* Conversation sidebar */}
          <div className="hidden lg:flex flex-col border-r border-border bg-graphite/50 w-80">
            <ConversationSidebar
              conversations={[]}
              activeId={
                activeConversationId !== null
                  ? String(activeConversationId)
                  : null
              }
              onSelect={(id: string) => {
                const convId = Number(id);
                setActiveConversationId(convId);
                selectConversation(convId);
              }}
              onNew={() => {
                setActiveConversationId(null);
                newConversation();
              }}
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
                  onCopy={handleCopy}
                  onRegenerate={handleRegenerate}
                  onEdit={handleEditMessage}
                  onDelete={handleDeleteMessage}
                />
                <MessageComposer
                  onSend={handleSend}
                  isDisabled={
                    !modelIsAvailable ||
                    !availableModels.length ||
                    !activeConversationId
                  }
                />
              </div>
            </ContentArea>
          </PageWrapper>

          {/* Model selector panel */}
          <div className="hidden lg:flex flex-col w-72 border-l border-border bg-black-deep">
            <ModelSelector
              availableModels={availableModels}
              selectedModel={selectedModel}
              runtimeConnected={runtimeStatus?.ollama_connected ?? false}
              onModelChange={setSelectedModel}
            />
            <div className="mt-4 p-4 border-t border-border bg-surface">
              <div className="flex items-center justify-between text-xs text-text-muted">
                <span>Context tokens</span>
                <span className="font-mono">{tokenCount}</span>
              </div>
              <div className="w-full bg-surface-hover rounded-full h-1.5 mt-1">
                <div
                  className="bg-neon-green h-1.5 rounded-full"
                  style={{ width: Math.min(tokenCount / 4096, 1) * 100 }}
                ></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
