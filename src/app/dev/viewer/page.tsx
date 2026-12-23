"use client";

/**
 * Dev harness for the §E 3D viewer — NOT linked from the studio UI.
 * Renders PropertyViewer twice-sourced: the committed sculta sample GLB
 * (public/dev/sample-room.glb, generated with `npx -y sculta-3d eval --scene`)
 * and the primitive demo scene, with a visible toggle, an auto-rotate switch,
 * and a hotspot click log — so projection/occlusion/callback wiring can be
 * exercised without the /api/sculpt pipeline (F3) being live.
 */

import { useState } from "react";
import dynamic from "next/dynamic";
import type { PropertyViewerProps, ViewerHotspot } from "@/components/three/PropertyViewer";

const PropertyViewer = dynamic<PropertyViewerProps>(
  () => import("@/components/three/PropertyViewer"),
  { ssr: false, loading: () => <div className="h-full w-full bg-ink-900" /> },
);

// Room centers in model-space meters (y-up), matching the sample GLB the script
// authored: living x<0, bedroom x>0, wallHeight/2 = 1.3 — same contract /api/sculpt
// hotspots use, and the same coords the demo primitive scene is built around.
const SAMPLE_HOTSPOTS: ViewerHotspot[] = [
  { id: "room-living", label: "Living room", position: [-2, 1.3, 0] },
  { id: "room-bedroom", label: "Bedroom", position: [2, 1.3, 0] },
];

type Mode = "glb" | "demo";

export default function DevViewerPage() {
  const [mode, setMode] = useState<Mode>("glb");
  const [spin, setSpin] = useState(true);
  const [clicks, setClicks] = useState<string[]>([]);

  const logClick = (id: string) =>
    setClicks((prev) => [`${new Date().toLocaleTimeString()}  ${id}`, ...prev].slice(0, 6));

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-4 p-6 text-bone-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="tc text-bone-600">dev / property-viewer harness</p>
          <h1 className="mt-1 font-display text-display-sm text-bone-50">3D Viewer (§E)</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("glb")}
            className={
              mode === "glb"
                ? "rounded-pill border border-safelight-600 bg-ink-850 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-safelight-300"
                : "rounded-pill border border-ink-700 bg-ink-850 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-bone-500 hover:border-ink-600"
            }
          >
            Sample GLB
          </button>
          <button
            type="button"
            onClick={() => setMode("demo")}
            className={
              mode === "demo"
                ? "rounded-pill border border-safelight-600 bg-ink-850 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-safelight-300"
                : "rounded-pill border border-ink-700 bg-ink-850 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-bone-500 hover:border-ink-600"
            }
          >
            Demo primitives
          </button>
          <label className="ml-2 flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-bone-500">
            <input
              type="checkbox"
              checked={spin}
              onChange={(e) => setSpin(e.target.checked)}
              className="size-3.5 accent-safelight-500"
            />
            auto-rotate
          </label>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 lg:flex-row">
        {/* Explicit height, no flex-1 below lg: a flex-grown height under a min-h
            ancestor is indefinite for percentage resolution, so h-full inside
            PropertyViewer collapses. At lg (row) flex-1 governs width only. */}
        <div className="h-[480px] overflow-hidden rounded-panel border border-ink-700 shadow-elev-2 lg:h-[560px] lg:flex-1">
          <PropertyViewer
            glbUrl={mode === "glb" ? "/dev/sample-room.glb" : ""}
            autoRotate={spin}
            hotspots={SAMPLE_HOTSPOTS}
            onHotspotClick={logClick}
            demoMode={mode === "demo"}
            className="h-full"
          />
        </div>

        <aside className="flex w-full flex-col gap-3 lg:w-64">
          <div className="rounded-panel border border-ink-700 bg-ink-900 p-3">
            <p className="tc text-bone-600">hotspot clicks</p>
            {clicks.length === 0 ? (
              <p className="mt-2 text-xs text-bone-500">Tap a room chip in the viewer…</p>
            ) : (
              <ul className="mt-2 space-y-1 font-mono text-[11px] text-bone-300">
                {clicks.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-panel border border-ink-700 bg-ink-900 p-3 text-xs leading-relaxed text-bone-500">
            <p className="tc text-bone-600">provenance</p>
            <p className="mt-2">
              Sample GLB generated by <code className="text-bone-300">npx -y sculta-3d eval --scene</code>{" "}
              (sculta 0.4.7) from a 2-room pipe script — 8.3 × 6.3 m footprint, open top,
              door gap in the divider. Chips hide when the wall between chip and camera
              occludes the ray.
            </p>
            <p className="mt-2">
              Demo mode builds the same two rooms from three.js primitives — no GLB needed.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}
