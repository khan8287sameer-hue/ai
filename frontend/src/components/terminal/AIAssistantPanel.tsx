"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  TerminalAssistRequest,
  TerminalDiagnoseResponse,
  TerminalProposal,
  TerminalShell,
  cancelTerminalApproval,
  createTerminalApproval,
  decideTerminalApproval,
  diagnoseTerminalApproval,
  getTerminalApprovals,
  type TerminalApproval,
  terminalAssist,
} from "@/lib/terminal";
import { formatDateTime } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";

const RISK_STYLES: Record<string, string> = {
  low: "border-viz-cyan/35 bg-viz-cyan/10 text-viz-cyan",
  medium: "border-viz-orange/35 bg-viz-orange/10 text-viz-orange",
  high: "border-orange-400/40 bg-orange-400/10 text-orange-300",
  critical: "border-viz-red/40 bg-viz-red/10 text-viz-red",
};

interface AIAssistantPanelProps {
  open: boolean;
  onClose: () => void;
  /** Optional session to bind proposals to. */
  sessionId?: string | null;
  /** Preferred shell for proposals. */
  shell?: TerminalShell | null;
  /** Current working directory context. */
  cwd?: string | null;
}

export function AIAssistantPanel({
  open,
  onClose,
  sessionId,
  shell,
  cwd,
}: AIAssistantPanelProps) {
  const [proposals, setProposals] = useState<TerminalProposal[]>([]);
  const [explanation, setExplanation] = useState("");
  const [model, setModel] = useState("");
  const [assistBusy, setAssistBusy] = useState(false);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [approvals, setApprovals] = useState<TerminalApproval[]>([]);
  const [approvalsBusy, setApprovalsBusy] = useState(false);
  const [diagnosing, setDiagnosing] = useState<number | null>(null);
  const [diagnosis, setDiagnosis] = useState<TerminalDiagnoseResponse | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const fetchApprovals = useCallback(async () => {
    setApprovalsBusy(true);
    try {
      const data = await getTerminalApprovals("pending", 50);
      setApprovals(data.approvals);
    } catch (err) {
      // Non-fatal: the queue may be empty/unavailable.
      setApprovals([]);
    } finally {
      setApprovalsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      await fetchApprovals();
    })();
  }, [open, fetchApprovals]);

  const handleAssist = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const text = (prompt || "").trim();
    if (!text) return;
    setAssistBusy(true);
    setAssistError(null);
    setProposals([]);
    setExplanation("");
    setDiagnosis(null);
    try {
      const res = await terminalAssist({
        prompt: text,
        shell: shell ?? "powershell",
        cwd: cwd ?? null,
        session_id: sessionId ?? null,
      });
      setModel(res.model);
      setExplanation(res.explanation);
      setProposals(res.proposals);
    } catch (err) {
      setAssistError(
        err instanceof Error ? err.message : "AI assistance request failed."
      );
    } finally {
      setAssistBusy(false);
    }
  }, [prompt, shell, cwd, sessionId]);

  const handleSubmitProposal = useCallback(
    async (proposal: TerminalProposal) => {
      setAssistBusy(true);
      try {
        const created = await createTerminalApproval({
          command: proposal.command,
          rationale: `AI-proposed: ${proposal.rationale || "No rationale provided."}`,
          shell: shell ?? "powershell",
          session_id: sessionId ?? null,
          workspace_root: cwd ?? null,
          source: "ai",
        });
        setApprovals((prev) => [created, ...prev]);
      } finally {
        setAssistBusy(false);
      }
    },
    [shell, sessionId, cwd]
  );

  const handleDecide = useCallback(
    async (id: number, action: "approve" | "reject") => {
      setApprovalsBusy(true);
      try {
        const updated = await decideTerminalApproval(id, action);
        setApprovals((prev) =>
          prev.map((a) => (a.id === id ? updated : a))
        );
      } finally {
        setApprovalsBusy(false);
        void fetchApprovals();
      }
    },
    []
  );

  const handleExecute = useCallback(async (id: number) => {
    setApprovalsBusy(true);
    try {
      const updated = await decideTerminalApproval(id, "approve", { execute: true });
      setApprovals((prev) =>
        prev.map((a) => (a.id === id ? updated : a))
      );
    } finally {
      setApprovalsBusy(false);
      void fetchApprovals();
    }
  }, []);

  const handleCancel = useCallback(async (id: number) => {
    setApprovalsBusy(true);
    try {
      const updated = await cancelTerminalApproval(id);
      setApprovals((prev) =>
        prev.map((a) => (a.id === id ? updated : a))
      );
    } finally {
      setApprovalsBusy(false);
      void fetchApprovals();
    }
  }, []);

  const handleDiagnose = useCallback(async (id: number) => {
    setDiagnosing(id);
    setDiagnosis(null);
    try {
      const res = await diagnoseTerminalApproval(id);
      setDiagnosis(res);
    } catch {
      // Ignore; diagnosis is advisory.
    } finally {
      setDiagnosing(null);
    }
  }, []);

  const handleSubmitDiagnosed = useCallback(
    (proposal: TerminalProposal) => {
      void handleSubmitProposal(proposal);
    },
    [handleSubmitProposal]
  );

  if (!open) return null;

  return (
    <aside
      aria-label="AI Terminal Assistant"
      className="term-ai-panel flex h-full w-full flex-col border-l border-white/[0.08]"
    >
      <header className="term-panel-header flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-viz-purple" aria-hidden />
          <span className="text-[10px] font-semibold tracking-wider text-text-secondary">
            AI Terminal Assistant
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close assistant"
          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
        >
          <XCircle className="h-3 w-3" aria-hidden />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Propose */}
        <section className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-muted">
              Propose commands
            </span>
          </div>
          <form onSubmit={handleAssist} className="space-y-2">
            <textarea
              ref={promptRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. list the workspace files and show me the readme"
              className="w-full min-h-[70px] resize-none rounded border border-white/[0.1] bg-black/40 px-2.5 py-2 text-[11px] text-text-primary focus:border-viz-cyan/60 focus:outline-none"
              rows={3}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] text-text-muted">
                Local Ollama model proposes; nothing runs until you approve.
              </span>
              <button
                type="submit"
                disabled={assistBusy || !prompt.trim()}
                className={cn(
                  "flex items-center gap-1.5 rounded border border-viz-cyan/40 bg-viz-cyan/10 px-2.5 py-1.5 text-[10px] font-medium text-viz-cyan hover:bg-viz-cyan/20 disabled:opacity-50 disabled:border-transparent"
                )}
              >
                <Send className="h-3 w-3" aria-hidden />
                {assistBusy ? "Proposing…" : "Propose"}
              </button>
            </div>
            {assistError && (
              <p className="mt-1.5 text-[10px] text-viz-red">{assistError}</p>
            )}
          </form>
        </section>

        {/* Explanation + proposals */}
        {explanation && (
          <section className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary mb-2">
              Plan
            </p>
            <p className="text-[11px] leading-relaxed text-text-secondary">{explanation}</p>
          </section>
        )}

        {proposals.length > 0 && (
          <section className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary mb-2">
              Proposed commands ({proposals.length})
            </p>
            <ul className="space-y-2">
              {proposals.map((p, i) => (
                <li
                  key={i}
                  className={cn(
                    "rounded-lg border p-2.5 flex flex-col gap-2",
                    "term-ai-proposal",
                    p.forbidden && "term-forbidden"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <pre className="flex-1 overflow-hidden text-ellipsis whitespace-pre-wrap break-all text-[10px] font-mono text-text-primary">
                      {p.command}
                    </pre>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(p.command)}
                      aria-label="Copy command"
                      className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs p-0"
                    >
                      <Copy className="h-3 w-3" aria-hidden />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]",
                        RISK_STYLES[p.risk_level] ?? RISK_STYLES.medium
                      )}
                    >
                      {p.risk_level} risk
                    </span>
                    {p.forbidden && (
                      <span className="rounded-full border border-viz-red/40 bg-viz-red/10 px-2 py-0.5 text-[9px] font-semibold text-viz-red">
                        forbidden
                      </span>
                    )}
                    {p.risk_reasons.length > 0 && (
                      <span className="ml-auto text-[9.5px] text-viz-orange truncate" title={p.risk_reasons.join("; ")}>
                        {p.risk_reasons[0]}
                      </span>
                    )}
                  </div>
                  <p className="text-[9.5px] leading-relaxed text-text-muted">{p.rationale || "No rationale."}</p>
                  <div className="flex items-center gap-2 mt-1.5">
                    {!p.forbidden && (
                      <button
                        type="button"
                        disabled={assistBusy}
                        onClick={() => void handleSubmitProposal(p)}
                        className="flex items-center gap-1.5 rounded border border-viz-cyan/40 bg-viz-cyan/10 px-2 py-1 text-[10px] font-medium text-viz-cyan hover:bg-viz-cyan/20 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" aria-hidden />
                        Submit for approval
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSubmitDiagnosed(p)}
                      disabled={p.forbidden || assistBusy}
                      className="flex items-center gap-1.5 rounded border border-white/[0.1] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-text-secondary hover:bg-white/[0.05] disabled:opacity-50"
                    >
                      Execute (needs approval)
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Approval queue */}
        <section className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
              Pending approvals ({approvals.length})
            </p>
            {approvalsBusy ? (
              <RefreshCw className="h-3 w-3 animate-spin" aria-hidden />
            ) : (
              <button
                type="button"
                onClick={fetchApprovals}
                aria-label="Refresh approvals"
                className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs p-0"
              >
                <RefreshCw className="h-3 w-3" aria-hidden />
              </button>
            )}
          </div>
          {approvals.length === 0 ? (
            <p className="text-[10px] text-text-muted">Nothing awaiting decision.</p>
          ) : (
            <ul className="space-y-1.5">
              {approvals.map((a) => (
                <li
                  key={a.id}
                  className="rounded border border-white/[0.06] bg-black/25 p-2"
                >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <pre className="flex-1 overflow-hidden text-ellipsis whitespace-pre-wrap text-[9.5px] font-mono text-viz-green">
                      {a.command}
                    </pre>
                    <span className={cn("text-[9px] font-semibold", RISK_STYLES[a.risk_level] ?? RISK_STYLES.medium)}>
                      {a.risk_level}
                    </span>
                  </div>
                  <p className="text-[9px] text-text-secondary truncate" title={a.workspace_root ?? ""}>
                    cwd: {a.workspace_root ?? "root"} · {a.shell}
                  </p>
                  <div className="flex items-center gap-1 mt-1.5">
                    <button
                      type="button"
                      disabled={approvalsBusy}
                      onClick={() => void handleDecide(a.id, "approve")}
                      className="flex items-center gap-1 rounded border border-viz-green/40 bg-viz-green/10 px-2 py-1 text-[9px] font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
                    >
                      <Check className="h-2.5 w-2.5" aria-hidden />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={approvalsBusy}
                      onClick={() => void handleExecute(a.id)}
                      className="flex items-center gap-1 rounded border border-viz-cyan/40 bg-viz-cyan/10 px-2 py-1 text-[9px] font-medium text-viz-cyan hover:bg-viz-cyan/20 disabled:opacity-50"
                    >
                      <ArrowRight className="h-2.5 w-2.5" aria-hidden />
                      Run
                    </button>
                    <button
                      type="button"
                      disabled={approvalsBusy}
                      onClick={() => void handleDecide(a.id, "reject")}
                      className="flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.03] px-2 py-1 text-[9px] font-medium text-text-secondary hover:bg-viz-red/10 hover:text-viz-red disabled:opacity-50"
                    >
                      <XCircle className="h-2.5 w-2.5" aria-hidden />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={approvalsBusy || a.status !== "failed"}
                      onClick={() => void handleDiagnose(a.id)}
                      className="flex items-center gap-1 rounded border border-viz-purple/40 bg-viz-purple/10 px-2 py-1 text-[9px] font-medium text-viz-purple hover:bg-viz-purple/20 disabled:opacity-50"
                    >
                      {diagnosing === a.id ? "…" : "Diagnose"}
                    </button>
                    <button
                      type="button"
                      disabled={approvalsBusy}
                      onClick={() => void handleCancel(a.id)}
                      className="flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.03] px-2 py-1 text-[9px] font-medium text-text-muted hover:bg-white/[0.08] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Diagnosis result */}
        {diagnosis && (
          <section className="rounded-lg border border-viz-purple/40 bg-viz-purple/10 p-3">
            <div className="flex items-center gap-2 mb-2">
              <ShieldAlert className="h-3.5 w-3.5 text-viz-purple" aria-hidden />
              <p className="text-[10px] font-semibold text-viz-purple">AI diagnosis</p>
            </div>
            <p className="text-[10px] leading-relaxed text-text-secondary mb-2">
              {diagnosis.diagnosis}
            </p>
            {diagnosis.suggestions.length > 0 && (
              <>
                <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-secondary mb-1">
                  Suggested corrections
                </p>
                <ul className="space-y-1">
                  {diagnosis.suggestions.map((s, i) => (
                    <li key={i} className="rounded border border-white/[0.08] bg-black/40 p-1.5">
                      <pre className="overflow-hidden text-ellipsis whitespace-pre-wrap text-[9.5px] font-mono text-viz-cyan mb-1">
                        {s.command}
                      </pre>
                      <p className="text-[9px] text-text-muted">{s.rationale}</p>
                      <button
                        type="button"
                        onClick={() => void handleSubmitDiagnosed(s)}
                        className="mt-1 flex items-center gap-1 rounded border border-viz-cyan/40 bg-viz-cyan/10 px-2 py-1 text-[9px] font-medium text-viz-cyan hover:bg-viz-cyan/20"
                      >
                        <Check className="h-2.5 w-2.5" aria-hidden />
                        Submit
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-2 text-[9px] text-text-muted">
              {diagnosis.note}
            </p>
          </section>
        )}
      </div>

      <footer className="term-panel-header border-t border-white/[0.07] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-[9px] text-text-muted">
          Model: {model || "—"} · proposals require explicit human approval
        </span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] hover:bg-white/[0.05] text-xs"
        >
          <CheckCircle2 className="h-3 w-3" aria-hidden />
        </button>
      </footer>
    </aside>
  );
}
