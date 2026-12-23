"use client";

import { nanoid } from "nanoid";
import { settingsHeaders, useStudio } from "@/lib/store";
import type { VideoJob } from "@/lib/types";

/**
 * Signed Atlas CDN URLs expire (~24-48h). Before using a stored take URL for
 * downloads/edits, re-poll its prediction for a fresh one; updates the job.
 */
export async function freshJobUrl(job: VideoJob): Promise<string | undefined> {
  if (job.videoUrl && !isLikelyExpired(job)) return job.videoUrl;
  if (job.provider !== "atlas" || !job.requestId) return job.videoUrl;
  try {
    const res = await fetch(
      `/api/atlas/status?requestId=${encodeURIComponent(job.requestId)}`,
      { headers: settingsHeaders(useStudio.getState().settings) },
    );
    if (!res.ok) return job.videoUrl;
    const data = (await res.json()) as { videoUrl?: string };
    if (data.videoUrl) {
      useStudio.getState().updateJob(job.id, {
        videoUrl: data.videoUrl,
        posterFailed: false,
      });
      return data.videoUrl;
    }
  } catch {
    // fall through to stored URL
  }
  return job.videoUrl;
}

/** CDN-signed URLs are considered stale after 12h; fresh ones are used as-is. */
function isLikelyExpired(job: VideoJob): boolean {
  return Date.now() - (job.completedAt ?? job.createdAt) > 12 * 3600 * 1000;
}

/** Re-submit a job (fresh id, same prompt + params). Returns the new job id. */
export async function retryJob(job: VideoJob): Promise<string> {
  return submitLike(job, {});
}

/**
 * Finish pass: re-fire a completed draft at final quality (720p or an ESR
 * upscale tier on Atlas; plain resolution bump on MuAPI).
 */
export async function finishJob(job: VideoJob, resolution: string): Promise<string> {
  return submitLike(job, { resolution });
}

async function submitLike(job: VideoJob, override: { resolution?: string }): Promise<string> {
  const store = useStudio.getState();
  const id = nanoid(12);
  const isAtlas = job.provider === "atlas";
  const retry: VideoJob = {
    ...job,
    id,
    status: "submitting",
    requestId: undefined,
    videoUrl: undefined,
    posterUrl: undefined,
    posterFailed: undefined,
    costUsd: undefined,
    renderMs: undefined,
    // Stale duration leaks into render_edit's trim math otherwise.
    durationSec: undefined,
    error: undefined,
    createdAt: Date.now(),
    completedAt: undefined,
    params: override.resolution
      ? { ...job.params, resolution: override.resolution as never }
      : job.params,
    atlasParams: isAtlas && override.resolution
      ? { ...(job.atlasParams ?? {}), resolution: override.resolution }
      : job.atlasParams,
  };
  store.addJob(retry);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...settingsHeaders(useStudio.getState().settings),
  };

  try {
    const res = await fetch(isAtlas ? "/api/atlas/generate" : "/api/seedance/generate", {
      method: "POST",
      headers,
      body: isAtlas
        ? JSON.stringify({
            model: job.atlasModel ?? "",
            prompt: job.prompt,
            params: retry.atlasParams ?? {},
            // Image-anchored takes lose their base64 anchor in persistence;
            // the finish/retry re-derives it from the rendered take itself.
            firstFrameFromVideo: job.videoUrl,
          })
        : JSON.stringify({
            route: job.route,
            prompt: job.prompt,
            aspectRatio: job.params.aspectRatio,
            duration: job.params.duration,
            resolution: retry.params.resolution,
            seed: job.params.seed,
            variant: job.params.variant,
            imageUrl: job.inputs?.image,
            imagesList: job.inputs?.imagesList,
            videosList: job.inputs?.videosList,
            audiosList: job.inputs?.audiosList,
            video: job.inputs?.video,
            lastImage: job.inputs?.lastImage,
          }),
    });
    const data = (await res.json()) as { requestId?: string; error?: string };
    if (!res.ok || !data.requestId) {
      throw new Error(data.error ?? `Generate failed (${res.status}).`);
    }
    useStudio.getState().updateJob(id, { status: "queued", requestId: data.requestId });
  } catch (err) {
    useStudio.getState().updateJob(id, {
      status: "failed",
      error: err instanceof Error ? err.message : "Submission failed.",
    });
  }
  return id;
}
