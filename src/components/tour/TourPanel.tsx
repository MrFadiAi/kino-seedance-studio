"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bath,
  BedDouble,
  CookingPot,
  DoorOpen,
  Film,
  Loader2,
  Shapes,
  Sofa,
  TreePine,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { retryJob } from "@/lib/jobs";
import { cn, formatUsd, playableMediaUrl, shortModelName } from "@/lib/utils";
import type { Room, RoomType, ShotType, TourShot, TourShotStatus, VideoJob } from "@/lib/types";
import { loadTourQueue, type TourQueueModule } from "@/components/tour/TourCard";

/**
 * Tour assembly panel (spec §A.4) — SequencePanel's tour-aware sibling.
 * Pre-loads the director's plan order, reorders it (persisted via
 * updateTourShot), marks each shot's linked take with live job status, and
 * exports the completed tour as one MP4 (title card on, spec §G).
 */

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

type Job = VideoJob;

export function TourPanel({ onClose }: { onClose: () => void }) {
  const workspace = useStudio(activeWorkspaceSelector);
  const tour = workspace?.tour ?? null;

  // Plan order as shot ids — re-initialized per tour, reordered locally,
  // persisted into TourShot.order via updateTourShot.
  const [order, setOrder] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [exporting, setExporting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tour) return;
    setOrder([...tour.shots].sort((a, b) => a.order - b.order).map((s) => s.id));
    setTitle((t) => t || tour.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour?.id]);

  const shotById = useMemo(() => {
    const map = new Map<string, TourShot>();
    for (const s of tour?.shots ?? []) map.set(s.id, s);
    return map;
  }, [tour?.shots]);

  const jobById = useMemo(() => {
    const map = new Map<string, Job>();
    for (const j of workspace?.jobs ?? []) map.set(j.id, j);
    return map;
  }, [workspace?.jobs]);

  const roomById = useMemo(() => {
    const map = new Map<string, Room>();
    for (const r of workspace?.rooms ?? []) map.set(r.id, r);
    return map;
  }, [workspace?.rooms]);

  const ordered: { shot: TourShot; job?: Job }[] = order
    .map((id) => shotById.get(id))
    .filter((s): s is TourShot => Boolean(s))
    .map((shot) => ({ shot, job: shot.jobId ? jobById.get(shot.jobId) : undefined }));

  const completedUrls: string[] = [];
  for (const { job } of ordered) {
    if (job && job.status === "completed" && job.videoUrl) completedUrls.push(job.videoUrl);
  }

  if (!workspace) return null;

  function statusOf(shot: TourShot): TourShotStatus {
    const job = shot.jobId ? jobById.get(shot.jobId) : undefined;
    return (job?.status ?? shot.status) as TourShotStatus;
  }

  function move(index: number, delta: number) {
    setOrder((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      persistOrder(next);
      return next;
    });
  }

  /** Write new positions back into TourShot.order (only what changed). */
  function persistOrder(ids: string[]) {
    if (!workspace || !tour) return;
    const store = useStudio.getState();
    for (let i = 0; i < ids.length; i++) {
      const shot = shotById.get(ids[i]);
      if (shot && shot.order !== i + 1) {
        store.updateTourShot(workspace.id, shot.id, { order: i + 1 });
      }
    }
  }

  /** Failed shot → F7b's retryTourShot when landed, else re-fire + re-link. */
  async function retryShot(shot: TourShot) {
    if (retryingId || !workspace) return;
    setRetryingId(shot.id);
    setError(null);
    try {
      const queue: TourQueueModule | null = await loadTourQueue();
      if (queue?.retryTourShot) {
        await queue.retryTourShot(shot.id);
        return;
      }
      // Fallback until the queue lands: retryJob mints a NEW job id, so the
      // shot must be re-linked or it would keep watching the dead take.
      const job = shot.jobId ? jobById.get(shot.jobId) : undefined;
      if (!job) return;
      const newJobId = await retryJob(job);
      useStudio.getState().updateTourShot(workspace.id, shot.id, {
        jobId: newJobId,
        status: "submitting",
        error: undefined,
        costUsd: undefined,
        renderMs: undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetryingId(null);
    }
  }

  async function exportTour() {
    if (exporting || completedUrls.length < 2) return;
    setExporting(true);
    setError(null);
    try {
      const res = await fetch("/api/video/sequence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: completedUrls,
          title,
          titleCard: { title: tour?.title || title }, // spec §G — opening card
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error ?? `Export failed (${res.status}).`);
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${title || "kino-tour"}.mp4`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  const doneCount = ordered.filter((r) => statusOf(r.shot) === "completed").length;
  const failedCount = ordered.filter((r) => statusOf(r.shot) === "failed").length;
  const failedMessages = ordered
    .filter(({ shot }) => statusOf(shot) === "failed")
    .map(({ shot, job }) => shot.error ?? job?.error)
    .filter(Boolean)
    .slice(0, 2);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-ink-900 shadow-elev-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Tour assembly"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Film className="size-4 text-safelight-400" />
          <h2 className="font-display text-lg italic text-bone-50">Tour Assembly</h2>
          {tour && <span className="tc">plan order · one render in flight</span>}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto rounded-md p-1 text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="sprockets h-1.5 shrink-0 opacity-50" aria-hidden />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {!tour ? (
            <div className="rounded-md border border-dashed border-line px-4 py-8 text-center">
              <p className="tc text-ink-3">no tour plan yet</p>
              <p className="mt-1.5 text-xs leading-relaxed text-bone-500">
                Ask the director to “plan the tour” — the plan lands here with its
                shots, costs, and live render state.
              </p>
            </div>
          ) : (
            <section>
              <h3 className="tc mb-2">
                tour order ({doneCount}/{ordered.length} rendered
                {failedCount > 0 ? ` · ${failedCount} failed` : ""})
              </h3>
              {ordered.length === 0 ? (
                <div className="rounded-md border border-dashed border-line px-4 py-5 text-center">
                  <p className="tc text-ink-3">plan is empty</p>
                </div>
              ) : (
                <ol className="space-y-1.5">
                  {ordered.map(({ shot, job }, i) => {
                    const status = statusOf(shot);
                    const room = roomById.get(shot.roomId);
                    return (
                      <li
                        key={shot.id}
                        className={cn(
                          "group flex items-center gap-2 rounded-md border bg-inset px-2 py-1.5 transition-colors",
                          status === "failed"
                            ? "border-rec-400/40 hover:bg-hover"
                            : "border-line-strong hover:border-safelight-600/60 hover:bg-hover",
                        )}
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-safelight-950/60 font-mono text-[11px] font-semibold tabular-nums text-safelight-300">
                          {i + 1}
                        </span>
                        {job?.posterUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={job.posterUrl}
                            alt=""
                            className="h-8 w-14 shrink-0 rounded border border-line object-cover"
                          />
                        ) : job?.videoUrl && status === "completed" ? (
                          <video
                            src={playableMediaUrl(job.videoUrl)}
                            muted
                            className="h-8 w-14 shrink-0 rounded border border-line object-cover"
                            preload="metadata"
                          />
                        ) : (
                          <span className="grid size-14 shrink-0 place-items-center rounded border border-line bg-surface text-ink-3">
                            {ROOM_ICONS[room?.type ?? "other"]}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs text-bone-100">
                            {room?.label ?? shot.prompt.slice(0, 70)}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5">
                            <span className="rounded-chip bg-hover-2 px-1.5 text-[10px] text-ink-2">
                              {SHOT_TYPE_LABEL[shot.shotType]}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-ink-3">
                              {shot.durationSec}s · {shortModelName(shot.atlasModel)} ·{" "}
                              {shot.resolution}
                            </span>
                          </span>
                        </span>
                        {shot.jobId && (
                          <span
                            className="shrink-0 font-mono text-[10px] text-ink-3"
                            title={`Linked take ${shot.jobId}`}
                          >
                            take {shot.jobId.slice(0, 6)}
                          </span>
                        )}
                        {(job?.costUsd ?? shot.costUsd) !== undefined && (
                          <span
                            className="shrink-0 rounded border border-safelight-500/30 bg-safelight-950/50 px-1 py-0.5 font-mono text-[10px] tabular-nums text-safelight-300"
                            title="Actual amount charged for this take"
                          >
                            {formatUsd((job?.costUsd ?? shot.costUsd) as number)}
                          </span>
                        )}
                        <ShotStatusChip status={status} />
                        <span className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            aria-label="Move up"
                            title={i === 0 ? "Already first" : "Move up"}
                            disabled={i === 0}
                            onClick={() => move(i, -1)}
                            className="grid size-6 place-items-center rounded text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-ink-3"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Move down"
                            title={i === ordered.length - 1 ? "Already last" : "Move down"}
                            disabled={i === ordered.length - 1}
                            onClick={() => move(i, 1)}
                            className="grid size-6 place-items-center rounded text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-ink-3"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          {status === "failed" && (
                            <button
                              type="button"
                              onClick={() => void retryShot(shot)}
                              disabled={retryingId !== null}
                              className="rounded-chip border border-rec-400/40 px-2 py-0.5 text-[10.5px] text-rec-400 transition-colors hover:bg-rec-tint disabled:opacity-40"
                            >
                              {retryingId === shot.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                "Retry"
                              )}
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {failedMessages.length > 0 && (
                <p className="mt-2 font-mono text-[10.5px] leading-relaxed text-rec-400">
                  {failedMessages.join(" · ")}
                </p>
              )}
            </section>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-line bg-ink-850/60 px-4 py-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="tour file name"
            className="w-44 rounded-md border border-line-strong bg-inset px-2.5 py-1.5 text-xs text-bone-100 placeholder:text-ink-3 focus:border-safelight-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void exportTour()}
            disabled={completedUrls.length < 2 || exporting || !tour}
            className="flex items-center gap-2 rounded-md bg-safelight-500 px-4 py-1.5 text-xs font-medium text-ink-950 shadow-glow transition-colors hover:bg-safelight-400 disabled:opacity-40 disabled:shadow-none"
          >
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Film className="size-3.5" />}
            {exporting ? "stitching…" : `Export tour (${completedUrls.length})`}
          </button>
          {tour && completedUrls.length < 2 && !exporting && (
            <span className="hidden font-mono text-[10.4px] uppercase tracking-[0.14em] text-ink-3 sm:inline">
              export needs 2+ completed takes
            </span>
          )}
          {error && (
            <span className="max-w-56 truncate text-xs text-rec-400" title={error}>
              {error}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ShotStatusChip({ status }: { status: TourShotStatus }) {
  switch (status) {
    case "submitting":
      return <span className="tc shrink-0 text-ink-2">sending…</span>;
    case "queued":
    case "rendering":
      return (
        <span className="tc flex shrink-0 items-center gap-1 text-accent">
          <span className="size-1.5 animate-rec-pulse rounded-full bg-red" />
          {status === "queued" ? "queued" : "rendering"}
        </span>
      );
    case "completed":
      return <span className="tc shrink-0 text-green">✓ done</span>;
    case "failed":
      return <span className="tc shrink-0 text-rec-400">failed</span>;
    case "skipped":
      return <span className="tc shrink-0 text-ink-3">skipped</span>;
    default:
      return <span className="tc shrink-0 text-ink-3">planned</span>;
  }
}
