"use client";

import { useCallback, useEffect, useState } from "react";

const COLLAPSE_STORAGE_KEY = "elevyn.sidebar.collapsed";

export function useSidebar() {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  // Restore the desktop collapse preference after hydration.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === "true") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setIsCollapsed(true);
      }
    } catch {
      // localStorage may be unavailable (private mode); use the default.
    }
  }, []);

  // Close the mobile drawer with Escape.
  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen]);

  const toggleSidebar = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // Persisting the preference is best-effort only.
      }
      return next;
    });
  }, []);

  const collapseSidebar = useCallback(() => {
    setIsCollapsed(true);
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, "true");
    } catch {
      // ignore
    }
  }, []);

  const expandSidebar = useCallback(() => {
    setIsCollapsed(false);
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, "false");
    } catch {
      // ignore
    }
  }, []);

  const openMobileSidebar = useCallback(() => {
    setIsMobileOpen(true);
  }, []);

  const closeMobileSidebar = useCallback(() => {
    setIsMobileOpen(false);
  }, []);

  const toggleMobileSidebar = useCallback(() => {
    setIsMobileOpen((prev) => !prev);
  }, []);

  return {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    collapseSidebar,
    expandSidebar,
    openMobileSidebar,
    closeMobileSidebar,
    toggleMobileSidebar,
  };
}
