"use client";

import { useState } from "react";
import { Clapperboard, Film, ImagePlus, Map, Receipt } from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { VideoCard } from "@/components/studio/VideoCard";
import { SequencePanel } from "@/components/studio/SequencePanel";
import { PropertyIntake } from "@/components/studio/PropertyIntake";
import { TourPanel } from "@/components/tour/TourPanel";
import { formatUsd } from "@/lib/utils";

/** Empty-state lineup — resolution tiers, ESR upscale, and the model behind it all. */
const SPEC_CHIPS: Array<{ label: string; accent?: boolean }> = [
  { label: "480p Draft" },
  { label: "720p HD" },
  { label: "4K ESR" },
  { label: "Seedance 2.6", accent: true },
];

export function CanvasArea() {
  const workspace = useStudio(activeWorkspaceSelector);
  const selectedJobId = useStudio((s) => s.selectedJobId);
  const [sequencerOpen, setSequencerOpen] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const jobs = workspace?.jobs ?? [];
  const hasJobs = jobs.length > 0;
  const roomCount = workspace?.rooms.length ?? 0;
  const hasTour = (workspace?.tour?.shots.length ?? 0) > 0;
  const completedCount = jobs.filter((j) => j.status === "completed" && j.videoUrl).length;
  const totalCost = jobs.reduce((sum, j) => sum + (j.costUsd ?? 0), 0);
  const hasAnyCost = jobs.some((j) => j.costUsd !== undefined);

  return (
    <section className="vignette relative min-h-0 flex-1 overflow-y-auto bg-ink-950 p-5">
      {(hasJobs || hasTour) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {hasJobs && (
              <>
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-bone-500">
                  {jobs.length} {jobs.length === 1 ? "take" : "takes"}
                </span>
                {hasAnyCost && (
                  <span
                    className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900/90 px-2 py-0.5 font-mono text-[11px] tabular-nums text-safelight-300"
                    title="Total Atlas Cloud spend across takes in this workspace"
                  >
                    <Receipt className="size-3 opacity-80" />
                    Spent {formatUsd(totalCost)}
                  </span>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasTour && (
              <button
                type="button"
                onClick={() => setTourOpen(true)}
                title="Tour assembly: reorder shots, watch live status, export the tour"
                className="flex items-center gap-1.5 rounded-lg border border-safelight-500/50 bg-safelight-500/10 px-3 py-1.5 text-xs font-medium text-safelight-300 transition-colors hover:border-safelight-500/80 hover:bg-safelight-500/15"
              >
                <Map className="size-3.5" />
                Tour
              </button>
            )}
            <button
              type="button"
              onClick={() => setSequencerOpen(true)}
              disabled={completedCount < 2}
              title={
                completedCount < 2
                  ? "Needs at least 2 completed takes"
                  : "Stitch takes into one video"
              }
              className="flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-900 px-3 py-1.5 text-xs font-medium text-bone-200 transition-colors hover:border-safelight-500/70 hover:text-safelight-300 disabled:opacity-40"
            >
              <Film className="size-3.5 text-safelight-400" />
              Stitch Sequence
              {completedCount >= 2 && (
                <span className="rounded bg-safelight-500/15 px-1.5 py-0.5 font-mono text-[10px] text-safelight-300">
                  {completedCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {hasJobs ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {jobs.map((job, index) => (
            <div
              key={job.id}
              className="animate-fade-up motion-reduce:animate-none"
              style={{ animationDelay: `${Math.min(index, 11) * 45}ms` }}
            >
              <VideoCard job={job} selected={job.id === selectedJobId} />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex h-full min-h-[420px] animate-fade-up flex-col items-center justify-center gap-6 px-6 py-16 text-center motion-reduce:animate-none">
          <div className="relative">
            {/* Amber safelight bloom behind the chip */}
            <div
              aria-hidden="true"
              className="absolute -inset-5 rounded-[2rem] bg-safelight-500/10 blur-2xl"
            />
            <div className="relative flex size-20 items-center justify-center rounded-2xl border border-safelight-500/30 bg-gradient-to-b from-safelight-500/15 via-ink-900 to-ink-950 shadow-[0_0_44px_-8px_var(--color-safelight-500),inset_0_1px_0_0_rgba(255,210,138,0.12)]">
              <Clapperboard className="size-8 text-safelight-400" strokeWidth={1.3} />
            </div>
            <span className="absolute -right-1 -top-1 size-3 rounded-full bg-safelight-500 shadow-[0_0_12px_var(--color-safelight-500)]" />
          </div>
          <div className="max-w-md space-y-2.5">
            <h2 className="font-display text-3xl italic tracking-tight text-bone-50">
              Your screening canvas
            </h2>
            <p className="text-sm leading-relaxed text-bone-400">
              Drop room photos or describe a scene on the left. Pick a model, length,
              and quality to see the exact price before generating.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {SPEC_CHIPS.map(({ label, accent }) => (
              <span
                key={label}
                className={
                  accent
                    ? "rounded-md border border-safelight-500/30 bg-safelight-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-safelight-300"
                    : "rounded-md border border-ink-700 bg-ink-900/80 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-bone-500"
                }
              >
                {label}
              </span>
            ))}
          </div>
          {/* Empty canvas AND no rooms yet → offer the property intake */}
          {roomCount === 0 && (
            <button
              type="button"
              onClick={() => setIntakeOpen(true)}
              className="group mt-1 flex items-center gap-2.5 rounded-xl border border-ink-700/90 bg-ink-850/70 px-4 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-safelight-500/50 hover:bg-ink-800 hover:shadow-[0_10px_24px_-14px_rgba(0,0,0,0.9),0_0_0_1px_rgba(245,158,27,0.12)] active:translate-y-0 active:scale-[0.98]"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-ink-700 bg-ink-800 text-bone-400 transition-colors duration-200 group-hover:border-safelight-500/40 group-hover:bg-safelight-500/10 group-hover:text-safelight-300">
                <ImagePlus className="size-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-bone-100 transition-colors group-hover:text-safelight-300">
                  List a property
                </span>
                <span className="mt-0.5 block text-[11.5px] text-bone-500">
                  Drop room photos, label rooms, then plan the tour
                </span>
              </span>
            </button>
          )}
        </div>
      )}

      {sequencerOpen && <SequencePanel onClose={() => setSequencerOpen(false)} />}
      {intakeOpen && <PropertyIntake onDone={() => setIntakeOpen(false)} />}
      {tourOpen && <TourPanel onClose={() => setTourOpen(false)} />}
    </section>
  );
}
