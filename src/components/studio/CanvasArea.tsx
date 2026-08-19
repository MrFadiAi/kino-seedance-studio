"use client";

import { useState } from "react";
import { Clapperboard, Film } from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { VideoCard } from "@/components/studio/VideoCard";
import { SequencePanel } from "@/components/studio/SequencePanel";

export function CanvasArea() {
  const workspace = useStudio(activeWorkspaceSelector);
  const selectedJobId = useStudio((s) => s.selectedJobId);
  const [sequencerOpen, setSequencerOpen] = useState(false);

  const jobs = workspace?.jobs ?? [];
  const hasJobs = jobs.length > 0;
  const completedCount = jobs.filter((j) => j.status === "completed" && j.videoUrl).length;

  return (
    <section className="vignette relative min-h-0 flex-1 overflow-y-auto bg-ink-950 p-4">
      {hasJobs && (
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSequencerOpen(true)}
            disabled={completedCount < 2}
            title={completedCount < 2 ? "Needs at least 2 completed takes" : "Stitch takes into one tour video"}
            className="flex items-center gap-1.5 rounded-md border border-ink-600 px-2.5 py-1.5 text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300 disabled:opacity-40"
          >
            <Film className="size-3.5" />
            Sequence
            {completedCount >= 2 && (
              <span className="tc text-safelight-500">{completedCount} takes</span>
            )}
          </button>
        </div>
      )}
      {hasJobs ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {jobs.map((job) => (
            <VideoCard key={job.id} job={job} selected={job.id === selectedJobId} />
          ))}
        </div>
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
          <div className="relative">
            <div className="flex size-20 items-center justify-center rounded-full border border-ink-600 bg-ink-900">
              <Clapperboard className="size-8 text-bone-600" strokeWidth={1.25} />
            </div>
            <span className="absolute -right-1 -top-1 size-3 rounded-full bg-safelight-500/80" />
          </div>
          <div className="max-w-sm space-y-2">
            <h2 className="font-display text-2xl italic text-bone-100">
              The canvas is blank.
            </h2>
            <p className="text-sm leading-relaxed text-bone-500">
              Brief the director in the chat — a scene, a product, a mood. Attach
              images for reference. Your videos develop here, frame by frame.
            </p>
            <p className="tc pt-2">aspect 16:9 · 4–30s · seedance 2.5</p>
          </div>
        </div>
      )}
      {sequencerOpen && <SequencePanel onClose={() => setSequencerOpen(false)} />}
    </section>
  );
}
