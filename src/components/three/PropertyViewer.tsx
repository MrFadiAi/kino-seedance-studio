"use client";

/**
 * PropertyViewer — interactive stylized 3D dollhouse for sculta-generated GLBs (spec §E).
 *
 * Owns an explicit <canvas> (created imperatively so remounts never reuse a lost WebGL
 * context) rendered by a THREE.WebGLRenderer — raw camera/canvas access is deliberate:
 * phase 2 records camera-path walkthroughs via `renderer.domElement.captureStream()`.
 *
 * IMPORT PATTERN (required — keeps ~150 KB gz of three.js out of the initial bundle):
 * three.js is code-split behind this module, so parents MUST load it via next/dynamic
 * from a CLIENT component (Next 16 rejects `ssr: false` in Server Components):
 *
 *   "use client";
 *   import dynamic from "next/dynamic";
 *   const PropertyViewer = dynamic(
 *     () => import("@/components/three/PropertyViewer"),
 *     { ssr: false },
 *   );
 *
 * This module has no default export side effects beyond the component itself; the
 * dynamic entry above is the only supported load path.
 */

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export interface ViewerHotspot {
  id: string;
  label: string;
  /** Model-space meters (y-up), exactly as returned by /api/sculpt — pre-normalization. */
  position: [number, number, number];
}

export interface PropertyViewerProps {
  /** GLB url — typically `/api/sculpt/asset?file=<model3dId>/room.glb`. */
  glbUrl: string;
  /** Slow orbit turntable. Default true; stops permanently on first canvas pointer-down. */
  autoRotate?: boolean;
  /** Room-center markers projected from model space to screen space every frame. */
  hotspots?: ViewerHotspot[];
  onHotspotClick?: (id: string) => void;
  /** Dev harness: render a two-room primitive scene instead of loading `glbUrl`. */
  demoMode?: boolean;
  className?: string;
}

type Status = "idle" | "loading" | "ready" | "error";

// Normalization target: the model's largest dimension is scaled to this (scene units).
const TARGET_SIZE = 2;
// Occlusion epsilon in normalized units — hotspot points sit at room centers, slightly
// inside geometry-facing rays; without it, chips flicker on coplanar hits.
const OCCLUSION_EPS = 0.03;
// NDC margin before a chip is treated as off-screen (small, so edge chips don't pop).
const NDC_MARGIN = 1.05;

/** Deep-dispose a subtree: geometries, materials, and any texture-valued material props. */
function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}

/** Center `model` at the origin and normalize scale so max dimension == TARGET_SIZE. */
function normalizeModel(model: THREE.Object3D): void {
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(maxDim) || maxDim <= 0) return;
  const s = TARGET_SIZE / maxDim;
  model.scale.setScalar(s);
  model.position.set(-center.x * s, -center.y * s, -center.z * s);
  model.updateMatrixWorld(true);
}

/**
 * Two-room demo apartment in raw meters (8 × 2.6 × 6), run through the same
 * normalization path as real GLBs so the harness exercises identical math.
 */
function buildDemoScene(): THREE.Group {
  const group = new THREE.Group();
  const mat = (color: number, roughness = 0.92) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
  const floorMat = mat(0x6b5f4e);
  const wallMat = mat(0x9a8d76);
  const fabricMat = mat(0x7a6a55);
  const accentMat = mat(0xd97e06, 0.8);
  const rugMat = mat(0x3f3226);

  const addBox = (
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    material: THREE.MeshStandardMaterial,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  };

  // Floor slab (8 × 6 footprint, walls h=2.6, thickness 0.15)
  addBox(8.3, 0.12, 6.3, 0, -0.06, 0, floorMat);
  addBox(8.3, 2.6, 0.15, 0, 1.3, -3.075, wallMat); // back
  addBox(8.3, 2.6, 0.15, 0, 1.3, 3.075, wallMat); // front
  addBox(0.15, 2.6, 6.3, -4.075, 1.3, 0, wallMat); // left
  addBox(0.15, 2.6, 6.3, 4.075, 1.3, 0, wallMat); // right
  // Divider at x=0 with a doorway gap (z ∈ [-0.55, 0.55])
  addBox(0.15, 2.6, 2.45, 0, 1.3, -1.775, wallMat);
  addBox(0.15, 2.6, 2.45, 0, 1.3, 1.775, wallMat);
  addBox(0.15, 0.7, 1.1, 0, 2.25, 0, wallMat); // door header

  // Living room (x < 0)
  addBox(2.6, 0.02, 1.9, -2.5, 0.01, 0.1, rugMat);
  addBox(2.2, 0.75, 0.9, -2.6, 0.375, -1.8, fabricMat);
  addBox(2.2, 0.55, 0.25, -2.6, 1.0, -2.28, fabricMat);
  addBox(1.0, 0.35, 0.6, -2.4, 0.175, 0.3, fabricMat);

  // Bedroom (x > 0)
  addBox(2.2, 0.02, 2.4, 2.4, 0.01, -1.5, rugMat);
  addBox(1.7, 0.55, 2.1, 2.6, 0.275, -1.4, fabricMat);
  addBox(1.7, 0.5, 0.25, 2.6, 0.8, -2.55, fabricMat);
  addBox(0.45, 0.5, 0.45, 3.6, 0.25, -0.3, accentMat);
  addBox(0.6, 2.2, 1.4, 0.8, 1.1, 2.2, fabricMat);

  return group;
}

/** Small hook: coarse pointer OR narrow viewport → mobile fallback (spec §E). */
function useCoarseViewport(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse), (max-width: 767px)");
    const onChange = () => setCoarse(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return coarse;
}

export default function PropertyViewer({
  glbUrl,
  autoRotate = true,
  hotspots = [],
  onHotspotClick,
  demoMode = false,
  className = "",
}: PropertyViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const modelRef = useRef<THREE.Object3D | null>(null);
  const rafRef = useRef<number>(0);
  const interactedRef = useRef(false);
  const hotspotsRef = useRef<ViewerHotspot[]>(hotspots);
  const hotspotElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const autoRotateRef = useRef(autoRotate);
  const [status, setStatus] = useState<Status>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [engineTick, setEngineTick] = useState(0); // bumps when the engine is (re)built
  const coarse = useCoarseViewport();

  useEffect(() => {
    hotspotsRef.current = hotspots;
  }, [hotspots]);
  useEffect(() => {
    autoRotateRef.current = autoRotate;
    // Re-apply to a live engine so runtime toggles take effect immediately
    // (the engine effect only applies at build + reduced-motion change).
    const engine = engineRef.current;
    if (engine) {
      engine.controls.autoRotate =
        autoRotate &&
        !interactedRef.current &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
  }, [autoRotate]);

  // ---------------------------------------------------------------------------
  // Engine lifecycle: renderer / scene / camera / controls / RAF / observers.
  // Deliberately torn down and rebuilt whenever the fallback gate flips, and on
  // unmount. The canvas is created here (not in JSX) so a React StrictMode
  // remount never re-uses a disposed WebGL context.
  // ---------------------------------------------------------------------------
  const engineActive = !coarse;
  useEffect(() => {
    if (!engineActive) return;
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block h-full w-full";
    canvas.style.touchAction = "none";
    canvas.setAttribute("aria-hidden", "true");
    container.appendChild(canvas);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setStatus("error");
      setStatusMessage("WebGL is not available in this browser");
      canvas.remove();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0); // transparent — container carries ink-950
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(1.7, 1.9, 2.1); // ¾ dollhouse angle; refit per model load

    // Warm matte-flattering light: hemisphere base + warm key + cool fill.
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x141009, 1.0);
    const key = new THREE.DirectionalLight(0xffe3b8, 1.5);
    key.position.set(4, 6, 3);
    const fill = new THREE.DirectionalLight(0x9fb4d4, 0.45);
    fill.position.set(-5, 3, -4);
    scene.add(hemi, key, fill);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // Dollhouse clamps (normalized units — model max dim is always TARGET_SIZE).
    controls.minDistance = 1.1;
    controls.maxDistance = 5.5;
    controls.minPolarAngle = 0.35; // never dead top-down
    controls.maxPolarAngle = 1.45; // never below the floor plane
    controls.autoRotateSpeed = 0.7;

    const applyAutoRotate = () => {
      controls.autoRotate =
        autoRotateRef.current && !interactedRef.current && !reducedMotion.matches;
    };
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.addEventListener("change", applyAutoRotate);
    applyAutoRotate();

    // First pointer-down on the canvas kills the turntable permanently (spec §E).
    const stopRotation = () => {
      interactedRef.current = true;
      controls.autoRotate = false;
    };
    canvas.addEventListener("pointerdown", stopRotation, { once: true });

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const raycaster = new THREE.Raycaster();
    const worldPos = new THREE.Vector3();
    const rayDir = new THREE.Vector3();

    /** Per-frame chip placement: model-space → world → NDC → container px. */
    const updateHotspots = () => {
      const model = modelRef.current;
      const w = container.clientWidth;
      const h = container.clientHeight;
      for (const hs of hotspotsRef.current) {
        const el = hotspotElsRef.current.get(hs.id);
        if (!el) continue;
        if (!model || w === 0 || h === 0) {
          el.style.visibility = "hidden";
          continue;
        }
        worldPos.set(hs.position[0], hs.position[1], hs.position[2]);
        worldPos.applyMatrix4(model.matrixWorld); // same center+scale as the model

        // Occlusion: anything hit strictly in front of the hotspot hides the chip.
        // rayDir is a separate vector — worldPos must stay the world point for the
        // projection below (sub() would mutate it into a direction).
        const distance = worldPos.distanceTo(camera.position);
        raycaster.set(camera.position, rayDir.copy(worldPos).sub(camera.position).normalize());
        raycaster.far = Math.max(distance - OCCLUSION_EPS, 0.01);
        const occluded = raycaster.intersectObject(model, true).length > 0;

        worldPos.project(camera); // note: mutates worldPos into NDC
        const offScreen =
          worldPos.z > 1 ||
          worldPos.z < -1 ||
          Math.abs(worldPos.x) > NDC_MARGIN ||
          Math.abs(worldPos.y) > NDC_MARGIN;

        if (occluded || offScreen) {
          el.style.visibility = "hidden";
          continue;
        }
        const px = Math.min(Math.max((worldPos.x * 0.5 + 0.5) * w, 28), Math.max(w - 28, 28));
        const py = Math.min(Math.max((-worldPos.y * 0.5 + 0.5) * h, 18), Math.max(h - 18, 18));
        el.style.visibility = "visible";
        el.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
      }
    };

    const tick = () => {
      rafRef.current = requestAnimationFrame(tick);
      controls.update();
      updateHotspots();
      renderer.render(scene, camera);
    };
    tick();

    const engine = { renderer, scene, camera, controls, canvas };
    engineRef.current = engine;
    setEngineTick((t) => t + 1); // model effect re-runs against the fresh engine

    return () => {
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
      reducedMotion.removeEventListener("change", applyAutoRotate);
      canvas.removeEventListener("pointerdown", stopRotation);
      controls.dispose();
      if (modelRef.current) {
        scene.remove(modelRef.current);
        disposeObject3D(modelRef.current);
        modelRef.current = null;
      }
      hemi.dispose();
      key.dispose();
      fill.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      engineRef.current = null;
    };
  }, [engineActive]);

  // ---------------------------------------------------------------------------
  // Model lifecycle: GLB load or demo build, normalize, dollhouse camera fit.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!engineActive) return;
    const engine = engineRef.current;
    if (!engine) return;
    const { scene, camera, controls } = engine;

    let cancelled = false;
    const swapIn = (model: THREE.Object3D) => {
      if (cancelled) {
        disposeObject3D(model);
        return;
      }
      if (modelRef.current) {
        scene.remove(modelRef.current);
        disposeObject3D(modelRef.current);
      }
      normalizeModel(model);
      scene.add(model);
      modelRef.current = model;
      // Dollhouse fit: fixed ¾ angle at normalized scale (max dim == TARGET_SIZE).
      camera.position.set(1.7, 1.9, 2.1);
      controls.target.set(0, 0, 0);
      controls.update();
      setStatus("ready");
      setStatusMessage("");
    };

    if (demoMode) {
      swapIn(buildDemoScene());
    } else if (glbUrl) {
      setStatus("loading");
      setStatusMessage("");
      const loader = new GLTFLoader();
      loader.load(
        glbUrl,
        (gltf) => swapIn(gltf.scene),
        undefined,
        (err) => {
          if (cancelled) return;
          setStatus("error");
          setStatusMessage(
            err instanceof Error ? `Model failed to load: ${err.message}` : "Model failed to load",
          );
        },
      );
    } else {
      setStatus("idle");
    }

    return () => {
      cancelled = true;
    };
  }, [glbUrl, demoMode, engineActive, engineTick]);

  if (coarse) {
    // Mobile fallback (spec §E): darkroom note card. The tappable PNG-grid fallback
    // lives in the canvas integration layer, not here.
    return (
      <div className={`flex h-full w-full items-center justify-center p-6 ${className}`}>
        <div className="max-w-sm rounded-panel border border-ink-700 bg-ink-900 p-5 text-center shadow-elev-2">
          <p className="text-sm font-medium text-bone-300">Interactive 3D needs a larger screen</p>
          <p className="mt-1.5 text-xs leading-relaxed text-bone-500">
            The stylized dollhouse floorplan is a desktop experience — open KINO on a wider
            window to orbit the model and tap room hotspots. Room renders stay available below.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden bg-ink-950 ${className}`}
      aria-label="Interactive 3D property model"
    >
      {status === "ready" &&
        hotspots.map((hs) => (
          <button
            key={hs.id}
            ref={(el) => {
              if (el) hotspotElsRef.current.set(hs.id, el);
              else hotspotElsRef.current.delete(hs.id);
            }}
            type="button"
            onClick={() => onHotspotClick?.(hs.id)}
            className="absolute top-0 left-0 flex items-center gap-1.5 rounded-pill border border-safelight-600/50 bg-ink-950/85 py-0.5 pr-2 pl-1.5 font-mono text-[10px] tracking-[0.1em] text-bone-100 uppercase shadow-elev-2 backdrop-blur-sm transition-colors hover:border-safelight-400 hover:text-safelight-300 will-change-transform"
            style={{ transform: "translate3d(-9999px, -9999px, 0)", visibility: "hidden" }}
          >
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-safelight-400" />
            {hs.label}
          </button>
        ))}

      {status === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="tc animate-soft-pulse text-bone-500">loading model…</span>
        </div>
      )}
      {status === "error" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <span className="tc text-center text-rec-400">{statusMessage}</span>
        </div>
      )}
      {status === "ready" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
          <span className="tc text-bone-600">drag to orbit · scroll to zoom</span>
        </div>
      )}
    </div>
  );
}
