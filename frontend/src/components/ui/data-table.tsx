"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface DataTableColumn {
  key: string;
  label: string;
  className?: string;
}

interface DataTableProps<T> {
  columns: DataTableColumn[];
  data: T[];
  rowKey?: keyof T | string;
  className?: string;
  emptyMessage?: string;
  renderCell?: (value: unknown, row: T, column: DataTableColumn) => ReactNode;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  className,
  emptyMessage = "No records found.",
  renderCell,
}: DataTableProps<T>) {
  if (!data || data.length === 0) {
    return (
      <div className={cn("rounded-lg border border-border bg-surface p-6", className)}>
        <p className="text-xs text-text-muted text-center">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={cn("rounded-lg border border-border bg-surface overflow-hidden", className)}>
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="bg-surface-hover border-b border-border/50">
            {columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  "px-4 py-3 font-semibold text-text-muted uppercase tracking-wider",
                  col.className
                )}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {data.map((row, index) => {
            const rowRecord = row as unknown as Record<string, unknown>;
            const key = rowKey
              ? String(rowRecord[rowKey as string] ?? index)
              : String(rowRecord["id"] ?? index);
            return (
              <tr key={key} className="hover:bg-surface-hover transition-colors">
                {columns.map((col) => {
                  const value = rowRecord[col.key];
                  return (
                    <td
                      key={col.key}
                      className={cn("px-4 py-3 text-text-secondary", col.className)}
                    >
                      {renderCell ? renderCell(value, row, col) : (
                        <span className="text-text-primary">{String(value)}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
