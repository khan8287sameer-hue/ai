"use client";

/**
 * Lazy-loaded Three.js globe for the Dashboard Command Centre.
 *
 * - Renders only while visible and not paused / reduced-motion (on-demand
 *   rendering; no continuous loop otherwise).
 * - Single WebGL context, DPR capped at 1.5, simple basic materials.
 * - Land outlines come from the bundled Natural Earth 110m dataset.
 * - Only verified events passed in `events` are drawn as markers. No demo data.
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { feature } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import landTopo from "world-atlas/land-110m.json";
import type { ThreatEvent } from "@/lib/visualizations";

const DEG = Math.PI / 180;

const SEVERITY_COLORS: Record<string, number> = {
  low: 0x22e4ff,
  medium: 0xffb020,
  high: 0xff7a45,
  critical: 0xff4f6d,
};

function toVec(lon: number, lat: number, radius: number): THREE.Vector3 {
  const phi = (90 - lat) * DEG;
  const theta = (lon + 180) * DEG;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

let cachedLandSegments: Float32Array | null = null;

function getLandSegments(): Float32Array {
  if (cachedLandSegments) return cachedLandSegments;
  const segments: number[] = [];
  try {
    const topo = landTopo as unknown as Topology;
    const collection = topo.objects.land as GeometryCollection;
    const land = feature(topo, collection) as unknown as
      | FeatureCollection<Geometry>
      | Feature<Geometry>;
    const radius = 1.006;
    const features: Feature<Geometry>[] =
      land.type === "FeatureCollection" ? land.features : [land];
    for (const item of features) {
      const geom = item.geometry;
      if (!geom) continue;
      const polygons: number[][][][] =
        geom.type === "Polygon"
          ? [geom.coordinates as number[][][]]
          : geom.type === "MultiPolygon"
            ? (geom.coordinates as number[][][][])
            : [];
      for (const polygon of polygons) {
        for (const ring of polygon) {
          for (let i = 0; i < ring.length - 1; i++) {
            const a = ring[i];
            const b = ring[i + 1];
            if (!a || !b) continue;
            const va = toVec(a[0], a[1], radius);
            const vb = toVec(b[0], b[1], radius);
            segments.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
          }
        }
      }
    }
  } catch {
    // Leave land empty if dataset parsing fails.
  }
  cachedLandSegments = new Float32Array(segments);
  return cachedLandSegments;
}

function buildGraticuleSegments(): Float32Array {
  const seg: number[] = [];
  const r = 1.002;
  const push = (lon1: number, lat1: number, lon2: number, lat2: number) => {
    const a = toVec(lon1, lat1, r);
    const b = toVec(lon2, lat2, r);
    seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
  };
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let lon = -180; lon < 180; lon += 6) push(lon, lat, lon + 6, lat);
  }
  for (let lon = -180; lon < 180; lon += 30) {
    for (let lat = -84; lat < 84; lat += 6) push(lon, lat, lon, lat + 6);
  }
  return new Float32Array(seg);
}

function buildStars(): Float32Array {
  const out: number[] = [];
  let seed = 20261228;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 170; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const radius = 5.2 + rand() * 3.6;
    out.push(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.cos(phi),
      radius * Math.sin(phi) * Math.sin(theta)
    );
  }
  return new Float32Array(out);
}

export interface GlobeSceneProps {
  events: ThreatEvent[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  paused: boolean;
  reducedMotion: boolean;
  inView: boolean;
  zoomLevel: number;
}

export default function GlobeScene({
  events,
  selectedId,
  onSelect,
  paused,
  reducedMotion,
  inView,
  zoomLevel,
}: GlobeSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelect);
  const stateRef = useRef({ paused, reducedMotion, inView, zoomLevel, selectedId });
  const eventsRef = useRef(events);
  const apiRef = useRef<{
    setEvents: (events: ThreatEvent[]) => void;
    setSelected: (id: string | null) => void;
    setZoom: (level: number) => void;
    setMotion: () => void;
  } | null>(null);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    stateRef.current.paused = paused;
    stateRef.current.reducedMotion = reducedMotion;
    stateRef.current.inView = inView;
    apiRef.current?.setMotion();
  }, [paused, reducedMotion, inView]);

  useEffect(() => {
    stateRef.current.selectedId = selectedId;
    apiRef.current?.setSelected(selectedId);
  }, [selectedId]);

  useEffect(() => {
    stateRef.current.zoomLevel = zoomLevel;
    apiRef.current?.setZoom(zoomLevel);
  }, [zoomLevel]);

  useEffect(() => {
    eventsRef.current = events;
    apiRef.current?.setEvents(events);
  }, [events]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x04070c, 0);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.cursor = "grab";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    const baseCameraZ = 3.25;
    camera.position.set(0, 0.15, baseCameraZ);
    camera.lookAt(0, 0, 0);

    const disposables: Array<{ dispose: () => void }> = [];

    // Stars (static, real positions generated once).
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(buildStars(), 3));
    const starMat = new THREE.PointsMaterial({
      color: 0x9fd8ff,
      size: 0.028,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));
    disposables.push(starGeo, starMat);

    const globe = new THREE.Group();
    scene.add(globe);

    // Opaque dark sphere for depth occlusion + subtle rim.
    const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0x050d18 });
    globe.add(new THREE.Mesh(sphereGeo, sphereMat));
    disposables.push(sphereGeo, sphereMat);

    // Atmosphere halo (backside additive sphere).
    const haloGeo = new THREE.SphereGeometry(1.13, 32, 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x1478c8,
      transparent: true,
      opacity: 0.16,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    globe.add(new THREE.Mesh(haloGeo, haloMat));
    disposables.push(haloGeo, haloMat);

    // Ocean sheen ring (front-facing rim glow).
    const rimGeo = new THREE.SphereGeometry(1.012, 48, 32);
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0x0c3a66,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    globe.add(new THREE.Mesh(rimGeo, rimMat));
    disposables.push(rimGeo, rimMat);

    // Graticule.
    const gratGeo = new THREE.BufferGeometry();
    gratGeo.setAttribute("position", new THREE.BufferAttribute(buildGraticuleSegments(), 3));
    const gratMat = new THREE.LineBasicMaterial({
      color: 0x2a7fb8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    globe.add(new THREE.LineSegments(gratGeo, gratMat));
    disposables.push(gratGeo, gratMat);

    // Land outlines.
    const landGeo = new THREE.BufferGeometry();
    landGeo.setAttribute("position", new THREE.BufferAttribute(getLandSegments(), 3));
    const landMat = new THREE.LineBasicMaterial({
      color: 0x37e6ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    globe.add(new THREE.LineSegments(landGeo, landMat));
    disposables.push(landGeo, landMat);

    // Markers group (rebuilt when verified events change).
    const markerGroup = new THREE.Group();
    globe.add(markerGroup);
    let markerMeshes: THREE.Mesh[] = [];
    const markerMaterials: THREE.MeshBasicMaterial[] = [];
    const markerGlowMats: THREE.SpriteMaterial[] = [];
    const markerGlowTextures: THREE.Texture[] = [];

    const clearMarkers = () => {
      for (const child of [...markerGroup.children]) markerGroup.remove(child);
      for (const mesh of markerMeshes) mesh.geometry.dispose();
      for (const mat of markerMaterials) mat.dispose();
      for (const mat of markerGlowMats) mat.dispose();
      for (const tex of markerGlowTextures) tex.dispose();
      markerMeshes = [];
      markerMaterials.length = 0;
      markerGlowMats.length = 0;
      markerGlowTextures.length = 0;
    };

    const glowTexture = (() => {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext("2d");
      if (ctx) {
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, "rgba(255,255,255,0.95)");
        g.addColorStop(0.25, "rgba(255,255,255,0.55)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      disposables.push(tex);
      return tex;
    })();

    const markerGeometry = new THREE.SphereGeometry(0.023, 10, 10);
    disposables.push(markerGeometry);

    const buildMarkers = (list: ThreatEvent[]) => {
      clearMarkers();
      for (const ev of list) {
        if (ev.demo) continue;
        const p = ev.source;
        if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
        if (p.lat < -90 || p.lat > 90 || p.lon < -180 || p.lon > 180) continue;
        const color = SEVERITY_COLORS[ev.severity] ?? 0x22e4ff;
        const pos = toVec(p.lat, p.lon, 0);
        pos.setLength(1.03);

        const group = new THREE.Group();
        group.position.copy(pos);
        group.userData.eventId = ev.id;

        const mat = new THREE.MeshBasicMaterial({ color });
        const mesh = new THREE.Mesh(markerGeometry, mat);
        mesh.userData.eventId = ev.id;
        group.add(mesh);
        markerMeshes.push(mesh);
        markerMaterials.push(mat);

        const glowMat = new THREE.SpriteMaterial({
          map: glowTexture,
          color,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const glow = new THREE.Sprite(glowMat);
        glow.scale.setScalar(0.16);
        group.add(glow);
        markerGlowMats.push(glowMat);

        // Optional real target arc (great-circle-ish curve above surface).
        if (ev.target) {
          const t = toVec(ev.target.lat, ev.target.lon, 1.03);
          const mid = pos.clone().add(t).multiplyScalar(0.5);
          const dist = pos.distanceTo(t);
          mid.setLength(1.03 + Math.min(0.55, dist * 0.36));
          const curve = new THREE.QuadraticBezierCurve3(pos, mid, t);
          const pts = curve.getPoints(28).map((v) => v.clone().setLength(Math.max(1.015, v.length())));
          const arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
          const arcMat = new THREE.LineBasicMaterial({
            color,
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
          });
          const line = new THREE.Line(arcGeo, arcMat);
          globe.add(line);
          group.userData.arc = line;
          disposables.push(arcGeo, arcMat);
        }
        markerGroup.add(group);
      }
      applySelection(stateRef.current.selectedId);
    };

    const applySelection = (selected: string | null) => {
      for (const child of markerGroup.children) {
        const id = String(child.userData.eventId ?? "");
        const isSelected = selected === id;
        const dimmed = selected !== null && !isSelected;
        child.scale.setScalar(isSelected ? 1.75 : 1);
        const glow = child.children[1] as THREE.Sprite | undefined;
        if (glow && glow.material instanceof THREE.SpriteMaterial) {
          glow.material.opacity = dimmed ? 0.18 : isSelected ? 1 : 0.62;
        }
        const mesh = child.children[0];
        if (mesh && mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshBasicMaterial) {
          mesh.material.opacity = dimmed ? 0.35 : 1;
          mesh.material.transparent = dimmed;
        }
      }
    };

    // --- Interaction / render loop state --------------------------------
    const rot = { x: 0.18, y: -1.25 };
    let cameraZ = baseCameraZ * stateRef.current.zoomLevel;
    let dragging = false;
    let dragMoved = 0;
    let lastX = 0;
    let lastY = 0;
    let dirty = true;
    let raf = 0;
    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();

    const applyCamera = () => {
      camera.position.z = cameraZ;
      camera.lookAt(0, 0, 0);
    };

    const renderFrame = () => {
      globe.rotation.x = rot.x;
      globe.rotation.y = rot.y;
      renderer.render(scene, camera);
    };

    const schedule = () => {
      if (disposed || raf !== 0) return;
      raf = requestAnimationFrame(tick);
    };

    const tick = () => {
      raf = 0;
      if (disposed) return;
      const s = stateRef.current;
      const spin = !s.paused && !s.reducedMotion && s.inView && !dragging;
      if (spin) {
        rot.y += 0.0021;
        dirty = true;
      }
      if (dirty) {
        dirty = false;
        renderFrame();
      }
      if (spin || dragging) schedule();
    };

    const requestRender = () => {
      dirty = true;
      schedule();
    };

    const pickMarker = (clientX: number, clientY: number): string | null => {
      if (markerMeshes.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(markerMeshes, false);
      for (const hit of hits) {
        // Ignore markers hidden on the far side of the globe.
        if (hit.point.clone().applyMatrix4(globe.matrixWorld.clone().invert()).length() < 1) continue;
        const facing = hit.point.clone().normalize().dot(camera.position.clone().normalize());
        if (facing <= 0.08) continue;
        return String(hit.object.userData.eventId ?? "");
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      dragMoved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.style.cursor = "grabbing";
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      schedule();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) {
        const hit = pickMarker(e.clientX, e.clientY);
        renderer.domElement.style.cursor = hit ? "pointer" : "grab";
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      dragMoved += Math.abs(dx) + Math.abs(dy);
      rot.y += dx * 0.0062;
      rot.x = Math.max(-1.15, Math.min(1.15, rot.x + dy * 0.0052));
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      renderer.domElement.style.cursor = "grab";
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (dragMoved < 6) {
        const hit = pickMarker(e.clientX, e.clientY);
        onSelectRef.current(hit);
      }
      schedule();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraZ = Math.max(baseCameraZ * 0.56, Math.min(baseCameraZ * 1.75, cameraZ + e.deltaY * 0.0016));
      applyCamera();
      requestRender();
    };

    const onVisibility = () => {
      if (!document.hidden) requestRender();
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("visibilitychange", onVisibility);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(container);
    resize();

    apiRef.current = {
      setEvents: (list) => {
        buildMarkers(list);
        requestRender();
      },
      setSelected: (id) => {
        applySelection(id);
        requestRender();
      },
      setZoom: (level) => {
        cameraZ = baseCameraZ * Math.max(0.55, Math.min(1.8, level));
        applyCamera();
        requestRender();
      },
      setMotion: () => {
        requestRender();
      },
    };

    buildMarkers(eventsRef.current);
    applyCamera();
    renderFrame();
    schedule();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      apiRef.current = null;
      observer?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
      clearMarkers();
      for (const item of disposables) item.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid="globe-scene-3d"
      className="absolute inset-0 h-full w-full"
    />
  );
}
