"use client";

import { useEffect, useLayoutEffect, useState } from "react";

/**
 * Track `prefers-reduced-motion`. Every animated canvas honours this and
 * renders static frames instead of continuous motion.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    if (query.addEventListener) {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);

  return reduced;
}

/** Observe whether an element is near/in the viewport (offscreen pausing). */
export function useInView<T extends Element>(
  ref: React.RefObject<T | null>,
  rootMargin = "140px 0px"
): boolean {
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { root: null, rootMargin, threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, rootMargin]);

  return inView;
}

export interface CanvasSize {
  width: number;
  height: number;
}

/** ResizeObserver wrapper for responsive canvases. */
export function useElementSize<T extends HTMLElement>(
  ref: React.RefObject<T | null>
): CanvasSize {
  const [size, setSize] = useState<CanvasSize>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      setSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}

/** Detect WebGL availability once (cheap, cleans up its probe context). */
export function detectWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    if (!gl) return false;
    const context = gl as WebGLRenderingContext;
    const lose = context.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function useWebGLSupport(): boolean | null {
  // Detected after mount in a macrotask so server and client markup match.
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setSupported(detectWebGL()), 0);
    return () => window.clearTimeout(id);
  }, []);
  return supported;
}

/** Measure animation frame throughput on the page (throttled updates). */
export function useFps(active: boolean): number | null {
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      const resetId = window.setTimeout(() => setFps(null), 0);
      return () => window.clearTimeout(resetId);
    }
    let raf = 0;
    let frames = 0;
    let last = performance.now();
    let timeout: number | undefined;

    const loop = (now: number) => {
      frames += 1;
      if (now - last >= 800) {
        setFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        window.clearTimeout(timeout);
      } else {
        last = performance.now();
        frames = 0;
        raf = requestAnimationFrame(loop);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return fps;
}

export interface MemoryInfoLike {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

export function readHeapMemory(): MemoryInfoLike | null {
  if (typeof performance === "undefined") return null;
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
  };
  if (!perf.memory) return null;
  return {
    usedJSHeapSize: perf.memory.usedJSHeapSize,
    jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
  };
}

/** Shared ResizeObserver-safe canvas sizing helper. */
export function configureCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  maxDpr = 2
): CanvasRenderingContext2D | null {
  const dpr = Math.min(
    typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    maxDpr
  );
  const w = Math.max(1, Math.round(cssWidth * dpr));
  const h = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}


