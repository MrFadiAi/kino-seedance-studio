"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Film, GripVertical, Loader2, Music, X } from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { cn, formatUsd, playableMediaUrl } from "@/lib/utils";

/**
 * The Sequencer: pick completed takes in tour order and stitch them into one
 * MP4 (optionally mixed under a voiceover / music audio asset).
 */
export function SequencePanel({ onClose }: { onClose: () => void }) {
  const workspace = useStudio(activeWorkspaceSelector);
  const [order, setOrder] = useState<string[]>([]);
  const [title, setTitle] = useState("hotel-tour");
  const [audioAssetId, setAudioAssetId] = useState("");
  const [volume, setVolume] = useState(0.9);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const completed = useMemo(
    () => (workspace?.jobs ?? []).filter((j) => j.status === "completed" && j.videoUrl),
    [workspace],
  );
  const audioAssets = useMemo(
    () => (workspace?.assets ?? []).filter((a) => a.kind === "audio" && a.url),
    [workspace],
  );
  const ordered = order
    .map((id) => completed.find((j) => j.id === id))
    .filter((j): j is NonNullable<typeof j> => Boolean(j));

  if (!workspace) return null;

  function toggle(id: string) {
    setOrder((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function move(index: number, delta: number) {
    setOrder((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function render() {
    if (ordered.length < 2 || rendering) return;
    setRendering(true);
    setError(null);
    try {
      const audio = audioAssets.find((a) => a.id === audioAssetId);
      const res = await fetch("/api/video/sequence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: ordered.map((j) => j.videoUrl),
          title,
          audioUrl: audio?.url,
          audioVolume: volume,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error ?? `Sequencing failed (${res.status}).`);
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${title || "kino-tour"}.mp4`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sequencing failed.");
    } finally {
      setRendering(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-ink-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Sequencer"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Film className="size-4 text-safelight-400" />
          <h2 className="font-display text-lg italic text-bone-50">Sequencer</h2>
          <span className="tc">stitch takes into one tour video</span>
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
          {/* Selection order */}
          <section>
            <h3 className="tc mb-2">tour order</h3>
            {ordered.length === 0 ? (
              <div className="rounded-md border border-dashed border-line px-4 py-5 text-center">
                <p className="tc text-ink-3">tour order empty</p>
                <p className="mt-1.5 text-xs leading-relaxed text-bone-500">
                  Click takes below to build the tour — they stitch top to bottom.
                </p>
              </div>
            ) : (
              <ol className="space-y-1.5">
                {ordered.map((job, i) => (
                  <li
                    key={job.id}
                    className="group flex items-center gap-2 rounded-md border border-line-strong bg-inset px-2 py-1.5 transition-colors hover:border-safelight-600/60 hover:bg-hover"
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-safelight-950/60 font-mono text-[11px] font-semibold tabular-nums text-safelight-300">
                      {i + 1}
                    </span>
                    <GripVertical className="size-3.5 shrink-0 text-ink-3 transition-colors group-hover:text-safelight-500" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-xs text-bone-100">
                      {job.prompt.slice(0, 80) || job.route}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider tabular-nums text-ink-3">
                      {Math.round(job.durationSec ?? job.params.duration)}s
                    </span>
                    {job.costUsd !== undefined && (
                      <span className="shrink-0 rounded border border-safelight-500/30 bg-safelight-950/50 px-1 py-0.5 font-mono text-[10px] tabular-nums text-safelight-300" title="Actual amount charged for this take">
                        {formatUsd(job.costUsd)}
                      </span>
                    )}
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
                      <button
                        type="button"
                        aria-label="Remove"
                        onClick={() => toggle(job.id)}
                        className="grid size-6 place-items-center rounded text-ink-3 transition-colors hover:bg-hover-2 hover:text-rec-400"
                      >
                        <X className="size-3.5" />
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Available takes */}
          <section>
            <h3 className="tc mb-2">completed takes ({completed.length})</h3>
            {completed.length === 0 ? (
              <div className="rounded-md border border-dashed border-line px-4 py-5 text-center">
                <p className="tc text-ink-3">no completed takes</p>
                <p className="mt-1.5 text-xs leading-relaxed text-bone-500">
                  Generate takes in the Studio tab, then come back to stitch them.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {completed.map((job) => {
                  const picked = order.includes(job.id);
                  return (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => toggle(job.id)}
                      className={cn(
                        "group flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors",
                        picked
                          ? "border-safelight-500/80 bg-safelight-950/50 text-safelight-300"
                          : "border-line-strong bg-inset text-bone-300 hover:border-ink-600 hover:bg-hover",
                      )}
                    >
                      {job.posterUrl || job.videoUrl ? (
                        job.posterUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={job.posterUrl} alt="" className="h-8 w-14 shrink-0 rounded border border-line object-cover" />
                        ) : (
                          <video src={playableMediaUrl(job.videoUrl)} muted className="h-8 w-14 shrink-0 rounded border border-line object-cover" preload="metadata" />
                        )
                      ) : null}
                      <span className="min-w-0 flex-1 truncate">{job.prompt.slice(0, 70) || job.route}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider tabular-nums text-ink-3">
                        {Math.round(job.durationSec ?? job.params.duration)}s
                      </span>
                      {picked && (
                        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-safelight-500 font-mono text-[10px] font-bold tabular-nums text-ink-950" title="Position in tour order">
                          {order.indexOf(job.id) + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Audio */}
          <section className="space-y-2">
            <h3 className="tc flex items-center gap-1.5">
              <Music className="size-3.5 text-safelight-400" />
              narration / music (optional)
            </h3>
            {audioAssets.length === 0 ? (
              <p className="text-xs leading-relaxed text-bone-500">
                No audio assets yet. Ask the director: “write and generate a voiceover
                for this tour” — it lands here automatically.
              </p>
            ) : (
              <div className="flex items-center gap-2">
                <select
                  value={audioAssetId}
                  onChange={(e) => setAudioAssetId(e.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-line-strong bg-inset px-2 py-1.5 text-xs text-bone-100 focus:border-safelight-600 focus:outline-none"
                >
                  <option value="">no audio</option>
                  {audioAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <label className="tc flex items-center gap-1.5">
                  vol
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.1}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-20 accent-safelight-500"
                  />
                </label>
              </div>
            )}
          </section>
        </div>

        <div className="flex items-center gap-3 border-t border-line bg-ink-850/60 px-4 py-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="tour file name"
            className="w-40 rounded-md border border-line-strong bg-inset px-2.5 py-1.5 text-xs text-bone-100 placeholder:text-ink-3 focus:border-safelight-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void render()}
            disabled={ordered.length < 2 || rendering}
            className="flex items-center gap-2 rounded-md bg-safelight-500 px-4 py-1.5 text-xs font-medium text-ink-950 shadow-[0_0_14px_rgba(245,158,27,0.25)] transition-colors hover:bg-safelight-400 disabled:opacity-40 disabled:shadow-none"
          >
            {rendering ? <Loader2 className="size-3.5 animate-spin" /> : <Film className="size-3.5" />}
            {rendering ? "stitching…" : `Render tour (${ordered.length})`}
          </button>
          {ordered.length < 2 && !rendering && (
            <span className="hidden sm:inline font-mono text-[10.4px] uppercase tracking-[0.14em] text-ink-3">
              pick at least 2 takes
            </span>
          )}
          {error && <span className="max-w-56 truncate text-xs text-rec-400" title={error}>{error}</span>}
        </div>
      </div>
    </div>
  );
}
