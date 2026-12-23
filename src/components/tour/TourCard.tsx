"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bath,
  BedDouble,
  Check,
  ChevronDown,
  CircleHelp,
  Clapperboard,
  CookingPot,
  DoorOpen,
  Loader2,
  Sofa,
  TreePine,
  Shapes,
  TriangleAlert,
  UtensilsCrossed,
} from "lucide-react";
import { activeWorkspaceSelector, settingsHeaders, useStudio } from "@/lib/store";
import { cn, formatUsd, shortModelName } from "@/lib/utils";
import type { RoomType, ShotType, TourPlan, TourShotStatus, VideoJob } from "@/lib/types";
import type { TourCardOutput, TourCardShot } from "@/lib/agent/tools/planTour";

// ToolCard (and the chat UI) import the contract types from here — the card
// is their client-facing home; planTour.ts itself stays server-side.
export type { TourCardOutput, TourCardShot } from "@/lib/agent/tools/planTour";

// ── Tour queue (src/lib/tour/queue.ts, landed by F7b) ───────────────────────
// Integrated: the module exists, so a plain dynamic import keeps the queue
// out of every bundle that never opens a tour card, while tsc validates the
// export signatures against the real module (not a local mirror).

import type {
  TourQueueRetryResult,
  TourQueueStartResult,
} from "@/lib/tour/queue";

export type { TourQueueRetryResult, TourQueueStartResult };

export interface TourQueueModule {
  startTourQueue: (tour: TourPlan) => Promise<TourQueueStartResult>;
  retryTourShot: (shotId: string) => Promise<TourQueueRetryResult>;
}

/** Resolve the tour queue module. */
export async function loadTourQueue(): Promise<TourQueueModule | null> {
  try {
    const mod = await import("@/lib/tour/queue");
    return typeof mod.startTourQueue === "function" ? mod : null;
  } catch {
    return null;
  }
}

// ── Card-local helpers ──────────────────────────────────────────────────────

const STYLE_LABEL: Record<TourPlan["style"], string> = {
  "real-estate": "real estate",
  luxury: "luxury",
  "airbnb-cozy": "airbnb cozy",
};

const SHOT_TYPE_LABEL: Record<ShotType, string> = {
  walkthrough: "walkthrough",
  reveal: "reveal",
  detail: "detail",
  "exterior-establishing": "establishing",
};

const ROOM_ICONS: Record<RoomType, React.ReactNode> = {
  living: <Sofa className="size-3.5" />,
  bedroom: <BedDouble className="size-3.5" />,
  kitchen: <CookingPot className="size-3.5" />,
  bath: <Bath className="size-3.5" />,
  dining: <UtensilsCrossed className="size-3.5" />,
  hallway: <DoorOpen className="size-3.5" />,
  exterior: <TreePine className="size-3.5" />,
  other: <Shapes className="size-3.5" />,
};

/** Card output → persisted TourPlan (status "planned"; queue re-links jobs). */
function toTourPlan(output: TourCardOutput): TourPlan {
  const now = Date.now();
  return {
    id: output.tourId,
    title: output.title,
    style: output.style,
    createdAt: now,
    updatedAt: now,
    shots: output.shots.map((s) => ({
      id: s.shotId,
      roomId: s.roomId,
      order: s.order,
      shotType: s.shotType,
      prompt: s.prompt,
      durationSec: s.durationSec,
      atlasModel: s.atlasModel,
      resolution: s.resolution,
      status: "planned" as const,
    })),
  };
}

/** Find the active workspace via fresh state (safe inside effects/handlers). */
function currentWorkspace() {
  const s = useStudio.getState();
  return s.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s.workspaces[0];
}

// ── TourCard ────────────────────────────────────────────────────────────────

/**
 * Interactive render of a successful plan_tour tool call (spec §A.2): the
 * ordered, costed shot list with live per-shot status once the queue fires,
 * a balance-coverage chip (display only — the queue owns the real guard),
 * and the one Generate all button. Replaces the generic ToolCard row.
 */
export function TourCard({ output }: { output: TourCardOutput }) {
  const workspace = useStudio(activeWorkspaceSelector);
  const [queueMissing, setQueueMissing] = useState(false);
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [dispatched, setDispatched] = useState(false);
  const [balanceUsd, setBalanceUsd] = useState<number | null>(null);
  const [openPrompt, setOpenPrompt] = useState<string | null>(null);

  // Seed the store so TourPanel + the queue see the plan. A reload replays the
  // chat card — skip seeding when this tour is already stored so live shot
  // state (jobIds, statuses) survives; a new tourId replaces the old plan.
  useEffect(() => {
    const ws = currentWorkspace();
    if (!ws || ws.tour?.id === output.tourId) return;
    useStudio.getState().setTour(ws.id, toTourPlan(output));
  }, [output, output.tourId]);

  // Balance coverage chip — display only (spec §F surfaces the same numbers).
  useEffect(() => {
    if (output.totalEstUsd === undefined) return;
    let cancelled = false;
    fetch("/api/atlas/balance", {
      headers: settingsHeaders(useStudio.getState().settings),
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ available?: string }>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        const parsed = Number.parseFloat(data.available ?? "");
        if (Number.isFinite(parsed)) setBalanceUsd(parsed);
      })
      .catch(() => {
        // no key / balance unavailable — chip stays hidden
      });
    return () => {
      cancelled = true;
    };
  }, [output.totalEstUsd]);

  // Live state for rows: the stored plan (same tourId) + its linked jobs.
  const liveTour =
    workspace && workspace.tour?.id === output.tourId ? workspace.tour : null;
  const jobById = useMemo(() => {
    const map = new Map<string, VideoJob>();
    for (const j of workspace?.jobs ?? []) map.set(j.id, j);
    return map;
  }, [workspace?.jobs]);

  function shotStatus(shot: TourCardShot): TourShotStatus {
    const stored = liveTour?.shots.find((s) => s.id === shot.shotId);
    const job = stored?.jobId ? jobById.get(stored.jobId) : undefined;
    if (job) return job.status;
    return stored?.status ?? "planned";
  }

  const activeCount = output.shots.filter((s) => {
    const st = shotStatus(s);
    return st === "submitting" || st === "queued" || st === "rendering";
  }).length;
  const doneCount = output.shots.filter((s) => shotStatus(s) === "completed").length;
  const failedCount = output.shots.filter((s) => shotStatus(s) === "failed").length;
  const allDone = doneCount === output.shots.length;

  const covered =
    balanceUsd !== null && output.totalEstUsd !== undefined && balanceUsd >= output.totalEstUsd;

  async function generateAll() {
    if (dispatching || allDone) return;
    setDispatching(true);
    setQueueMissing(false);
    setBlockedMsg(null);
    try {
      // Re-seed first so a brand-new card hands the queue a stored plan.
      const ws = currentWorkspace();
      if (ws && ws.tour?.id !== output.tourId) {
        useStudio.getState().setTour(ws.id, toTourPlan(output));
      }
      const fresh = currentWorkspace();
      const plan =
        fresh?.tour?.id === output.tourId
          ? fresh.tour
          : toTourPlan(output); // fallback if seeding raced
      const queue = await loadTourQueue();
      if (!queue) {
        setQueueMissing(true);
        return;
      }
      const result = await queue.startTourQueue(plan);
      if (result?.blocked === "insufficient-balance") {
        setBlockedMsg(result.message ?? "balance too low for this tour — top up your Atlas credit");
        return;
      }
      setDispatched(true);
    } finally {
      setDispatching(false);
    }
  }

  return (
    <div className="mt-1 w-[95%] animate-fade-up rounded-panel border border-line-strong bg-ink-900/80 p-3 shadow-elev-2">
      {/* header */}
      <div className="flex items-start gap-2">
        <Clapperboard className="mt-1 size-4 shrink-0 text-safelight-400" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[15px] italic leading-snug text-bone-50">
            {output.title}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-chip bg-hover-2 px-1.5 py-0.5 text-[10.5px] text-safelight-300">
              {STYLE_LABEL[output.style]}
            </span>
            <span className="tc">
              {output.shots.length} shot{output.shots.length === 1 ? "" : "s"}
            </span>
            {output.totalEstUsd !== undefined && (
              <span className="font-mono text-[11px] tabular-nums text-bone-300">
                ≈ {formatUsd(output.totalEstUsd)}
              </span>
            )}
            {output.totalEstUsd !== undefined && balanceUsd !== null && (
              <span
                className={cn(
                  "rounded-chip px-1.5 py-0.5 text-[10.5px]",
                  covered
                    ? "bg-green-tint text-green"
                    : "bg-rec-tint text-rec-400",
                )}
                title={
                  covered
                    ? `Balance ${formatUsd(balanceUsd)} covers the estimate`
                    : `Balance ${formatUsd(balanceUsd)} is below the estimate — top up before generating`
                }
              >
                {covered ? "covers ✓" : "top up needed"}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ordered shot rows */}
      <ol className="mt-2.5 space-y-1">
        {output.shots.map((shot) => {
          const status = shotStatus(shot);
          const promptOpen = openPrompt === shot.shotId;
          return (
            <li key={shot.shotId} className="rounded-control bg-inset px-2 py-1.5">
              <button
                type="button"
                aria-expanded={promptOpen}
                onClick={() => setOpenPrompt(promptOpen ? null : shot.shotId)}
                className="flex w-full items-center gap-2 text-left"
              >
                <span className="grid size-5 shrink-0 place-items-center rounded-md bg-safelight-950/60 font-mono text-[10.5px] font-semibold tabular-nums text-safelight-300">
                  {shot.order}
                </span>
                <span className="shrink-0 text-ink-3">{ROOM_ICONS[shot.roomType]}</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-bone-100">
                  {shot.roomLabel}
                </span>
                <span className="shrink-0 rounded-chip bg-hover-2 px-1.5 py-0.5 text-[10.5px] text-ink-2">
                  {SHOT_TYPE_LABEL[shot.shotType]}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink-3">
                  {shot.durationSec}s
                </span>
                <span
                  className="hidden shrink-0 font-mono text-[10.5px] text-ink-3 sm:inline"
                  title={shot.atlasModel}
                >
                  {shortModelName(shot.atlasModel)}
                </span>
                <span className="w-12 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-bone-300">
                  {shot.estUsd !== undefined ? formatUsd(shot.estUsd) : "—"}
                </span>
                <ShotStatusChip status={status} />
                <ChevronDown
                  className={cn(
                    "size-3 shrink-0 text-ink-3 transition-transform duration-150",
                    promptOpen && "rotate-180",
                  )}
                />
              </button>
              {promptOpen && (
                <p className="mt-1.5 max-h-32 overflow-y-auto border-l border-line pl-2.5 font-mono text-[10.5px] leading-[1.6] whitespace-pre-wrap text-ink-2">
                  {shot.prompt}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      {/* dispatch */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void generateAll()}
          disabled={dispatching || allDone || queueMissing}
          className={cn(
            "flex items-center gap-2 rounded-chip px-3 py-1.5 text-[12px] font-medium transition-colors",
            allDone
              ? "bg-green-tint text-green"
              : "bg-safelight-500 text-ink-950 shadow-glow hover:bg-safelight-400",
            "disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none",
          )}
        >
          {dispatching ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : allDone ? (
            <Check className="size-3.5" />
          ) : (
            <Clapperboard className="size-3.5" />
          )}
          {dispatching
            ? "queuing…"
            : allDone
              ? "tour queued"
              : `Generate all (${output.shots.length})`}
        </button>

        {queueMissing && (
          <span className="inline-flex items-center gap-1.5 rounded-chip bg-rec-tint px-2 py-0.5 text-[11px] text-rec-400">
            <TriangleAlert className="size-3" />
            queue unavailable
          </span>
        )}
        {blockedMsg && (
          <span className="inline-flex items-center gap-1.5 rounded-chip bg-safelight-950/60 px-2 py-0.5 text-[11px] text-safelight-300">
            <TriangleAlert className="size-3" />
            {blockedMsg}
          </span>
        )}
        {dispatched && !queueMissing && activeCount > 0 && (
          <span className="tc inline-flex items-center gap-1.5 text-accent">
            <span className="size-1.5 animate-rec-pulse rounded-full bg-red" />
            {activeCount} in flight
          </span>
        )}
        {doneCount > 0 && doneCount < output.shots.length && (
          <span className="tc text-green">
            {doneCount}/{output.shots.length} rendered
          </span>
        )}
        {failedCount > 0 && (
          <span className="tc text-rec-400">{failedCount} failed — retry from the tour panel</span>
        )}
        {activeCount === 0 && doneCount === 0 && !dispatched && !queueMissing && (
          <span className="tc hidden sm:inline">
            one Atlas render at a time · drafts at {output.shots[0]?.resolution ?? "480p"}
          </span>
        )}
      </div>
    </div>
  );
}

/** Per-shot status chip — mirrors RowStatus's darkroom language. */
function ShotStatusChip({ status }: { status: TourShotStatus }) {
  switch (status) {
    case "submitting":
      return <span className="tc w-16 shrink-0 text-ink-2">sending…</span>;
    case "queued":
    case "rendering":
      return (
        <span className="tc flex w-16 shrink-0 items-center gap-1 text-accent">
          <span className="size-1.5 animate-rec-pulse rounded-full bg-red" />
          {status === "queued" ? "queued" : "render"}
        </span>
      );
    case "completed":
      return (
        <span className="tc w-16 shrink-0 text-green" title="Rendered — on the canvas">
          ✓ done
        </span>
      );
    case "failed":
      return <span className="tc w-16 shrink-0 text-rec-400">failed</span>;
    case "skipped":
      return <span className="tc w-16 shrink-0 text-ink-3">skipped</span>;
    default:
      return (
        <span className="tc flex w-16 shrink-0 items-center gap-1 text-ink-3" title="Planned">
          <CircleHelp className="size-3" />
          plan
        </span>
      );
  }
}
