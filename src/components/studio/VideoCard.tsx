"use client";

import { useRef } from "react";
import { AlertTriangle, RotateCcw, Trash2 } from "lucide-react";
import { useStudio } from "@/lib/store";
import { retryJob } from "@/lib/jobs";
import { cn, readTimeAgo } from "@/lib/utils";
import type { VideoJob } from "@/lib/types";

const ROUTE_LABELS: Record<string, string> = {
  "text-to-video": "T2V",
  "image-to-video": "I2V",
  "first-last-frame": "FLF",
  "omni-reference": "OMNI",
  "video-edit": "EDIT",
  "video-extend": "EXT",
};

export function VideoCard({ job, selected }: { job: VideoJob; selected: boolean }) {
  const selectJob = useStudio((s) => s.selectJob);
  const removeJob = useStudio((s) => s.removeJob);
  const videoRef = useRef<HTMLVideoElement>(null);

  const busy = job.status === "queued" || job.status === "rendering";

  return (
    <article
      className={cn(
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-ink-900 transition-all",
        selected
          ? "border-safelight-500 shadow-[0_0_0_1px_var(--color-safelight-600),0_8px_30px_-12px_var(--color-safelight-950)]"
          : "border-ink-700 hover:border-ink-600",
      )}
      onClick={() => selectJob(job.id)}
    >
      {/* Frame area */}
      <div
        className={cn(
          "relative flex items-center justify-center overflow-hidden bg-ink-950",
          job.params.aspectRatio === "9:16" || job.params.aspectRatio === "3:4"
            ? "aspect-[3/4]"
            : job.params.aspectRatio === "1:1"
              ? "aspect-square"
              : "aspect-video",
        )}
      >
        {job.status === "completed" && job.videoUrl ? (
          <video
            ref={videoRef}
            src={job.videoUrl}
            poster={job.posterUrl}
            muted
            loop
            playsInline
            preload="metadata"
            className="size-full object-cover"
            onMouseEnter={() => void videoRef.current?.play().catch(() => {})}
            onMouseLeave={() => {
              videoRef.current?.pause();
              if (videoRef.current) videoRef.current.currentTime = 0;
            }}
          />
        ) : busy ? (
          <div className="flex flex-col items-center gap-3">
            <div className="relative size-10">
              <div className="absolute inset-0 rounded-full border-2 border-ink-600" />
              <div className="absolute inset-0 animate-leader rounded-full border-2 border-transparent border-t-safelight-400" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
              </div>
            </div>
            <span className="tc text-safelight-400">
              {job.status === "queued" ? "in the queue" : "developing"}
            </span>
          </div>
        ) : job.status === "failed" ? (
          <div className="flex flex-col items-center gap-2 px-4 text-center">
            <AlertTriangle className="size-6 text-rec-400" strokeWidth={1.5} />
            <span className="text-xs leading-snug text-rec-400">
              {job.error ?? "Generation failed."}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void retryJob(job);
              }}
              className="mt-1 flex items-center gap-1 rounded border border-ink-600 px-2 py-1 text-xs text-bone-300 hover:border-safelight-600 hover:text-safelight-300"
            >
              <RotateCcw className="size-3" /> Retry
            </button>
          </div>
        ) : (
          <div className="tc">submitting…</div>
        )}

        {job.status === "completed" && (
          <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5 rounded bg-ink-950/70 px-1.5 py-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            <span className="size-1.5 rounded-full bg-rec-500" />
            <span className="tc text-bone-300">hover to play</span>
          </div>
        )}
      </div>

      {/* Slate */}
      <div className="flex items-start justify-between gap-2 px-2.5 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs text-bone-300">
            {job.prompt.slice(0, 90) || "Untitled"}
          </p>
          <div className="tc mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-safelight-500">{ROUTE_LABELS[job.route] ?? job.route}</span>
            <span>{job.params.aspectRatio}</span>
            <span>{job.params.duration}s</span>
            <span className="uppercase">{job.params.resolution}</span>
            <span className="text-bone-600">{readTimeAgo(job.createdAt)}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Delete video"
          onClick={(e) => {
            e.stopPropagation();
            removeJob(job.id);
          }}
          className="rounded p-1 text-bone-600 opacity-0 transition-all hover:text-rec-400 group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </article>
  );
}
