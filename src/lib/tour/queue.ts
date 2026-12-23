"use client";

/**
 * Tour generation queue (F7b) — sequential, ONE Atlas generation in flight at
 * a time (predictable cost burn + wall-clock). The queue owns NO shadow
 * truth: a shot's status derives from the store — it mirrors the VideoJob its
 * `jobId` points at. A single store subscription (1) reconciles shot state
 * from job state and (2) pumps the next planned shot whenever a run is active
 * and nothing is in flight, so a reload mid-tour resumes correctly.
 *
 * PINNED EXPORT SIGNATURES (F6 typechecks against these — keep stable):
 *   startTourQueue(tour: TourPlan): Promise<{ started: boolean; blocked?: "insufficient-balance"; message?: string }>
 *   retryTourShot(shotId: string): Promise<{ ok: boolean; message?: string }>
 *
 * Run lifecycle: `startTourQueue` registers a run for the tour id; the run
 * ends when every shot is terminal. On module init (app load), any tour with
 * a live (submitting/queued/rendering) shot job re-registers its run, so a
 * reload mid-tour continues firing the next planned shot. A fresh
 * all-planned tour never self-starts, and a manual `retryTourShot` never
 * re-activates a stalled run — deliberate single-shot retries only.
 *
 * Pre-flight cost guard: before the first NEW submission of a run (skipped in
 * dry-run — nothing is billed), per-shot estimates come from
 * POST /api/atlas/quote (free) and are compared with GET /api/atlas/balance
 * (free). Estimate > available blocks the run with
 * `blocked: "insufficient-balance"` instead of dying mid-tour.
 */

import { nanoid } from "nanoid";
import { settingsHeaders, useStudio } from "@/lib/store";
import type { Resolution, TourPlan, TourShot, VideoJob } from "@/lib/types";

export interface TourQueueStartResult {
  started: boolean;
  blocked?: "insufficient-balance";
  message?: string;
}

export interface TourQueueRetryResult {
  ok: boolean;
  message?: string;
}

/** Shots in these states are done — the pump never fires them again. */
const TERMINAL: TourShot["status"][] = ["completed", "failed", "skipped"];
const IN_FLIGHT: TourShot["status"][] = ["submitting", "queued", "rendering"];

/** Tour ids with an explicitly started (or reload-resumed) run. */
const activeRuns = new Set<string>();
/** Tour ids with a submission currently awaited (re-entrancy guard). */
const submittingTours = new Set<string>();
let initialized = false;

// ── store ⇄ queue reconciliation ────────────────────────────────────────────

function jobStatus(job: VideoJob | undefined): TourShot["status"] | undefined {
  if (!job) return undefined;
  if (
    job.status === "submitting" ||
    job.status === "queued" ||
    job.status === "rendering" ||
    job.status === "completed" ||
    job.status === "failed"
  ) {
    return job.status;
  }
  return undefined;
}

/** Mirror terminal/in-flight job state into the shots that reference it. */
function reconcileAll(): void {
  const state = useStudio.getState();
  for (const ws of state.workspaces) {
    const tour = ws.tour;
    if (!tour || !tour.shots.some((s) => s.jobId)) continue;
    const jobsById = new Map(ws.jobs.map((j) => [j.id, j]));
    for (const shot of tour.shots) {
      if (!shot.jobId) continue;
      const job = jobsById.get(shot.jobId);
      const derived = jobStatus(job);
      const patch: Partial<TourShot> = {};
      if (!derived) {
        // The job vanished from the canvas (user deleted the take) —
        // unblock the queue instead of stalling forever.
        if (IN_FLIGHT.includes(shot.status)) {
          patch.status = "failed";
          patch.error = "The take was removed from the canvas.";
        }
      } else {
        if (shot.status !== derived) patch.status = derived;
        if (derived === "completed") {
          if (job?.costUsd !== undefined && shot.costUsd !== job.costUsd) {
            patch.costUsd = job.costUsd;
          }
          if (job?.renderMs !== undefined && shot.renderMs !== job.renderMs) {
            patch.renderMs = job.renderMs;
          }
          if (shot.error !== undefined) patch.error = undefined;
        } else if (derived === "failed") {
          const message = job?.error ?? "Generation failed upstream.";
          if (shot.error !== message) patch.error = message;
        }
      }
      if (Object.keys(patch).length) {
        useStudio.getState().updateTourShot(ws.id, shot.id, patch);
      }
    }
  }
}

/** Fire the next planned shot of every active run with nothing in flight. */
function pumpAll(): void {
  const state = useStudio.getState();
  for (const ws of state.workspaces) {
    const tour = ws.tour;
    if (!tour || !activeRuns.has(tour.id) || submittingTours.has(tour.id)) continue;
    if (!tour.shots.some((s) => !TERMINAL.includes(s.status))) {
      // Run complete — nothing left to fire.
      activeRuns.delete(tour.id);
      continue;
    }
    if (tour.shots.some((s) => IN_FLIGHT.includes(s.status))) continue;
    const next = [...tour.shots]
      .sort((a, b) => a.order - b.order)
      .find((s) => s.status === "planned");
    if (!next) continue;
    void submitShot(ws.id, tour.id, next);
  }
}

function reconcileAndPump(): void {
  reconcileAll();
  pumpAll();
}

/** Subscribe once; resume any run that was live before a reload. */
function ensureInit(): void {
  if (initialized) return;
  initialized = true;
  const state = useStudio.getState();
  for (const ws of state.workspaces) {
    const tour = ws.tour;
    if (!tour) continue;
    const jobsById = new Map(ws.jobs.map((j) => [j.id, j]));
    const live = tour.shots.some((s) => {
      const job = s.jobId ? jobsById.get(s.jobId) : undefined;
      return (
        job !== undefined &&
        (job.status === "submitting" || job.status === "queued" || job.status === "rendering")
      );
    });
    if (live) activeRuns.add(tour.id);
  }
  useStudio.subscribe(reconcileAndPump);
  reconcileAndPump();
}

if (typeof window !== "undefined") ensureInit();

// ── pre-flight cost guard ───────────────────────────────────────────────────

/**
 * Sum per-shot live Atlas quotes and compare with the available balance.
 * Never blocks on transient failures it can't verify (missing quote → the
 * estimate is a floor; missing balance → proceed rather than false-block).
 */
async function preflightBalance(planned: TourShot[]): Promise<{ blocked?: boolean }> {
  const headers = settingsHeaders(useStudio.getState().settings);
  let estimate = 0;
  await Promise.all(
    planned.map(async (shot) => {
      try {
        const res = await fetch("/api/atlas/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({
            model: shot.atlasModel,
            duration: shot.durationSec,
            resolution: shot.resolution,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { quote?: { priceUsd?: number } | null };
        if (typeof data.quote?.priceUsd === "number" && data.quote.priceUsd >= 0) {
          estimate += data.quote.priceUsd;
        }
      } catch {
        // unquotable shot — the floor simply excludes it
      }
    }),
  );
  try {
    const res = await fetch("/api/atlas/balance?fresh=1", { headers });
    if (!res.ok) return {};
    const data = (await res.json()) as { available?: string };
    const available = Number.parseFloat(String(data.available ?? "").replace(/[$,]/g, ""));
    if (!Number.isFinite(available)) return {};
    if (estimate > available) return { blocked: true };
  } catch {
    // balance unknown — proceed (a mid-queue depletion surfaces on the shot)
  }
  return {};
}

// ── submission ──────────────────────────────────────────────────────────────

/**
 * Submit one shot as a normal Atlas job via the studio's own pipeline:
 * addJob → POST /api/atlas/generate → updateJob(queued). Polling, posters,
 * notifications, cost capture and canvas rendering all work unchanged; the
 * queue only links the shot to the job and mirrors state back.
 */
async function submitShot(workspaceId: string, tourId: string, shot: TourShot): Promise<void> {
  submittingTours.add(tourId);
  const jobId = nanoid(12);
  try {
    const state = useStudio.getState();
    const ws = state.workspaces.find((w) => w.id === workspaceId);
    const room = ws?.rooms.find((r) => r.id === shot.roomId);
    const anchor = room?.anchorAssetId
      ? ws?.assets.find((a) => a.id === room.anchorAssetId)
      : undefined;
    if (!anchor || (!anchor.url && !anchor.dataUrl)) {
      useStudio.getState().updateTourShot(workspaceId, shot.id, {
        status: "failed",
        error: "The room has no anchor photo — re-ingest it or pick another anchor image.",
      });
      return;
    }

    // Atlas params mirror the chat route's image-anchored generations.
    const atlasParams: Record<string, unknown> = {
      duration: shot.durationSec,
      resolution: shot.resolution,
      aspect_ratio: "16:9",
    };
    // Anchor image: prefer the hosted URL (the generate route fetches and
    // inlines it server-side — keeps 15 MB payloads off the client→server
    // hop); fall back to the compressed display data URL when the asset was
    // never hosted (imports, pastes).
    const body: Record<string, unknown> = {
      model: shot.atlasModel,
      prompt: shot.prompt,
      params: atlasParams,
    };
    if (anchor.url) body.imageUrl = anchor.url;
    else atlasParams.image = anchor.dataUrl;

    // addJob BEFORE linking the shot: store subscribers run synchronously per
    // set(), and reconcile treats a linked shot with a missing job as deleted.
    useStudio.getState().addJob({
      id: jobId,
      workspaceId,
      status: "submitting",
      provider: "atlas",
      route: "atlas-video",
      atlasModel: shot.atlasModel,
      prompt: shot.prompt,
      params: {
        aspectRatio: "16:9",
        duration: shot.durationSec,
        resolution: shot.resolution as Resolution,
        variant: "standard",
      },
      atlasParams,
      createdAt: Date.now(),
    });
    useStudio.getState().updateTourShot(workspaceId, shot.id, {
      jobId,
      status: "submitting",
      error: undefined,
      costUsd: undefined,
      renderMs: undefined,
    });

    const res = await fetch("/api/atlas/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...settingsHeaders(useStudio.getState().settings),
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { requestId?: string; error?: string };
    if (!res.ok || !data.requestId) {
      throw new Error(data.error ?? `Generate failed (${res.status}).`);
    }
    useStudio.getState().updateJob(jobId, { status: "queued", requestId: data.requestId });
    // Terminal completion (costUsd/renderMs copy + advance) happens in
    // reconcileAll once polling flips the job.
  } catch (err) {
    // The failed job stays on the canvas; reconcile mirrors it into the shot.
    useStudio.getState().updateJob(jobId, {
      status: "failed",
      error: err instanceof Error ? err.message : "Submission failed.",
    });
  } finally {
    submittingTours.delete(tourId);
    // The subscriber tick that ran during the settling update saw this tour
    // still guarded and skipped it — pump now so the next shot fires promptly
    // (also advances past anchor-less shots that failed before any job existed).
    reconcileAndPump();
  }
}

// ── public API ──────────────────────────────────────────────────────────────

/**
 * Start (or resume) the sequential generation queue for a tour. Pre-flight
 * balance guard runs before the first NEW submission unless dry-run is on.
 */
export async function startTourQueue(tour: TourPlan): Promise<TourQueueStartResult> {
  ensureInit();
  const store = useStudio.getState();
  const ws = store.workspaces.find((w) => w.tour?.id === tour.id);
  if (!ws || !ws.tour) {
    return { started: false, message: "Tour plan not found in any workspace." };
  }
  const shots = ws.tour.shots;
  const planned = shots.filter((s) => s.status === "planned");
  const inFlight = shots.some((s) => IN_FLIGHT.includes(s.status));
  if (activeRuns.has(ws.tour.id) && inFlight) {
    return { started: false, message: "The tour is already generating." };
  }
  if (!planned.length && !inFlight) {
    return { started: false, message: "Every shot already has a take." };
  }
  // Pre-flight cost guard before the first NEW submission of this run.
  // Dry-run skips it — the dry-run seam bills nothing.
  if (planned.length && !store.settings.dryRun) {
    const guard = await preflightBalance(planned);
    if (guard.blocked) {
      return {
        started: false,
        blocked: "insufficient-balance",
        message: "Top up your Atlas balance — the estimated tour cost exceeds what's available.",
      };
    }
  }
  activeRuns.add(ws.tour.id);
  reconcileAndPump();
  return { started: true };
}

/**
 * Re-submit one shot (fresh job id, same plan params) and re-link its jobId.
 * Single-shot by design — never re-activates a stalled queue run.
 */
export async function retryTourShot(shotId: string): Promise<TourQueueRetryResult> {
  ensureInit();
  const state = useStudio.getState();
  const ws = state.workspaces.find((w) => w.tour?.shots.some((s) => s.id === shotId));
  const shot = ws?.tour?.shots.find((s) => s.id === shotId);
  if (!ws || !ws.tour || !shot) {
    return { ok: false, message: "Shot not found." };
  }
  if (IN_FLIGHT.includes(shot.status)) {
    return { ok: false, message: "This shot is still rendering — wait for it to land." };
  }
  if (shot.status === "planned") {
    // Never submitted — this is just starting the run.
    const res = await startTourQueue(ws.tour);
    return { ok: res.started, message: res.message };
  }
  await submitShot(ws.id, ws.tour.id, shot);
  return { ok: true };
}
