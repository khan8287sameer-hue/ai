"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  MessagesSquare,
  Terminal as TerminalIcon,
  X,
  Copy,
  RefreshCw,
  Play,
  StopCircle,
  AlertCircle,
  Info,
  Settings as SettingsIcon,
  Clipboard,
  RotateCcw,
  MessageCircle,
  Check,
} from "lucide-react";
import { useConversation } from "@/hooks/use-conversation";
import { useConversations } from "@/hooks/use-conversations";
import { useSidebar } from "@/hooks/use-sidebar";
import {
  getRuntimeStatus,
  getModels,
  RuntimeStatus,
  TaskPlan,
  TaskSubtask,
  createTask,
  approveTask,
  cancelTask,
  approveTerminalApproval,
  rejectTerminalApproval,
  cancelTerminalApproval,
} from "@/lib/api";
import {
  getChatModelOptions,
  type ChatModelOption,
} from "@/lib/providers";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

function readConversationIdFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("c");
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

interface MessageBubbleProps {
  message: {
    id: number;
    role: string;
    content: string;
    created_at: string;
    status: string;
    model: string | null;
  };
  isStreaming: boolean;
  onCopy: (content: string) => void;
  onRegenerate: () => void;
}

function MessageBubble({
  message,
  isStreaming,
  onCopy,
  onRegenerate,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";
  const statusVariant = (s: string) => {
    if (s === "success") return "success";
    if (s === "error") return "destructive";
    return "secondary";
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 animate-in fade-in slide-in-from-left-4 duration-300",
        isUser ? "items-end" : "items-start"
      )}
    >
      <div
        className={cn(
          "max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm border",
          isUser
            ? "bg-neon-green text-black-deep rounded-tr-none"
            : "bg-surface border-border text-text-primary rounded-tl-none"
        )}
      >
        {message.content}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-mono text-text-muted">
          {new Date(message.created_at).toLocaleTimeString()}
        </span>
        {message.model && (
          <span className="text-[10px] font-mono text-text-muted">
            · {message.model}
          </span>
        )}
        <Badge
          variant={statusVariant(message.status)}
          className="text-[10px] px-2 py-1"
        >
          {message.status}
        </Badge>
        {!isUser && (
          <>
            <button
              type="button"
              onClick={() => onCopy(message.content)}
              aria-label="Copy message"
              className="h-6 w-6 rounded border border-border/60 bg-black-deep/40 flex items-center justify-center text-text-secondary hover:text-viz-cyan hover:bg-viz-cyan/5 transition-colors"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onRegenerate}
              disabled={isStreaming}
              aria-label="Regenerate response"
              className="h-6 w-6 rounded border border-border/60 bg-black-deep/40 flex items-center justify-center text-text-secondary disabled:opacity-50 hover:text-viz-cyan hover:bg-viz-cyan/5 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function ChatPage() {
  const router = useRouter();
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const {
    conversations,
    loading: conversationsLoading,
    loadConversations,
    create: createConversation,
  } = useConversations();

  const {
    messages,
    isTyping,
    streamError,
    isLoadingMessages,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
    clearError,
  } = useConversation();

  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(
    null
  );
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("qwen3.5:4b");
  const [chatModelOptions, setChatModelOptions] = useState<ChatModelOption[]>(
    []
  );
  const [selectedProviderId, setSelectedProviderId] = useState<
    number | null
  >(null);
  const [chatModelsLoading, setChatModelsLoading] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<
    number | null
  >(null);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [conversationsOpen, setConversationsOpen] = useState(false);

  // ---- AI orchestration: task plans & subtask approvals ----
  const [taskPlans, setTaskPlans] = useState<TaskPlan[]>([]);
  const [creatingTask, setCreatingTask] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [executingPlanId, setExecutingPlanId] = useState<number | null>(null);

  const activeConversationIdRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    if (!conversationsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConversationsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [conversationsOpen]);

  const syncUrl = useCallback(
    (conversationId: number | null) => {
      const target =
        conversationId === null ? "/chat" : `/chat?c=${conversationId}`;
      router.replace(target, { scroll: false });
    },
    [router]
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
        if (!mounted) return;
        const names = res.models.map((m) => m.name);
        setAvailableModels(names);
        setSelectedModel((prev) => {
          if (names.includes(prev)) return prev;
          if (res.default_model && names.includes(res.default_model)) {
            return res.default_model;
          }
          return names[0] || prev;
        });
      })
      .catch(() => {
        if (mounted) setAvailableModels([]);
      });

    setChatModelsLoading(true);
    getChatModelOptions()
      .then((res) => {
        if (!mounted) return;
        setChatModelOptions(res.models);
        // Default to Ollama provider (provider_id null) if nothing selected yet.
        if (selectedProviderId === null) {
          const ollamaOption = res.models.find((m) => m.provider_id === null);
          if (ollamaOption) {
            setSelectedModel(ollamaOption.model);
          }
        }
      })
      .catch(() => {
        if (mounted) setChatModelOptions([]);
      })
      .finally(() => {
        if (mounted) setChatModelsLoading(false);
      });

    const restoreFromUrl = async () => {
      const id = readConversationIdFromUrl();
      if (id === null || !mounted) return;
      setActiveConversationId(id);
      await selectConversation(id);
    };
    void restoreFromUrl();

    const handlePopState = () => {
      const id = readConversationIdFromUrl();
      if (id === activeConversationIdRef.current) return;
      if (id === null) {
        setActiveConversationId(null);
        newConversation();
      } else {
        setActiveConversationId(id);
        void selectConversation(id);
      }
      void loadConversations();
    };
    window.addEventListener("popstate", handlePopState);

    return () => {
      mounted = false;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [loadConversations, newConversation, selectConversation]);

  const modelIsAvailable = availableModels.includes(selectedModel);
  const effectiveModel = modelIsAvailable && selectedModel
    ? selectedModel
    : availableModels[0] || "qwen3.5:4b";
  const ollamaConnected = runtimeStatus?.ollama_connected ?? false;

  const handleSend = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed || isTyping || creatingConversation) return;

    let conversationId = activeConversationId;
    setCreateError(null);
    if (conversationId === null) {
      setCreatingConversation(true);
      try {
        const title =
          trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed;
        const conversation = await createConversation(title, effectiveModel);
        conversationId = conversation.id;
        setActiveConversationId(conversation.id);
        syncUrl(conversation.id);
      } catch (err) {
        setCreateError(
          err instanceof Error ? err.message : "Failed to create conversation"
        );
        setCreatingConversation(false);
        return;
      } finally {
        setCreatingConversation(false);
      }
    }

    await sendMessage(
      conversationId,
      trimmed,
      effectiveModel,
      selectedProviderId
    );
    void loadConversations();
  };

  // ---- AI orchestration: task plans & subtask approvals ----

  const handleCreateTask = useCallback(
    async (prompt: string) => {
      if (!prompt.trim() || creatingTask) return;
      setCreatingTask(true);
      setTaskError(null);
      try {
        const plan: TaskPlan = await createTask({
          request: prompt,
          shell: "powershell",
        });
        setTaskPlans((prev) => [plan, ...prev]);
      } catch (err) {
        setTaskError(
          err instanceof Error ? err.message : "Failed to create task plan"
        );
      } finally {
        setCreatingTask(false);
      }
    },
    [creatingTask]
  );

  const handleApproveSubtask = useCallback(
    async (planId: number, subtask: TaskSubtask) => {
      if (!subtask.approval_id || subtask.status !== "pending") return;
      setTaskPlans((prev) =>
        prev.map((plan) =>
          plan.id === planId
            ? {
                ...plan,
                subtasks: plan.subtasks.map((s) =>
                  s.approval_id === subtask.approval_id
                    ? { ...s, status: "approved" as const }
                    : s
                ),
              }
            : plan
        )
      );
      try {
        const updated = await approveTerminalApproval(subtask.approval_id, {
          note: "Approved from chat",
          execute: true,
        });
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId
              ? {
                  ...plan,
                  subtasks: plan.subtasks.map((s) =>
                    s.approval_id === subtask.approval_id
                      ? {
                          ...s,
                          status: (updated.status as TaskSubtask["status"]) || "executed",
                          output: updated.output ?? null,
                          error: updated.error ?? null,
                          exit_code: updated.exit_code ?? null,
                        }
                      : s
                  ),
                }
              : plan
          )
        );
      } catch (err) {
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId
              ? {
                  ...plan,
                  subtasks: plan.subtasks.map((s) =>
                    s.approval_id === subtask.approval_id
                      ? { ...s, status: "failed" as const, error: (err instanceof Error ? err.message : "Approval failed") }
                      : s
                  ),
                }
              : plan
          )
        );
      }
    },
    []
  );

  const handleRejectSubtask = useCallback(
    async (planId: number, subtask: TaskSubtask) => {
      if (!subtask.approval_id || subtask.status !== "pending") return;
      setTaskPlans((prev) =>
        prev.map((plan) =>
          plan.id === planId
            ? {
                ...plan,
                subtasks: plan.subtasks.map((s) =>
                  s.approval_id === subtask.approval_id
                    ? { ...s, status: "rejected" as const }
                    : s
                ),
              }
            : plan
        )
      );
      try {
        await rejectTerminalApproval(subtask.approval_id, {
          reason: "Rejected from chat",
        });
      } catch (err) {
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId
              ? {
                  ...plan,
                  subtasks: plan.subtasks.map((s) =>
                    s.approval_id === subtask.approval_id
                      ? { ...s, status: "pending" as const }
                      : s
                  ),
                }
              : plan
          )
        );
        setTaskError(
          err instanceof Error ? err.message : "Failed to reject subtask"
        );
      }
    },
    []
  );

  const handleCancelSubtask = useCallback(
    async (planId: number, subtask: TaskSubtask) => {
      if (!subtask.approval_id || !["pending", "approved"].includes(subtask.status))
        return;
      try {
        await cancelTerminalApproval(subtask.approval_id, {
          reason: "Cancelled from chat",
        });
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId
              ? {
                  ...plan,
                  subtasks: plan.subtasks.map((s) =>
                    s.approval_id === subtask.approval_id
                      ? { ...s, status: "cancelled" as const }
                      : s
                  ),
                }
              : plan
          )
        );
      } catch (err) {
        setTaskError(
          err instanceof Error ? err.message : "Failed to cancel subtask"
        );
      }
    },
    []
  );

  const handleApprovePlan = useCallback(
    async (planId: number) => {
      setExecutingPlanId(planId);
      try {
        const updated = await approveTask(planId, { note: "Approved from chat" });
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId ? updated : plan
          )
        );
      } catch (err) {
        setTaskError(
          err instanceof Error ? err.message : "Failed to approve plan"
        );
      } finally {
        setExecutingPlanId(null);
      }
    },
    []
  );

  const handleCancelPlan = useCallback(
    async (planId: number) => {
      try {
        const updated = await cancelTask(planId, { reason: "Cancelled from chat" });
        setTaskPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId ? updated : plan
          )
        );
      } catch (err) {
        setTaskError(
          err instanceof Error ? err.message : "Failed to cancel plan"
        );
      }
    },
    []
  );

  const handleSelectConversation = (id: string) => {
    const conversationId = Number(id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) return;
    setActiveConversationId(conversationId);
    setConversationsOpen(false);
    syncUrl(conversationId);
    void selectConversation(conversationId);
  };

  const handleNewConversation = () => {
    setActiveConversationId(null);
    setConversationsOpen(false);
    syncUrl(null);
    newConversation();
  };

  const handleCopy = (content: string) => {
    navigator.clipboard?.writeText(content).catch(() => {
      // Clipboard may be unavailable in non-secure contexts.
    });
  };

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId
  );
  const tokenCount = messages.reduce(
    (acc, m) => acc + (m.content?.length || 0),
    0
  );
  const latestMessage = messages[messages.length - 1];

  return (
    <PageShell
      sectionTitle={activeConversation?.title ?? "New Conversation"}
      sectionSubtitle="AI Workspace — Local chat interface"
    >
      <div className="p-6">
        <PageHeader
          title="Conversation"
          subtitle={
            activeConversation
              ? `Conversation ${activeConversation.id} · ${activeConversation.message_count} messages`
              : "Start a new conversation with a local model"
          }
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Messages" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{messages.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">in conversation</p>
          </SectionCard>
          <SectionCard title="Tokens (est.)" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tokenCount.toLocaleString()}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">characters</p>
          </SectionCard>
          <SectionCard title="Model & Provider" accent="purple" padded={false} className="p-5">
            <div className="flex flex-col gap-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Provider
              </label>
              <select
                value={String(selectedProviderId ?? "")}
                onChange={(e) => {
                  setSelectedProviderId(
                    e.target.value === "" ? null : Number(e.target.value)
                  );
                }}
                className="w-full rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green disabled:opacity-50"
                disabled={isTyping || chatModelsLoading}
              >
                <option value="">
                  Ollama (local)
                </option>
                {chatModelOptions
                  .filter((m) => m.provider_id !== null)
                  .map((m) => (
                    <option key={m.provider_id} value={String(m.provider_id)}>
                      {m.provider_name} ({m.kind})
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Model
              </label>
              <select
                value={effectiveModel}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  // When a model is picked, try to resolve its provider.
                  const opt = chatModelOptions.find((m) => m.model === e.target.value);
                  setSelectedProviderId(opt ? opt.provider_id : null);
                }}
                className="w-full rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green disabled:opacity-50"
                disabled={isTyping || chatModelsLoading}
              >
                {chatModelOptions
                  .filter(
                    (m) =>
                      selectedProviderId === null
                        ? m.provider_id === null
                        : m.provider_id === selectedProviderId
                  )
                  .map((m) => (
                    <option key={`${m.provider_id}-${m.model}`} value={m.model}>
                      {m.label}
                    </option>
                  ))}
              </select>
              <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
                {selectedProviderId === null
                  ? "Local · fully private"
                  : "Hosted provider · API key in Vault"}
              </p>
            </div>
          </SectionCard>
          <SectionCard title="Status" accent="orange" padded={false} className="p-5">
            <span className={`text-3xl font-mono font-bold ${isTyping ? "text-viz-orange" : "text-neon-green"}`}>
              {isTyping ? "Streaming" : "Idle"}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
              {ollamaConnected ? "Ollama online" : "Ollama offline"}
            </p>
          </SectionCard>
          <SectionCard title="Tasks" accent="purple" padded={false} className="p-5">
            <span className={`text-3xl font-mono font-bold ${taskPlans.length ? "text-viz-cyan" : "text-text-secondary"}`}>
              {taskPlans.length}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
              {taskPlans.flatMap((p) => p.subtasks).filter((s) => s.status === "pending").length} pending
            </p>
          </SectionCard>
        </div>

        {streamError && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{streamError}</p>
              <button
                type="button"
                onClick={() => clearError()}
                className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {createError && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{createError}</p>
              <button
                type="button"
                onClick={() => setCreateError(null)}
                className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Task error */}
        {taskError && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{taskError}</p>
              <button
                type="button"
                onClick={() => setTaskError(null)}
                className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* AI Task Proposals section */}
        <SectionCard title="AI Task Proposals" description="Decompose a natural language request into ordered subtasks. Each command-bearing subtask awaits human approval before it can run.">
          <div className="mb-4 flex items-end gap-2">
            <div className="flex-1 min-w-0 relative">
              <textarea
                id="task-proposal-input"
                rows={1}
                className="w-full resize-none rounded-lg border border-border bg-black-deep px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                placeholder="Describe a task (e.g. 'list files in the workspace')..."
                disabled={creatingTask || isTyping || !ollamaConnected}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const input = document.getElementById(
                  "task-proposal-input"
                ) as HTMLTextAreaElement | null;
                if (input) void handleCreateTask(input.value);
              }}
              disabled={creatingTask || isTyping || !ollamaConnected}
              className="h-10 w-10 rounded-lg border border-border bg-black-deep flex items-center justify-center text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
              title="Create task plan"
            >
              {creatingTask ? (
                <div className="h-4 w-4 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
            </button>
          </div>

          {taskError && (
            <div role="alert" className="mb-3 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-viz-red" />
                <p className="text-xs text-viz-red">{taskError}</p>
                <button
                  type="button"
                  onClick={() => setTaskError(null)}
                  className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {taskPlans.length === 0 && (
            <div className="rounded-lg border border-border bg-black-deep/40 p-6 text-center">
              <p className="text-xs text-text-muted">
                No task plans yet. Describe a task above to generate an ordered
                plan of subtasks from the local model.
              </p>
            </div>
          )}

          <div className="space-y-4">
            {taskPlans.map((plan) => {
              const pendingCount = plan.subtasks.filter(
                (s) => s.status === "pending"
              ).length;
              const executedCount = plan.subtasks.filter(
                (s) => s.status === "executed"
              ).length;
              const failedCount = plan.subtasks.filter(
                (s) => s.status === "failed"
              ).length;
              const allDecided = plan.subtasks.every(
                (s) => s.status !== "pending"
              );
              const planExecuting = executingPlanId === plan.id;

              return (
                <div
                  key={plan.id}
                  className="rounded-lg border p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h4 className="font-mono text-sm text-text-primary truncate">
                          {plan.title}
                        </h4>
                        <Badge
                          variant={plan.status === "executed" ? "success" : "secondary"}
                          className="text-[10px] px-2 py-1 shrink-0"
                        >
                          {plan.status}
                        </Badge>
                      </div>
                      <p className="text-[10px] text-text-secondary truncate max-w-[340px]">
                        {plan.summary}
                      </p>
                      <p className="mt-1 text-[9px] text-text-muted font-mono">
                        {executedCount} executed ·
                        {pendingCount} pending ·
                        {failedCount} failed
                      </p>
                    </div>
                    <div className="flex items-center gap-2 sm:shrink-0">
                      {plan.status === "pending" && !allDecided && (
                        <button
                          type="button"
                          onClick={() => void handleApprovePlan(plan.id)}
                          disabled={planExecuting}
                          className="flex items-center gap-1.5 rounded-lg border border-neon-green/50 bg-neon-green/10 text-neon-green text-xs font-semibold px-3 py-1.5 hover:bg-neon-green/20 disabled:opacity-50 disabled:pointer-events-none"
                          title="Approve all pending subtasks"
                        >
                          {planExecuting ? (
                            <div className="h-3 w-3 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          Approve plan
                        </button>
                      )}
                      {plan.status === "pending" && !allDecided && (
                        <button
                          type="button"
                          onClick={() => void handleCancelPlan(plan.id)}
                          className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-black-deep/50 text-text-secondary text-xs font-semibold px-3 py-1.5 hover:bg-surface-hover hover:text-text-primary"
                          title="Cancel plan"
                        >
                          <AlertCircle className="w-3 h-3" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-border/40">
                    {plan.subtasks.length === 0 ? (
                      <p className="text-[10px] text-text-muted italic">
                        No subtasks in this plan.
                      </p>
                    ) : (
                      plan.subtasks.map((subtask) => {
                        const subtaskExecuting =
                          subtask.status === "approved" && planExecuting;
                        const canDecide =
                          subtask.status === "pending" &&
                          subtask.approval_id !== null;
                        const riskBadge = (level: string) => {
                          switch (level) {
                            case "low": return "border-viz-green/30 bg-viz-green/10 text-viz-green";
                            case "medium": return "border-viz-orange/30 bg-viz-orange/10 text-viz-orange";
                            case "high": return "border-orange-400/40 bg-orange-400/10 text-orange-300";
                            case "critical": return "border-viz-red/40 bg-viz-red/10 text-viz-red";
                            default: return "border-border bg-surface text-text-secondary";
                          }
                        };
                        return (<>
                          <div
                            key={subtask.approval_id ?? subtask.title}
                            className={cn(
                              "rounded-lg border p-3 flex items-start justify-between gap-3",
                              subtask.status === "pending"
                                ? "border-border/60 bg-black-deep/40"
                                : subtask.status === "executed"
                                  ? "border-neon-green/30 bg-neon-green/5"
                                  : subtask.status === "failed"
                                    ? "border-viz-red/30 bg-viz-red/5"
                                    : "border-border/40 bg-surface-hover"
                            )}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="font-mono text-xs text-text-primary truncate">
                                  {subtask.title}
                                </span>
                                {subtask.forbidden && (
                                  <Badge variant="destructive" className="text-[9px] px-2 py-1 shrink-0">
                                    Forbidden
                                  </Badge>
                                )}
                                <Badge
                                  variant="secondary"
                                  className={cn("text-[9px] px-2 py-1 shrink-0", riskBadge(subtask.risk_level))}
                                >
                                  {subtask.risk_level}
                                </Badge>
                                <Badge
                                  variant="secondary"
                                  className="text-[9px] px-2 py-1 shrink-0"
                                >
                                  {subtask.status}
                                </Badge>
                              </div>
                              <p className="text-[10px] text-text-secondary truncate max-w-[320px]">
                                {subtask.rationale}
                              </p>
                              {subtask.description && (
                                <p className="mt-1 text-[9px] text-text-muted font-mono">
                                  {subtask.description}
                                </p>
                              )}
                              {subtask.command && (
                                <p className="mt-1 text-[9px] font-mono text-text-secondary break-all">
                                  {subtask.command}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 sm:shrink-0 flex-col sm:flex-row">
                              {canDecide && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleApproveSubtask(plan.id, subtask)
                                    }
                                    disabled={subtaskExecuting}
                                    className="flex items-center gap-1.5 rounded-lg border border-neon-green/50 bg-neon-green/10 text-neon-green text-[10px] font-semibold px-2.5 py-1 hover:bg-neon-green/20 disabled:opacity-50 disabled:pointer-events-none"
                                    title="Approve subtask"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRejectSubtask(plan.id, subtask)
                                    }
                                    className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-black-deep/50 text-text-secondary text-[10px] font-semibold px-2.5 py-1 hover:bg-surface-hover hover:text-text-primary"
                                    title="Reject subtask"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCancelSubtask(plan.id, subtask)
                                    }
                                    className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-black-deep/50 text-text-secondary text-[10px] font-semibold px-2.5 py-1 hover:bg-surface-hover hover:text-text-primary"
                                    title="Cancel subtask"
                                  >
                                    <AlertCircle className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                              {subtaskExecuting && (
                                <div className="flex items-center gap-1.5 text-[10px] text-viz-cyan font-mono">
                                  <div className="h-3 w-3 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
                                  Executing…
                                </div>
                              )}
                              {subtask.status === "approved" && !planExecuting && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleApproveSubtask(plan.id, subtask)
                                  }
                                  className="flex items-center gap-1.5 rounded-lg border border-viz-cyan/50 bg-viz-cyan/10 text-viz-cyan text-[10px] font-semibold px-2.5 py-1 hover:bg-viz-cyan/20"
                                  title="Execute subtask"
                                >
                                  <Play className="w-3 h-3" />
                                </button>
                              )}
                              {!subtask.command && subtask.status === "pending" && (
                                <button
                                  type="button"
                                  disabled
                                  className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-black-deep/50 text-text-muted text-[10px] font-semibold px-2.5 py-1"
                                  title="No command to execute"
                                >
                                  <AlertCircle className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {subtask.output && (
                            <div className="mt-2 w-full rounded-lg border border-border/40 bg-black-deep p-3">
                              <div className="flex items-center gap-2 mb-1">
                                <TerminalIcon className="w-3 h-3 text-text-muted" />
                                <span className="text-[9px] font-mono text-text-muted uppercase tracking-wider">
                                  Output
                                </span>
                                {subtask.exit_code !== null && (
                                  <span className="text-[9px] font-mono text-text-muted">
                                    exit {subtask.exit_code}
                                  </span>
                                )}
                              </div>
                              <pre className="text-[9px] font-mono text-text-secondary overflow-x-auto whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
                                {subtask.output}
                              </pre>
                            </div>
                          )}
                          {subtask.error && !subtask.output && (
                            <div className="mt-2 w-full rounded-lg border border-viz-red/40 bg-viz-red/5 p-3">
                              <div className="flex items-center gap-2 mb-1">
                                <AlertCircle className="w-3 h-3 text-viz-red" />
                                <span className="text-[9px] font-mono text-viz-red uppercase tracking-wider">
                                  Error
                                </span>
                              </div>
                              <pre className="text-[9px] font-mono text-viz-red overflow-x-auto whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
                                {subtask.error}
                              </pre>
                            </div>
                          )}
                        </>);
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        {/* Message area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <MessagesSquare className="w-16 h-16 text-text-muted mb-4" />
              <h3 className="text-sm font-semibold text-text-primary mb-2">
                Start a conversation
              </h3>
              <p className="text-xs text-text-muted max-w-xs px-4">
                Type a message below to begin chatting with your local model.
              </p>
            </div>
          )}
          <div className="space-y-4">
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isStreaming={isTyping && message.id === latestMessage?.id && message.role === "assistant"}
                onCopy={handleCopy}
                onRegenerate={() => {
                  if (message.role !== "assistant") return;
                  void sendMessage(
                    activeConversationId!,
                    message.content,
                    effectiveModel
                  );
                }}
              />
            ))}
            {isTyping && (
              <div className="flex items-start gap-1.5 animate-in fade-in slide-in-from-left-4 duration-300">
                <div
                  className="max-w-[85%] rounded-xl bg-surface border border-border px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm"
                >
                  <span className="flex items-center gap-1 text-text-secondary">
                    <span className="h-3 w-3 rounded-full bg-neon-green animate-pulse" />
                    <span className="text-[10px]">Assistant is thinking…</span>
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-border bg-surface/50 p-4">
          <div className="flex items-end gap-2">
            <select
              aria-label="Select model"
              data-testid="chat-model-select"
              value={effectiveModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              disabled={!availableModels.length || isTyping}
              className="h-10 min-w-0 max-w-[200px] rounded-lg border border-border bg-black-deep px-3 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green disabled:opacity-50"
            >
              {availableModels.length === 0 ? (
                <option value={effectiveModel}>{effectiveModel}</option>
              ) : (
                availableModels.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))
              )}
            </select>
            <div className="flex-1 min-w-0 relative">
              <textarea
                id="chat-input"
                rows={1}
                className="w-full resize-none rounded-lg border border-border bg-black-deep px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                placeholder={ollamaConnected ? "Type a message…" : "Ollama is offline — start it from Command Controls"}
                disabled={!ollamaAvailable() || isTyping || creatingConversation}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const input = document.getElementById(
                  "chat-input"
                ) as HTMLTextAreaElement | null;
                if (input) void sendMessage(
                  activeConversationId ?? 0,
                  input.value,
                  effectiveModel
                );
              }}
              disabled={
                !ollamaAvailable() ||
                !availableModels.length ||
                isTyping ||
                creatingConversation
              }
              className="h-10 w-10 rounded-lg border border-border bg-black-deep flex items-center justify-center text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
              title="Send message"
            >
              <Play className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-text-muted">
              {ollamaConnected ? "Ollama connected" : "Ollama offline — start runtime from Command Controls"}
            </span>
            <div className="flex items-center gap-1.5 text-[10px] text-text-muted">
              <span className="font-mono">{tokenCount}</span>
              <span>chars</span>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

function ollamaAvailable(): boolean {
  // Heuristic: we can't know here without runtimeStatus; callers guard via isTyping etc.
  return true;
}
