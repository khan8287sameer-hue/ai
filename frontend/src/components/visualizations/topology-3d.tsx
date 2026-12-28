"use client";

/**
 * 3D workspace topology (Three.js WebGL).
 *
 * Loaded lazily via `next/dynamic(..., { ssr: false })` only when the user
 * switches the Workspace Network Topology panel to 3D. Uses the same real
 * nodes/edges as the 2D explorer. If WebGL is unavailable or context creation
 * fails, the parent falls back to the 2D canvas renderer.
 *
 * Performance notes:
 * - DPR capped at 2, geometry/textures disposed on unmount.
 * - Continuous rAF runs only while the panel is in view, animations are not
 *   paused/reduced, and at least one visible edge has recorded active events.
 * - Pulse particles are derived from real active edges (hard-capped at 36).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { VizTopology } from "@/lib/visualizations";
import { categoryColor, truncate } from "@/lib/viz-theme";
import { clamp, layoutTopology } from "./graph-utils";
import { useInView, usePrefersReducedMotion } from "./hooks";

export interface Topology3DProps {
  data: VizTopology;
  visibleIds: Set<string>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  paused: boolean;
  reducedMotion?: boolean;
  onFailure: (message: string) => void;
}

interface Pulser {
  sprite: THREE.Sprite;
  offset: number;
  speed: number;
}

interface EdgeObject {
  id: string;
  source: string;
  target: string;
  line: THREE.Line;
  curve: THREE.QuadraticBezierCurve3;
  particles: Pulser[];
}

interface NodeObject {
  id: string;
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Sprite;
  radius: number;
  position: THREE.Vector3;
  color: THREE.Color;
}

const MAX_PARTICLES = 36;

function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.22, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.14)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Deterministic starfield (no Math.random for stable frames across reloads). */
function makeStarfield(): THREE.Points {
  const count = 200;
  const positions = new Float32Array(count * 3);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const radius = 26 + rand() * 22;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: new THREE.Color("#7dd3fc"),
    size: 0.11,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    sizeAttenuation: true,
  });
  return new THREE.Points(geometry, material);
}

export default function Topology3D({
  data,
  visibleIds,
  selectedId,
  onSelect,
  paused,
  reducedMotion: reducedMotionProp,
  onFailure,
}: Topology3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? prefersReduced;
  const inView = useInView(containerRef, "80px 0px");
  const [tip, setTip] = useState<{ x: number; y: number; nodeId: string; color: string } | null>(null);

  const visibleRef = useRef(visibleIds);
  const selectedRef = useRef(selectedId);
  const onSelectRef = useRef(onSelect);
  const onFailureRef = useRef(onFailure);
  const animateRef = useRef(false);

  const nodeMap = useMemo(
    () => new Map(data.nodes.map((n) => [n.id, n] as const)),
    [data]
  );

  const hasVisibleActiveEdges = data.edges.some(
    (e) => e.active && visibleIds.has(e.source) && visibleIds.has(e.target)
  );
  const shouldAnimate = inView && !paused && !reducedMotion && hasVisibleActiveEdges;

  // Sync callback/visibility refs after render so the long-lived scene effect
  // (declared below) always reads the latest values.
  useEffect(() => {
    visibleRef.current = visibleIds;
    selectedRef.current = selectedId;
    onSelectRef.current = onSelect;
    onFailureRef.current = onFailure;
    animateRef.current = shouldAnimate;
  });

  // Imperative API exposed by the scene effect for state-only updates.
  const apiRef = useRef<{
    syncVisibility: (ids: Set<string>, selected: string | null) => void;
    setAnimating: (on: boolean) => void;
  } | null>(null);

  // ---- Build scene (rebuilds only when the dataset identity changes) ------
  useEffect(() => {
    const nodeLookup = new Map(data.nodes.map((n) => [n.id, n] as const));
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch (err) {
      onFailureRef.current(
        err instanceof Error
          ? `WebGL context could not be created: ${err.message}`
          : "WebGL context could not be created."
      );
      return;
    }

    let disposed = false;
    let raf = 0;
    let running = false;
    const listeners: Array<() => void> = [];
    const ownedTextures: THREE.Texture[] = [];

    try {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x04070c, 1);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.touchAction = "none";
      container.appendChild(renderer.domElement);
    } catch (err) {
      onFailureRef.current(
        err instanceof Error ? err.message : "Failed to initialise WebGL canvas."
      );
      renderer.dispose();
      return;
    }

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x04070c, 0.022);

    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 120);
    camera.position.set(0, 2.4, 15);

    let controls: OrbitControls;
    try {
      controls = new OrbitControls(camera, renderer.domElement);
    } catch (err) {
      onFailureRef.current(
        err instanceof Error ? err.message : "Orbit controls unavailable."
      );
      renderer.dispose();
      renderer.domElement.remove();
      return;
    }
    controls.enableDamping = false;
    controls.enablePan = true;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.75;
    controls.minDistance = 5;
    controls.maxDistance = 36;
    controls.target.set(0, 0, 0);
    controls.update();

    const { nodes, edges } = data;
    const width = 120;
    const height = 100;
    const layout = layoutTopology(nodes, edges, width, height);

    // Category layers along Z for a layered constellation feel.
    const counts = new Map<string, number>();
    for (const n of nodes) {
      if (n.id === "core") continue;
      counts.set(n.category, (counts.get(n.category) ?? 0) + 1);
    }
    const orderedCats = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([c]) => c);
    const layerOf = new Map<string, number>();
    orderedCats.forEach((c, i) => {
      layerOf.set(c, (i - (orderedCats.length - 1) / 2) * 1.05);
    });

    const pos3 = new Map<string, THREE.Vector3>();
    nodes.forEach((node, idx) => {
      const p = layout.positions.get(node.id);
      if (!p) return;
      const nx = (p.x - width / 2) / (width / 2);
      const ny = (p.y - height / 2) / (height / 2);
      const z =
        node.id === "core"
          ? 0
          : (layerOf.get(node.category) ?? 0) + Math.sin(idx * 2.3) * 0.28;
      pos3.set(
        node.id,
        new THREE.Vector3(nx * 7.6, -ny * 4.9, z)
      );
    });

    const glowTexture = makeGlowTexture();
    const ringTexture = makeRingTexture();
    ownedTextures.push(glowTexture, ringTexture);

    // Starfield backdrop.
    const stars = makeStarfield();
    scene.add(stars);

    // Nodes + halos.
    const sphereGeo = new THREE.SphereGeometry(1, 20, 14);
    const nodeObjects: NodeObject[] = [];
    const nodeMeshes: Array<THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>> = [];
    nodes.forEach((node, idx) => {
      const position = pos3.get(node.id);
      if (!position) return;
      const colorHex = categoryColor(node.category, idx);
      const color = new THREE.Color(colorHex);
      const radius =
        node.id === "core"
          ? 0.55
          : clamp(0.15 + Math.sqrt(Math.max(1, node.weight)) * 0.075, 0.16, 0.46);

      const mesh = new THREE.Mesh(
        sphereGeo,
        new THREE.MeshBasicMaterial({ color })
      );
      mesh.position.copy(position);
      mesh.scale.setScalar(radius);
      mesh.userData.nodeId = node.id;
      scene.add(mesh);
      nodeMeshes.push(mesh);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          color,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.copy(position);
      halo.scale.setScalar(radius * 5.4);
      scene.add(halo);

      nodeObjects.push({ id: node.id, mesh, halo, radius, position, color });
    });

    // Selection ring sprite.
    const ringSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: ringTexture,
        color: new THREE.Color("#00ff88"),
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    ringSprite.visible = false;
    ringSprite.renderOrder = 10;
    scene.add(ringSprite);

    // Edges + active-edge particles.
    const edgeObjects: EdgeObject[] = [];
    const tmpVec = new THREE.Vector3();
    let particleBudget = MAX_PARTICLES;
    for (const edge of edges) {
      const s = pos3.get(edge.source);
      const t = pos3.get(edge.target);
      const sNode = nodeLookup.get(edge.source);
      if (!s || !t || !sNode) continue;
      const isCoreEdge = edge.source === "core" || edge.target === "core";
      const mid = new THREE.Vector3().addVectors(s, t).multiplyScalar(0.5);
      const control = isCoreEdge
        ? mid.clone()
        : new THREE.Vector3(mid.x * 0.78, mid.y * 0.78, mid.z + 0.5);
      const curve = new THREE.QuadraticBezierCurve3(
        s.clone(),
        control,
        t.clone()
      );
      const points = curve.getPoints(26);
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const colorHex = categoryColor(
        sNode.category,
        nodes.findIndex((n) => n.id === edge.source)
      );
      const material = new THREE.LineBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: edge.active ? 0.62 : 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      scene.add(line);

      const particles: Pulser[] = [];
      if (edge.active && particleBudget > 0) {
        const wanted = Math.min(
          particleBudget,
          clamp(Math.round(edge.recent_events / 2), 1, 3)
        );
        for (let k = 0; k < wanted; k++) {
          const sprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowTexture,
              color: new THREE.Color(colorHex),
              transparent: true,
              opacity: 0.95,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          );
          sprite.scale.setScalar(0.46);
          sprite.renderOrder = 4;
          scene.add(sprite);
          particles.push({
            sprite,
            offset: (k / wanted + 0.12) % 1,
            speed: 0.16 + k * 0.045,
          });
        }
        particleBudget -= wanted;
      }

      edgeObjects.push({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        line,
        curve,
        particles,
      });
    }

    // ---- Visibility + selection sync --------------------------------------
    const syncVisibility = (ids: Set<string>, selected: string | null) => {
      for (const n of nodeObjects) {
        const vis = ids.has(n.id);
        n.mesh.visible = vis;
        n.halo.visible = vis;
      }
      for (const e of edgeObjects) {
        const vis = ids.has(e.source) && ids.has(e.target);
        e.line.visible = vis;
        for (const p of e.particles) {
          p.sprite.visible = vis;
          if (!vis) continue;
          const t =
            animateRef.current
              ? (performance.now() * 0.001 * p.speed + p.offset) % 1
              : p.offset;
          e.curve.getPoint(t, tmpVec);
          p.sprite.position.copy(tmpVec);
        }
      }
      const sel = selected
        ? nodeObjects.find((n) => n.id === selected) ?? null
        : null;
      if (sel && ids.has(sel.id)) {
        ringSprite.visible = true;
        ringSprite.position.copy(sel.position);
        ringSprite.scale.setScalar(sel.radius * 4.6);
        (ringSprite.material as THREE.SpriteMaterial).color.copy(sel.color);
      } else {
        ringSprite.visible = false;
      }
    };

    syncVisibility(visibleRef.current, selectedRef.current);

    // ---- Sizing ------------------------------------------------------------
    let hasUserOrbited = false;
    let lastFitDistance = 15.5;
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const aspect = w / h;
      const desiredZ = 15.5 * Math.max(1, 1.35 / Math.max(0.4, aspect));
      // Keep the user's orbit direction if they already moved the camera;
      // otherwise apply the aspect-aware default distance.
      const offset = camera.position.clone().sub(controls.target);
      if (!hasUserOrbited && Math.abs(offset.length() - lastFitDistance) > 0.01) {
        offset.setLength(desiredZ);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      }
      lastFitDistance = desiredZ;
      if (!running) renderFrame(performance.now(), false);
    };
    const onControlStart = () => {
      hasUserOrbited = true;
    };
    controls.addEventListener("start", onControlStart);
    listeners.push(() => controls.removeEventListener("start", onControlStart));

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(resize)
        : null;
    resizeObserver?.observe(container);
    const onWindowResize = () => resize();
    window.addEventListener("resize", onWindowResize);
    listeners.push(() => window.removeEventListener("resize", onWindowResize));

    // ---- Frame rendering ---------------------------------------------------
    function renderFrame(now: number, animate: boolean) {
      if (disposed) return;
      if (animate) {
        for (const e of edgeObjects) {
          if (!e.line.visible) continue;
          for (const p of e.particles) {
            const t = (now * 0.001 * p.speed + p.offset) % 1;
            e.curve.getPoint(t, tmpVec);
            p.sprite.position.copy(tmpVec);
          }
        }
      }
      stars.rotation.y = now * 0.000012;
      renderer.render(scene, camera);
    }

    const startLoop = () => {
      if (running || disposed) return;
      running = true;
      const loop = (now: number) => {
        if (!running || disposed) return;
        // Keep manual controls responsive while the loop is active.
        controls.update();
        renderFrame(now, animateRef.current);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    };
    const stopLoop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const onControlsChange = () => {
      if (!running) renderFrame(performance.now(), false);
    };
    controls.addEventListener("change", onControlsChange);
    listeners.push(() => controls.removeEventListener("change", onControlsChange));

    // ---- Raycasting + pointer events --------------------------------------
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downAt: { x: number; y: number } | null = null;
    let lastHover: string | null = null;

    const pickNode = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(nodeMeshes, false);
      for (const hit of hits) {
        if (hit.object.visible) {
          return (hit.object.userData.nodeId as string) ?? null;
        }
      }
      return null;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons !== 0) {
        setTip(null);
        lastHover = null;
        return;
      }
      const id = pickNode(event.clientX, event.clientY);
      renderer.domElement.style.cursor = id ? "pointer" : "grab";
      if (!id) {
        if (lastHover !== null) {
          lastHover = null;
          setTip(null);
        }
        return;
      }
      const rect = container.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const node = nodeLookup.get(id);
      const color = node ? categoryColor(node.category, 0) : "#22e4ff";
      lastHover = id;
      setTip((prev) =>
        prev && prev.nodeId === id && Math.abs(prev.x - x) < 2 && Math.abs(prev.y - y) < 2
          ? prev
          : { x, y, nodeId: id, color }
      );
    };
    const onPointerDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!downAt || event.button !== 0) {
        downAt = null;
        return;
      }
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
      downAt = null;
      if (moved > 5) return; // orbit drag, not a click
      const id = pickNode(event.clientX, event.clientY);
      onSelectRef.current(id);
    };
    const onPointerLeave = () => {
      setTip(null);
      lastHover = null;
    };
    renderer.domElement.style.cursor = "grab";
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    listeners.push(() => {
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    });

    // Expose imperative API for state-only updates.
    apiRef.current = {
      syncVisibility,
      setAnimating: (on: boolean) => {
        if (disposed) return;
        if (on) {
          startLoop();
        } else {
          stopLoop();
          renderFrame(performance.now(), false);
        }
      },
    };

    resize();
    renderFrame(performance.now(), false);
    if (animateRef.current) startLoop();

    // ---- Cleanup -----------------------------------------------------------
    return () => {
      disposed = true;
      stopLoop();
      apiRef.current = null;
      resizeObserver?.disconnect();
      for (const off of listeners) off();
      controls.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else if (material) material.dispose();
      });
      for (const tex of ownedTextures) tex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [data]);

  // Apply visibility/selection changes without rebuilding the scene.
  useEffect(() => {
    apiRef.current?.syncVisibility(visibleIds, selectedId);
  }, [visibleIds, selectedId, data]);

  // Start/stop rAF loop according to in-view, pause and reduced-motion state.
  useEffect(() => {
    apiRef.current?.setAnimating(shouldAnimate);
  }, [shouldAnimate, data]);

  const hoveredNode = tip ? nodeMap.get(tip.nodeId) ?? null : null;
  const hoveredDegree = tip
    ? data.edges.filter((e) => e.source === tip.nodeId || e.target === tip.nodeId).length
    : 0;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#04070c]">
      {tip && hoveredNode && (
        <div
          className="pointer-events-none absolute z-20 max-w-[240px] rounded-md border border-viz-cyan/35 bg-[#070a0f]/95 px-2.5 py-2 shadow-lg backdrop-blur-sm"
          style={{
            left: `clamp(8px, ${Math.round(tip.x + 14)}px, calc(100% - 252px))`,
            top: `clamp(8px, ${Math.round(tip.y + 14)}px, calc(100% - 96px))`,
          }}
          role="tooltip"
        >
          <p
            className="truncate font-mono text-[11px] font-semibold"
            style={{ color: tip.color }}
          >
            {truncate(hoveredNode.label, 30)}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-text-secondary">
            {truncate(hoveredNode.sublabel, 44)}
          </p>
          <p className="mt-1 text-[10px] text-text-muted">
            {hoveredNode.recent_events} events · {hoveredDegree} edges · click to inspect
          </p>
        </div>
      )}
    </div>
  );
}
