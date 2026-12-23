"use client";

import { useEffect, useRef } from "react";
import { settingsHeaders, useStudio } from "@/lib/store";
import {
  notifyJobFailed,
  notifyTakeReady,
  emitAutoQA,
  emitBalanceRefresh,
} from "@/lib/notify";
import type { JobStatus } from "@/lib/types";

const POLL_INTERVAL_MS = 5000;
const JOB_TIMEOUT_MS = 15 * 60 * 1000;
/** A job stuck in "submitting" (no requestId yet) fails after this long. */
const SUBMIT_TIMEOUT_MS = 3 * 60 * 1000;

interface StatusResponse {
  status?: JobStatus;
  videoUrl?: string;
  costUsd?: number;
  error?: string;
}

/**
 * Mounted once at the studio root. Polls every live job until it completes
 * or fails, backfills posters + actual Atlas charges without overlapping
 * requests, and notifies when takes land.
 */
export function useJobPolling(): void {
  const jobsRef = useRef<ReturnType<typeof useStudio.getState>["workspaces"]>([]);
  jobsRef.current = useStudio((s) => s.workspaces);

  // Guards prevent concurrent poll/poster storms when a request takes > 5s.
  const tickInFlightRef = useRef(false);
  const posterInFlightRef = useRef(new Set<string>());
  const costCheckedRef = useRef(new Set<string>());

  const tickRef = useRef<() => Promise<void>>(async () => {});
  tickRef.current = async () => {
    if (tickInFlightRef.current) return;
    tickInFlightRef.current = true;
    try {
      const state = useStudio.getState();
      const headers = settingsHeaders(state.settings);

      // Poster backfill: completed takes without a poster (old jobs, or fresh
      // session — blob poster URLs die on reload). Guarded by posterInFlightRef
      // so a 15MB download never fires multiple times in parallel.
      for (const ws of state.workspaces) {
        const needsPoster = ws.jobs.find(
          (j) =>
            j.status === "completed" &&
            j.videoUrl &&
            j.posterUrl === undefined &&
            !j.posterFailed &&
            !posterInFlightRef.current.has(j.id),
        );
        if (needsPoster?.videoUrl) {
          const jobId = needsPoster.id;
          const url = needsPoster.videoUrl;
          posterInFlightRef.current.add(jobId);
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
                  useStudio.getState().updateJob(jobId, patch);
                }
              } else {
                useStudio.getState().updateJob(jobId, { posterFailed: true });
              }
            } catch {
              useStudio.getState().updateJob(jobId, { posterFailed: true });
            } finally {
              posterInFlightRef.current.delete(jobId);
            }
          })();
          break;
        }
      }

      // Cost backfill: one-time lookup for already-completed Atlas takes that
      // predate costUsd tracking.
      for (const ws of state.workspaces) {
        const needsCost = ws.jobs.find(
          (j) =>
            j.status === "completed" &&
            j.provider === "atlas" &&
            j.requestId &&
            j.costUsd === undefined &&
            !costCheckedRef.current.has(j.id),
        );
        if (needsCost?.requestId) {
          const jobId = needsCost.id;
          const reqId = needsCost.requestId;
          costCheckedRef.current.add(jobId);
          void (async () => {
            try {
              const res = await fetch(
                `/api/atlas/status?requestId=${encodeURIComponent(reqId)}`,
                { cache: "no-store", headers },
              );
              if (!res.ok) return;
              const data = (await res.json()) as StatusResponse;
              if (typeof data.costUsd === "number" && Number.isFinite(data.costUsd)) {
                useStudio.getState().updateJob(jobId, { costUsd: data.costUsd });
              }
            } catch {
              // ignore — cosmetic backfill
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
              const now = Date.now();
              useStudio.getState().updateJob(jobId, {
                status: "completed",
                videoUrl: data.videoUrl,
                completedAt: now,
                renderMs: Math.max(1, now - createdAt),
                ...(typeof data.costUsd === "number" ? { costUsd: data.costUsd } : {}),
              });
              emitBalanceRefresh();
              notifyTakeReady(
                "KINO — take ready",
                "A finished take just landed on the canvas.",
              );
              if (useStudio.getState().settings.autoQA) {
                emitAutoQA(jobId);
              }
              // Extract poster once — guarded so the backfill loop won't duplicate it.
              if (!posterInFlightRef.current.has(jobId)) {
                posterInFlightRef.current.add(jobId);
                void (async () => {
                  try {
                    const pRes = await fetch("/api/video/poster", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ videoUrl: data.videoUrl }),
                    });
                    if (pRes.ok) {
                      const d = (await pRes.json()) as { dataUrl?: string; duration?: number };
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
                  } finally {
                    posterInFlightRef.current.delete(jobId);
                  }
                })();
              }
            } else if (data.status === "failed") {
              useStudio.getState().updateJob(jobId, {
                status: "failed",
                error: data.error ?? "Generation failed upstream.",
              });
              notifyJobFailed(
                "KINO — take failed",
                data.error ?? "Generation failed upstream.",
              );
            } else if (data.status === "rendering" || data.status === "queued") {
              useStudio.getState().updateJob(jobId, { status: data.status });
            }
          } catch {
            // network hiccup — the next tick retries
          }
        }),
      );
    } finally {
      tickInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      void tickRef.current();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const jobsSignature = jobsRef.current
    .flatMap((w) => w.jobs.map((j) => `${j.id}:${j.status}:${j.requestId ?? ""}`))
    .join("|");
  useEffect(() => {
    void tickRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsSignature]);
}
