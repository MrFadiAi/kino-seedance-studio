"use client";

import { useEffect, useRef } from "react";
import { settingsHeaders, useStudio } from "@/lib/store";
import { notifyJobFailed, notifyTakeReady, emitAutoQA } from "@/lib/notify";
import type { JobStatus } from "@/lib/types";

const POLL_INTERVAL_MS = 5000;
const JOB_TIMEOUT_MS = 15 * 60 * 1000;
/** A job stuck in "submitting" (no requestId yet) fails after this long. */
const SUBMIT_TIMEOUT_MS = 3 * 60 * 1000;

interface StatusResponse {
  status?: JobStatus;
  videoUrl?: string;
  error?: string;
}

/**
 * Mounted once at the studio root. Polls every live job until it completes
 * or fails, and auto-selects finished videos in the editor dock.
 */
export function useJobPolling(): void {
  const jobsRef = useRef<ReturnType<typeof useStudio.getState>["workspaces"]>([]);
  jobsRef.current = useStudio((s) => s.workspaces);

  const tickRef = useRef<() => void>(() => {});
  tickRef.current = async () => {
    const state = useStudio.getState();
    const headers = settingsHeaders(state.settings);

    // Poster backfill: completed takes without a poster (old jobs, or a fresh
    // session — blob poster URLs die on reload). One per tick to stay gentle;
    // "failed:" sentinels (expired source URLs) are skipped so we never spin.
    for (const ws of state.workspaces) {
      const needsPoster = ws.jobs.find(
        (j) =>
          j.status === "completed" &&
          j.videoUrl &&
          j.posterUrl === undefined &&
          !(j as { posterFailed?: boolean }).posterFailed,
      );
      if (needsPoster?.videoUrl) {
        const url = needsPoster.videoUrl;
        void (async () => {
          try {
            const res = await fetch("/api/video/poster", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ videoUrl: url }),
            });
            if (res.ok) {
              const d = (await res.json()) as { dataUrl?: string; duration?: number };
              const patch: { posterUrl?: string; durationSec?: number } = {};
              if (d.dataUrl) {
                const blob = await (await fetch(d.dataUrl)).blob();
                patch.posterUrl = URL.createObjectURL(blob);
              }
              if (d.duration && Number.isFinite(d.duration)) {
                patch.durationSec = Number(d.duration.toFixed(2));
              }
              if (Object.keys(patch).length) {
                useStudio.getState().updateJob(needsPoster.id, patch);
              }
            } else {
              // Expired/unfetchable source — mark so we never retry.
              useStudio.getState().updateJob(needsPoster.id, { posterFailed: true });
            }
          } catch {
            useStudio.getState().updateJob(needsPoster.id, { posterFailed: true });
          }
        })();
        break;
      }
    }

    const live: {
      jobId: string;
      requestId: string;
      createdAt: number;
      provider: "muapi" | "atlas";
    }[] = [];
    for (const ws of state.workspaces) {
      for (const job of ws.jobs) {
        if (
          job.requestId &&
          (job.status === "queued" || job.status === "rendering")
        ) {
          live.push({
            jobId: job.id,
            requestId: job.requestId,
            createdAt: job.createdAt,
            provider: job.provider,
          });
        } else if (
          job.status === "submitting" &&
          Date.now() - job.createdAt > SUBMIT_TIMEOUT_MS
        ) {
          // The submit POST never settled (reload mid-flight, dead tab) —
          // surface it instead of spinning on "submitting" forever.
          useStudio.getState().updateJob(job.id, {
            status: "failed",
            error: "The submission was lost before reaching the lab. Retry.",
          });
        }
      }
    }
    await Promise.all(
      live.map(async ({ jobId, requestId, createdAt, provider }) => {
        if (Date.now() - createdAt > JOB_TIMEOUT_MS) {
          useStudio.getState().updateJob(jobId, {
            status: "failed",
            error: "Timed out after 15 minutes. Try again or refine the prompt.",
          });
          return;
        }
        try {
          const base =
            provider === "atlas" ? "/api/atlas/status" : "/api/seedance/status";
          const res = await fetch(
            `${base}?requestId=${encodeURIComponent(requestId)}`,
            { cache: "no-store", headers },
          );
          if (!res.ok) return; // transient proxy error — keep polling
          const data = (await res.json()) as StatusResponse;
          if (data.status === "completed" && data.videoUrl) {
            useStudio.getState().updateJob(jobId, {
              status: "completed",
              videoUrl: data.videoUrl,
              completedAt: Date.now(),
            });
            notifyTakeReady("KINO — take ready", "A finished take just landed on the canvas.");
            // Auto-QA loop: hand the take to the chat for vision inspection.
            if (useStudio.getState().settings.autoQA) {
              emitAutoQA(jobId);
            }
            // Same-origin poster (blob URL) + real duration for edit planning.
            void (async () => {
              try {
                const res = await fetch("/api/video/poster", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ videoUrl: data.videoUrl }),
                });
                if (res.ok) {
                  const d = (await res.json()) as { dataUrl?: string; duration?: number };
                  const patch: { posterUrl?: string; durationSec?: number } = {};
                  if (d.dataUrl) {
                    const blob = await (await fetch(d.dataUrl)).blob();
                    patch.posterUrl = URL.createObjectURL(blob);
                  }
                  if (d.duration && Number.isFinite(d.duration)) {
                    patch.durationSec = Number(d.duration.toFixed(2));
                  }
                  if (Object.keys(patch).length) {
                    useStudio.getState().updateJob(jobId, patch);
                  }
                }
              } catch {
                // poster is cosmetic
              }
            })();
          } else if (data.status === "failed") {
            useStudio.getState().updateJob(jobId, {
              status: "failed",
              error: data.error ?? "Generation failed upstream.",
            });
            notifyJobFailed("KINO — take failed", data.error ?? "Generation failed upstream.");
          } else if (data.status === "rendering" || data.status === "queued") {
            useStudio.getState().updateJob(jobId, { status: data.status });
          }
        } catch {
          // network hiccup — the next tick retries
        }
      }),
    );
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      void tickRef.current();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Kick immediately on mount and whenever workspace/job identity changes.
  const jobsSignature = jobsRef.current
    .flatMap((w) => w.jobs.map((j) => `${j.id}:${j.status}:${j.requestId ?? ""}`))
    .join("|");
  useEffect(() => {
    void tickRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsSignature]);
}
