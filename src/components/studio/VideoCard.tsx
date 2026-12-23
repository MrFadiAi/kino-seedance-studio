"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock3, Play, RotateCcw, Trash2 } from "lucide-react";
import { useStudio } from "@/lib/store";
import { retryJob } from "@/lib/jobs";
import {
  cn,
  formatElapsed,
  formatUsd,
  playableMediaUrl,
  readTimeAgo,
  shortModelName,
} from "@/lib/utils";
import type { VideoJob } from "@/lib/types";

const ROUTE_LABELS: Record<string, string> = {
  "text-to-video": "T2V",
  "image-to-video": "I2V",
  "first-last-frame": "FLF",
  "omni-reference": "OMNI",
  "video-edit": "EDIT",
  "video-extend": "EXT",
};

/** Hairline mono metadata chip for the slate row. */
const CHIP =
  "inline-flex min-w-0 items-center gap-1 rounded-md border border-line bg-inset px-1.5 py-[3px] font-mono text-[10px] leading-none tracking-wide text-bone-400 tabular-nums";

export function VideoCard({ job, selected }: { job: VideoJob; selected: boolean }) {
  const selectJob = useStudio((s) => s.selectJob);
  const removeJob = useStudio((s) => s.removeJob);
  const videoRef = useRef<HTMLVideoElement>(null);

  const busy = job.status === "queued" || job.status === "rendering";
  const [elapsedMs, setElapsedMs] = useState(() => Math.max(0, Date.now() - job.createdAt));

  useEffect(() => {
    if (!busy) return;
    setElapsedMs(Math.max(0, Date.now() - job.createdAt));
    const t = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - job.createdAt));
    }, 1000);
    return () => window.clearInterval(t);
  }, [busy, job.createdAt]);

  return (
    <article
      className={cn(
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-ink-900 shadow-[0_12px_32px_-20px_rgba(0,0,0,0.9)] transition-all duration-200",
        selected
          ? "border-safelight-500/80 shadow-[0_0_0_1px_var(--color-safelight-600),0_16px_40px_-16px_var(--color-safelight-600)]"
          : job.status === "failed"
            ? "border-rec-500/30 hover:-translate-y-0.5 hover:border-rec-500/50 hover:shadow-[0_16px_36px_-18px_rgba(0,0,0,0.95)]"
            : "border-ink-700 hover:-translate-y-0.5 hover:border-ink-600 hover:shadow-[0_18px_40px_-20px_rgba(0,0,0,0.95),0_0_24px_-12px_var(--color-safelight-600)]",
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
          (busy || job.status === "submitting") &&
            "bg-[linear-gradient(160deg,var(--color-ink-900),var(--color-ink-950))]",
          job.status === "failed" &&
            "bg-gradient-to-b from-rec-900/40 via-ink-950 to-ink-950 shadow-[inset_0_0_0_1px_rgba(229,72,77,0.18)]",
        )}
      >
        {/* Shimmer skeleton while the lab is working */}
        {(busy || job.status === "submitting") && (
          <div
            aria-hidden="true"
            className="absolute inset-0 animate-shimmer bg-[linear-gradient(100deg,transparent_28%,rgba(245,158,27,0.07)_50%,transparent_72%)] bg-[length:200%_100%] motion-reduce:animate-none"
          />
        )}

        {job.status === "completed" && job.videoUrl ? (
          <>
            {/* Poster skeleton — visible until the poster/first frame paints over it */}
            <div aria-hidden="true" className="absolute inset-0 bg-ink-850">
              <div className="absolute inset-0 animate-shimmer bg-[linear-gradient(100deg,transparent_35%,rgba(242,234,217,0.05)_50%,transparent_65%)] bg-[length:200%_100%] motion-reduce:animate-none" />
            </div>
            <video
              ref={videoRef}
              src={playableMediaUrl(job.videoUrl)}
              poster={job.posterUrl}
              muted
              loop
              playsInline
              preload="metadata"
              className="relative size-full object-cover transition-[transform,filter] duration-500 ease-glide group-hover:scale-[1.02] group-hover:brightness-110 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              onMouseEnter={() => void videoRef.current?.play().catch(() => {})}
              onMouseLeave={() => {
                videoRef.current?.pause();
                if (videoRef.current) videoRef.current.currentTime = 0;
              }}
            />
            {/* Hover play affordance */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <span className="flex size-12 scale-90 items-center justify-center rounded-full border border-bone-50/25 bg-ink-950/60 text-bone-50 opacity-0 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.8)] backdrop-blur-sm transition-all duration-200 ease-glide group-hover:scale-100 group-hover:opacity-100 motion-reduce:transition-none">
                <Play className="size-5 translate-x-px fill-current" strokeWidth={1.5} />
              </span>
            </div>
          </>
        ) : busy ? (
          <div className="relative flex flex-col items-center gap-3">
            <div className="relative size-10">
              <div className="absolute inset-0 rounded-full border-2 border-ink-600" />
              <div className="absolute inset-0 animate-leader rounded-full border-2 border-transparent border-t-safelight-400" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
              </div>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-safelight-400">
                {job.status === "queued" ? "In queue" : "Rendering"}
              </span>
              <span className="font-mono text-xs tabular-nums text-bone-300">
                {formatElapsed(elapsedMs)}
              </span>
              <span className="font-mono text-[10px] tracking-wide text-bone-600">
                {job.status === "queued" ? "waiting on the lab…" : "developing your take…"}
              </span>
            </div>
          </div>
        ) : job.status === "failed" ? (
          <div className="relative flex flex-col items-center gap-2.5 px-4 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl border border-rec-500/30 bg-rec-900/40 shadow-[0_0_20px_-6px_rgba(229,72,77,0.5)]">
              <AlertTriangle className="size-5 text-rec-400" strokeWidth={1.5} />
            </span>
            <span className="line-clamp-3 max-w-[30ch] text-xs leading-snug text-rec-400/90">
              {job.error ?? "Generation failed."}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void retryJob(job);
              }}
              className="mt-0.5 flex items-center gap-1.5 rounded-md border border-rec-500/35 bg-rec-900/30 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-rec-400 transition-colors hover:border-rec-500/70 hover:bg-rec-900/60"
            >
              <RotateCcw className="size-3" />
              Retry
            </button>
          </div>
        ) : (
          <div className="tc relative">submitting…</div>
        )}

        {job.status === "completed" && (
          <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1.5 rounded-md border border-line/70 bg-ink-950/75 px-1.5 py-0.5 font-mono text-[10px] tracking-wide text-bone-300 backdrop-blur-sm">
            <span className="size-1.5 rounded-full bg-print-500 shadow-[0_0_6px_var(--color-print-500)]" />
            {job.durationSec ? `${job.durationSec}s` : "ready"}
          </div>
        )}
      </div>

      {/* Slate */}
      <div className="flex items-start justify-between gap-2 border-t border-ink-700/60 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] leading-snug text-bone-100">
            {job.prompt.slice(0, 90) || "Untitled"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <span
              className={cn(
                CHIP,
                "max-w-[10rem] border-safelight-500/25 bg-safelight-500/[0.07] text-safelight-300/90",
              )}
              title={job.atlasModel ?? job.route}
            >
              <span className="truncate">
                {job.atlasModel
                  ? shortModelName(job.atlasModel)
                  : (ROUTE_LABELS[job.route] ?? job.route)}
              </span>
            </span>
            <span className={CHIP} title="Requested clip length">
              {job.params.duration}s
            </span>
            <span className={CHIP}>{job.params.resolution.toUpperCase()}</span>
            {job.renderMs !== undefined && (
              <span className={CHIP} title="Time from submit to finished render">
                <Clock3 className="size-3 shrink-0 opacity-60" />
                {formatElapsed(job.renderMs)}
              </span>
            )}
            {job.costUsd !== undefined && (
              <span
                className={cn(
                  CHIP,
                  job.costUsd < 0.5
                    ? "border-print-500/35 bg-print-900/50 text-print-400"
                    : job.costUsd >= 1.25
                      ? "border-safelight-500/40 bg-safelight-950/60 text-safelight-300"
                      : "text-bone-300",
                )}
                title="Actual amount charged for this clip"
              >
                {formatUsd(job.costUsd)}
              </span>
            )}
            <span className={cn(CHIP, "border-transparent bg-transparent text-bone-600")}>
              {readTimeAgo(job.createdAt)}
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Delete video"
          onClick={(e) => {
            e.stopPropagation();
            removeJob(job.id);
          }}
          className="rounded-md p-1.5 text-bone-600 opacity-0 transition-all hover:bg-rec-900/40 hover:text-rec-400 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </article>
  );
}
