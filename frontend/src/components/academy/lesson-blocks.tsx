"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Info,
  Lightbulb,
  ShieldAlert,
  Target,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  AcademyBlock,
  CalloutTone,
  KnowledgeCheck,
  PracticalExercise,
} from "@/lib/academy/types";
import { LiveRegistryPanel } from "./live-registry-panels";

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to the legacy selection-based copy path below.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function CodeBlock({
  code,
  language,
  label,
  index,
}: {
  code: string;
  language?: string;
  label?: string;
  index: number;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyToClipboard(code);
    setState(ok ? "copied" : "failed");
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setState("idle"), 2200);
  }, [code]);

  return (
    <figure className="my-5 overflow-hidden rounded-xl border border-border bg-black-deep/80">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-graphite/80 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-viz-cyan">
            <span className="h-1.5 w-1.5 rounded-full bg-viz-cyan" aria-hidden />
            {language ?? "text"}
          </span>
          {label && (
            <span className="truncate text-[11px] text-text-muted">{label}</span>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void handleCopy()}
          data-testid={`copy-command-${index}`}
          aria-label={`Copy ${label ?? "command or code block"}`}
          className={cn(
            "h-7 shrink-0 px-2 text-[11px]",
            state === "copied" &&
              "border-neon-green/40 bg-neon-green/10 text-neon-green",
            state === "failed" &&
              "border-status-warning/40 bg-status-warning/10 text-status-warning"
          )}
        >
          {state === "copied" ? (
            <>
              <Check className="mr-1 h-3 w-3" aria-hidden />
              Copied
            </>
          ) : state === "failed" ? (
            <>
              <AlertTriangle className="mr-1 h-3 w-3" aria-hidden />
              Copy failed
            </>
          ) : (
            <>
              <Copy className="mr-1 h-3 w-3" aria-hidden />
              Copy
            </>
          )}
        </Button>
      </figcaption>
      <pre className="max-h-[420px] overflow-auto p-4 text-left font-mono text-[12px] leading-relaxed text-text-primary">
        <code>{code}</code>
      </pre>
    </figure>
  );
}

const CALLOUT_STYLES: Record<
  CalloutTone,
  { wrapper: string; icon: string; Icon: typeof Info }
> = {
  info: {
    wrapper: "border-viz-cyan/25 bg-viz-cyan/[0.06]",
    icon: "text-viz-cyan",
    Icon: Info,
  },
  warning: {
    wrapper: "border-status-warning/30 bg-status-warning/[0.06]",
    icon: "text-status-warning",
    Icon: AlertTriangle,
  },
  success: {
    wrapper: "border-neon-green/25 bg-neon-green/[0.06]",
    icon: "text-neon-green",
    Icon: CheckCircle2,
  },
  danger: {
    wrapper: "border-viz-red/30 bg-viz-red/[0.07]",
    icon: "text-viz-red",
    Icon: ShieldAlert,
  },
};

function BlockView({ block, index }: { block: AcademyBlock; index: number }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p className="text-[13.5px] leading-7 text-text-secondary">
          {block.text}
        </p>
      );
    case "heading":
      return (
        <h3 className="mt-7 border-b border-border/60 pb-2 text-base font-semibold tracking-tight text-text-primary">
          {block.text}
        </h3>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          className={cn(
            "my-4 space-y-2 pl-5 text-[13px] leading-relaxed text-text-secondary",
            block.ordered ? "list-decimal" : "list-disc",
            "marker:text-neon-green/70"
          )}
        >
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex} className="pl-1">
              {item}
            </li>
          ))}
        </Tag>
      );
    }
    case "code":
      return (
        <CodeBlock
          code={block.code}
          language={block.language}
          label={block.label}
          index={index}
        />
      );
    case "callout": {
      const style = CALLOUT_STYLES[block.tone];
      const Icon = style.Icon;
      return (
        <aside
          className={cn(
            "my-5 flex items-start gap-3 rounded-xl border px-4 py-3.5",
            style.wrapper
          )}
          role="note"
        >
          <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} aria-hidden />
          <div>
            <p className="text-xs font-semibold text-text-primary">
              {block.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {block.text}
            </p>
          </div>
        </aside>
      );
    }
    case "steps":
      return (
        <div className="my-5">
          {block.title && (
            <p className="mb-3 text-xs font-semibold text-text-primary">
              {block.title}
            </p>
          )}
          <ol className="space-y-3">
            {block.items.map((step, stepIndex) => (
              <li key={stepIndex} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-neon-green/30 bg-neon-green/10 font-mono text-[10px] font-semibold text-neon-green">
                  {stepIndex + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-text-primary">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                    {step.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      );
    case "table":
      return (
        <div className="my-5">
          {block.caption && (
            <p className="mb-2 text-[11px] text-text-muted">{block.caption}</p>
          )}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead className="bg-graphite text-[10px] uppercase tracking-wider text-text-muted">
                <tr>
                  {block.headers.map((header, headerIndex) => (
                    <th
                      key={headerIndex}
                      scope="col"
                      className="border-b border-border px-3 py-2.5 font-semibold"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr
                    key={rowIndex}
                    className="border-b border-border/60 last:border-b-0 hover:bg-surface/60"
                  >
                    {row.map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className="px-3 py-2.5 align-top leading-relaxed text-text-secondary"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    case "example":
      return (
        <div className="my-5 overflow-hidden rounded-xl border border-viz-purple/25 bg-viz-purple/[0.04]">
          <div className="flex items-center gap-2 border-b border-viz-purple/20 px-4 py-2.5">
            <Lightbulb className="h-3.5 w-3.5 text-viz-purple" aria-hidden />
            <p className="text-xs font-semibold text-text-primary">
              {block.title}
            </p>
          </div>
          <div className="grid gap-3 p-4 md:grid-cols-2">
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Request / input
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-black-deep/70 p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                {block.input}
              </pre>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Expected result
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-black-deep/70 p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                {block.output ?? "-"}
              </pre>
            </div>
          </div>
          {block.note && (
            <p className="border-t border-viz-purple/15 px-4 py-2.5 text-[11px] leading-relaxed text-text-muted">
              {block.note}
            </p>
          )}
        </div>
      );
    case "facts":
      return (
        <dl className="my-5 grid gap-2 sm:grid-cols-2">
          {block.items.map((item, itemIndex) => (
            <div
              key={itemIndex}
              className="rounded-lg border border-border bg-graphite/70 px-3 py-2.5"
            >
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                {item.label}
              </dt>
              <dd className="mt-1 break-words text-xs leading-relaxed text-text-primary">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      );
    case "diagram":
      return (
        <figure className="my-5 rounded-xl border border-border bg-graphite/60 p-4">
          <figcaption className="mb-3 text-xs font-semibold text-text-primary">
            {block.title}
          </figcaption>
          <div className="flex flex-wrap items-center gap-2">
            {block.nodes.map((node, nodeIndex) => (
              <div key={nodeIndex} className="flex items-center gap-2">
                <span className="rounded-lg border border-viz-cyan/25 bg-viz-cyan/[0.06] px-3 py-2 font-mono text-[11px] text-text-primary">
                  {node}
                </span>
                {nodeIndex < block.nodes.length - 1 && (
                  <ArrowDown
                    className="h-3.5 w-3.5 rotate-[-90deg] text-text-muted"
                    aria-hidden
                  />
                )}
              </div>
            ))}
          </div>
          {block.note && (
            <p className="mt-3 border-t border-border/60 pt-2 text-[11px] leading-relaxed text-text-muted">
              {block.note}
            </p>
          )}
        </figure>
      );
    case "live":
      return <LiveRegistryPanel widget={block.widget} />;
    default:
      return null;
  }
}

export function LessonBlocks({ blocks }: { blocks: AcademyBlock[] }) {
  return (
    <div className="space-y-1">
      {blocks.map((block, index) => (
        <BlockView key={`${block.type}-${index}`} block={block} index={index} />
      ))}
    </div>
  );
}

export function KnowledgeCheckCard({ check }: { check: KnowledgeCheck }) {
  const groupName = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const isCorrect = submitted && selected === check.correctIndex;

  const handleSubmit = () => {
    if (selected === null) return;
    setSubmitted(true);
  };

  const handleRetry = () => {
    setSelected(null);
    setSubmitted(false);
  };

  return (
    <section
      data-testid="knowledge-check"
      aria-labelledby={`${groupName}-heading`}
      className="my-6 rounded-xl border border-viz-purple/25 bg-gradient-to-br from-viz-purple/[0.07] to-graphite/60 p-4"
    >
      <div className="flex items-start gap-2.5">
        <Target className="mt-0.5 h-4 w-4 shrink-0 text-viz-purple" aria-hidden />
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-viz-purple">
            Knowledge check
          </p>
          <h3
            id={`${groupName}-heading`}
            className="mt-1 text-sm font-semibold leading-relaxed text-text-primary"
          >
            {check.question}
          </h3>
        </div>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={`${groupName}-heading`}
        className="mt-4 space-y-2"
      >
        {check.options.map((option, index) => {
          const isChosen = selected === index;
          const stateClass = submitted
            ? index === check.correctIndex
              ? "border-neon-green/45 bg-neon-green/[0.08]"
              : isChosen
                ? "border-viz-red/45 bg-viz-red/[0.07]"
                : "border-border bg-surface/50"
            : isChosen
              ? "border-viz-purple/50 bg-viz-purple/[0.08]"
              : "border-border bg-surface/50 hover:border-border-hover";
          return (
            <label
              key={index}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs leading-relaxed transition-colors",
                stateClass
              )}
            >
              <input
                type="radio"
                name={groupName}
                value={index}
                checked={isChosen}
                onChange={() => setSelected(index)}
                disabled={submitted}
                data-testid={`kc-option-${index}`}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#00ff88]"
              />
              <span className="text-text-primary">
                <span className="mr-1.5 font-mono text-[10px] text-text-muted">
                  {String.fromCharCode(65 + index)}.
                </span>
                {option}
              </span>
            </label>
          );
        })}
      </div>

      {submitted && (
        <div
          role="status"
          data-testid="kc-feedback"
          data-correct={isCorrect ? "true" : "false"}
          className={cn(
            "mt-4 rounded-lg border px-3 py-2.5 text-xs leading-relaxed",
            isCorrect
              ? "border-neon-green/30 bg-neon-green/[0.07] text-neon-green"
              : "border-viz-red/30 bg-viz-red/[0.07] text-viz-red"
          )}
        >
          <p className="font-semibold">
            {isCorrect ? "Correct." : "Not quite."}
          </p>
          <p className="mt-1 text-text-secondary">{check.explanation}</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!submitted ? (
          <Button
            size="sm"
            variant="primary"
            onClick={handleSubmit}
            disabled={selected === null}
            data-testid="kc-submit"
          >
            <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Check answer
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={handleRetry}
            data-testid="kc-retry"
          >
            Try again
          </Button>
        )}
        {selected === null && !submitted && (
          <span className="text-[11px] text-text-muted">
            Select an answer to enable the check.
          </span>
        )}
      </div>
    </section>
  );
}

export function PracticalExerciseCard({
  exercise,
}: {
  exercise: PracticalExercise;
}) {
  const [checked, setChecked] = useState<Set<number>>(() => new Set());

  const toggle = (index: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <section
      data-testid="lesson-exercise"
      className="my-6 rounded-xl border border-viz-cyan/20 bg-graphite/60 p-4"
    >
      <div className="flex items-start gap-2.5">
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-viz-cyan" aria-hidden />
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-viz-cyan">
            Practical exercise
          </p>
          <h3 className="mt-1 text-sm font-semibold text-text-primary">
            {exercise.title}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            {exercise.scenario}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {exercise.steps.map((step, index) => (
          <label
            key={index}
            className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-surface/50 px-3 py-2 text-xs leading-relaxed text-text-secondary transition-colors hover:border-border-hover"
          >
            <input
              type="checkbox"
              checked={checked.has(index)}
              onChange={() => toggle(index)}
              data-testid={`exercise-step-${index}`}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#00ff88]"
            />
            <span className={checked.has(index) ? "text-text-muted line-through" : ""}>
              {step}
            </span>
          </label>
        ))}
      </div>

      <div className="mt-4 rounded-lg border border-border/70 bg-black-deep/40 px-3 py-2.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
          Success criteria
        </p>
        <ul className="mt-1.5 space-y-1">
          {exercise.successCriteria.map((criterion, index) => (
            <li
              key={index}
              className="flex items-start gap-2 text-xs leading-relaxed text-text-secondary"
            >
              <Badge
                variant="secondary"
                className="mt-0.5 h-4 shrink-0 px-1.5 text-[9px]"
              >
                {index + 1}
              </Badge>
              {criterion}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
