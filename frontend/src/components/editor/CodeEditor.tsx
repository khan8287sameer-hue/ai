"use client";

import { useCallback } from "react";
import Editor from "@uiw/react-codemirror";
import type { Extension } from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { sql } from "@codemirror/lang-sql";
import { yaml } from "@codemirror/lang-yaml";
import { cn } from "@/lib/utils";

interface CodeEditorProps {
  value: string;
  language: string;
  onChange: (value: string) => void;
  onSave: () => void;
  readOnly?: boolean;
  height?: string;
  disabled?: boolean;
}

const LANGUAGE_EXTENSIONS: Record<string, Extension[]> = {
  python: [python()],
  javascript: [javascript({ jsx: true, typescript: false })],
  typescript: [javascript({ jsx: true, typescript: true })],
  json: [json()],
  html: [html()],
  css: [css()],
  markdown: [markdown()],
  sql: [sql()],
  yaml: [yaml()],
};

function extensionsForLanguage(language: string): Extension[] {
  return LANGUAGE_EXTENSIONS[language] ?? [];
}

export function CodeEditor({
  value,
  language,
  onChange,
  onSave,
  readOnly = false,
  height = "100%",
  disabled = false,
}: CodeEditorProps) {
  const editable = !readOnly && !disabled;

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        void onSave();
      }
    },
    [onSave]
  );

  return (
    <div
      className={cn(
        "flex flex-col min-h-0 bg-black-deep border border-border rounded-md",
        disabled || readOnly ? "bg-surface/50" : ""
      )}
      onKeyDown={handleKeyDown}
    >
      <Editor
        value={value}
        onChange={(updateValue: string) => onChange(updateValue)}
        theme={oneDark}
        basicSetup
        extensions={extensionsForLanguage(language)}
        readOnly={!editable}
        editable={editable}
        minHeight={height}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
