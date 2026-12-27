"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageWrapperProps {
  className?: string;
  children: ReactNode;
}

export function PageWrapper({ className, children }: PageWrapperProps) {
  return (
    <div className={cn("min-h-screen bg-black-deep", className)}>
      {children}
    </div>
  );
}

export interface ContentAreaProps {
  className?: string;
  children: ReactNode;
}

export function ContentArea({ className, children }: ContentAreaProps) {
  return (
    <main className={cn("flex-1 p-6", className)}>{children}</main>
  );
}
