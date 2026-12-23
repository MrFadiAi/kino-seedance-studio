"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Copy,
  Download,
  Link2,
  LinkIcon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Smartphone,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
  ArrowRightToLine,
  BookmarkPlus,
} from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { finishJob, retryJob, freshJobUrl } from "@/lib/jobs";
import { cn, formatElapsed, formatUsd, playableMediaUrl, timecode } from "@/lib/utils";

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];

// ── Edit-bay height (persisted) ─────────────────────────────────────────────

const BAY_HEIGHT_KEY = "kino-editbay-height";
const BAY_HEIGHT_DEFAULT = 290;
const clampBayHeight = (v: number) => Math.max(150, Math.min(640, v));

function loadBayHeight(): number {
  const raw = Number(localStorage.getItem(BAY_HEIGHT_KEY));
  return Number.isFinite(raw) && raw >= 150 ? clampBayHeight(raw) : BAY_HEIGHT_DEFAULT;
}

export function EditorDock() {
  const workspace = useStudio(activeWorkspaceSelector);
  const selectedJobId = useStudio((s) => s.selectedJobId);
  const toggleEditor = useStudio((s) => s.toggleEditor);
  const selectJob = useStudio((s) => s.selectJob);
  const removeJob = useStudio((s) => s.removeJob);
  const setComposerDraft = useStudio((s) => s.setComposerDraft);
  const addAsset = useStudio((s) => s.addAsset);

  const job = workspace?.jobs.find((j) => j.id === selectedJobId);

  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [inPoint, setInPoint] = useState(0);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1);
  const [loopSelection, setLoopSelection] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [finishTier, setFinishTier] = useState("720p");
  const [busyAction, setBusyAction] = useState<"chain" | "crop" | "finish" | "download" | null>(null);
  const [bayHeight, setBayHeight] = useState(loadBayHeight);
  useEffect(() => {
    try {
      localStorage.setItem(BAY_HEIGHT_KEY, String(bayHeight));
    } catch {
      // cosmetic
    }
  }, [bayHeight]);

  const setComposerAssets = useStudio((s) => s.setComposerAssets);

  // Reset transport when a different take is selected.
  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setInPoint(0);
    setOutPoint(null);
    setSpeed(1);
    setLoopSelection(false);
    setNotice(null);
  }, [selectedJobId]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
  }, [speed, job?.id]);

  if (!workspace) return null;

  if (!job) {
    return (
      <div className="flex h-16 shrink-0 items-center justify-between border-t border-line bg-ink-900 px-4">
        <span className="tc">select a take on the canvas to edit</span>
        <button
          type="button"
          onClick={toggleEditor}
          className="rounded-md p-1.5 text-ink-3 transition-colors hover:bg-hover hover:text-bone-100"
          aria-label="Hide editor"
        >
          <ChevronDown className="size-4" />
        </button>
      </div>
    );
  }

  const busy = job.status === "queued" || job.status === "rendering";
  const effectiveOut = outPoint ?? duration;
  const canPlay = job.status === "completed" && Boolean(job.videoUrl);

  function step(frames: number) {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setPlaying(false);
    video.currentTime = Math.max(
      0,
      Math.min(video.duration || 0, video.currentTime + frames / 30),
    );
  }

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  function seekTo(t: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = t;
    setCurrent(t);
  }

  return (
    <section
      className="relative flex shrink-0 flex-col border-t border-line bg-ink-900"
      style={{ height: bayHeight }}
    >
      {/* Top-edge resize handle — drag up to grow the bay, double-click to reset. */}
      <div
        role="separator"
        aria-orientation="horizontal"
        title="drag to resize · double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          const y0 = e.clientY;
          const h0 = bayHeight;
          const move = (ev: PointerEvent) =>
            setBayHeight(clampBayHeight(h0 - (ev.clientY - y0)));
          const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
          };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        }}
        onDoubleClick={() => setBayHeight(BAY_HEIGHT_DEFAULT)}
        className="group absolute left-0 right-0 top-0 z-20 h-1.5 -translate-y-px cursor-row-resize touch-none"
      >
        <div className="h-full w-full rounded-full transition-colors group-hover:bg-safelight-600/50" />
      </div>

      {/* Slate header */}
      <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-line px-3">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-safelight-400">
          <Scissors className="size-3.5" />
          Edit bay
        </span>
        <span
          className="shrink-0 rounded-md border border-line-strong bg-inset px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-safelight-400/90"
          title="Take id"
        >
          take-{job.id.slice(0, 6)}
        </span>
        <span className="truncate text-xs text-bone-300">
          {job.route.replace(/-/g, " ")} · {job.params.aspectRatio} · {job.params.duration}s ·{" "}
          {job.params.resolution.toUpperCase()}
          {job.params.seed !== undefined && job.params.seed !== -1
            ? ` · seed ${job.params.seed}`
            : ""}
        </span>
        {job.costUsd !== undefined && (
          <span
            className="shrink-0 rounded-md border border-safelight-500/30 bg-safelight-950/50 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-safelight-300"
            title="Actual amount charged for this take"
          >
            {formatUsd(job.costUsd)}
          </span>
        )}
        {job.renderMs !== undefined && (
          <span
            className="shrink-0 rounded-md border border-line-strong bg-inset px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ink-2"
            title="Time from submit to finished render"
          >
            render {formatElapsed(job.renderMs)}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            aria-label="Close editor"
            onClick={() => selectJob(null)}
            className="rounded-md p-1 text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100"
          >
            ×
          </button>
          <button
            type="button"
            aria-label="Collapse editor"
            onClick={toggleEditor}
            className="rounded-md p-1 text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100"
          >
            <ChevronDown className="size-4" />
          </button>
        </div>
      </div>
      <div className="sprockets mx-3 h-1.5 shrink-0 opacity-40" aria-hidden />

      {busy ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <div className="relative size-12">
            <div className="absolute inset-0 rounded-full border-2 border-ink-600" />
            <div className="absolute inset-0 animate-leader rounded-full border-2 border-transparent border-t-safelight-400" />
          </div>
          <span className="flex items-center font-mono text-[10.4px] uppercase tracking-[0.14em] text-safelight-400">
            {job.status === "queued" ? "queued at the lab" : "developing footage…"}
          </span>
          <p className="max-w-md truncate px-6 text-center text-xs text-ink-3">
            {job.prompt.slice(0, 160)}
          </p>
        </div>
      ) : job.status === "failed" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="max-w-lg text-sm leading-relaxed text-rec-400">
            {job.error ?? "This take failed."}
          </p>
          <button
            type="button"
            onClick={() => void retryJob(job)}
            className="flex items-center gap-1.5 rounded-md border border-rec-500/40 bg-rec-900/20 px-3 py-1.5 text-xs text-rec-400 transition-colors hover:bg-rec-900/50 hover:text-bone-100"
          >
            <RotateCcw className="size-3.5" /> Reshoot
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Player column */}
          <div className="flex min-w-0 flex-1 flex-col p-3">
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-line bg-ink-950 shadow-[inset_0_0_24px_rgba(0,0,0,0.45)]">
              {canPlay && job.videoUrl ? (
                <video
                  ref={videoRef}
                  src={playableMediaUrl(job.videoUrl)}
                  playsInline
                  preload="auto"
                  className="max-h-full max-w-full"
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    setDuration(v.duration || 0);
                    v.playbackRate = speed;
                  }}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget;
                    setCurrent(v.currentTime);
                    if (
                      loopSelection &&
                      effectiveOut > inPoint &&
                      v.currentTime >= effectiveOut
                    ) {
                      v.currentTime = inPoint;
                    }
                  }}
                  onEnded={() => setPlaying(false)}
                />
              ) : (
                <span className="tc">no footage yet</span>
              )}
            </div>

            {/* Transport */}
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Frame back"
                onClick={() => step(-1)}
                className="grid size-7 place-items-center rounded-md text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300"
              >
                <SkipBack className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label={playing ? "Pause" : "Play"}
                onClick={togglePlay}
                className="grid size-9 place-items-center rounded-full bg-safelight-500 text-ink-950 shadow-[0_0_14px_rgba(245,158,27,0.3)] transition-colors hover:bg-safelight-400"
              >
                {playing ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4" />
                )}
              </button>
              <button
                type="button"
                aria-label="Frame forward"
                onClick={() => step(1)}
                className="grid size-7 place-items-center rounded-md text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300"
              >
                <SkipForward className="size-3.5" />
              </button>

              <span className="ml-1.5 rounded-md border border-line-strong bg-inset px-2 py-1 font-mono text-xs tabular-nums text-bone-100">
                {timecode(current)} <span className="text-ink-3">/ {timecode(duration)}</span>
              </span>

              <div className="relative mx-1.5 h-2 flex-1 cursor-pointer rounded-full bg-ink-800">
                {effectiveOut > inPoint && (
                  <div
                    className="absolute inset-y-0 rounded-full bg-safelight-600/30"
                    style={{
                      left: `${(inPoint / (duration || 1)) * 100}%`,
                      width: `${((effectiveOut - inPoint) / (duration || 1)) * 100}%`,
                    }}
                  />
                )}
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-safelight-500"
                  style={{ width: `${(current / (duration || 1)) * 100}%` }}
                />
                <button
                  type="button"
                  aria-label="Seek"
                  className="absolute inset-0"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    seekTo(((e.clientX - rect.left) / rect.width) * (duration || 0));
                  }}
                />
              </div>

              <select
                aria-label="Playback speed"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="h-7 rounded-md border border-line-strong bg-inset px-1 font-mono text-[11px] text-bone-300 focus:border-safelight-600 focus:outline-none"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </div>

            {/* Trim controls */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <TrimButton
                label="set in"
                value={timecode(inPoint)}
                onClick={() => setInPoint(current)}
              />
              <TrimButton
                label="set out"
                value={timecode(effectiveOut)}
                onClick={() => setOutPoint(current)}
              />
              <TrimButton
                label="reset"
                onClick={() => {
                  setInPoint(0);
                  setOutPoint(null);
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setLoopSelection((v) => !v);
                  if (!loopSelection) seekTo(inPoint);
                }}
                className={cn(
                  "h-7 rounded-md border px-2.5 text-xs font-medium transition-colors",
                  loopSelection
                    ? "border-safelight-500/70 bg-safelight-950/50 text-safelight-300"
                    : "border-line-strong text-ink-2 hover:border-ink-600 hover:text-bone-100",
                )}
              >
                Loop selection
              </button>
              {notice && <span className="text-xs text-print-400">{notice}</span>}
            </div>
          </div>

          {/* Actions column */}
          <div className="flex w-64 shrink-0 flex-col gap-2 overflow-y-auto border-l border-ink-800 p-3">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-safelight-400">
              Hand it back to the director
            </p>
            <DockAction
              icon={<Wand2 className="size-3.5" />}
              label="Refine this take"
              hint="Ask for a partial re-render"
              onClick={() =>
                setComposerDraft(
                  `Refine the video [video:${job.id}] with an edit pass. The change: `,
                )
              }
            />
            <DockAction
              icon={<ArrowRightToLine className="size-3.5" />}
              label="Extend this take"
              hint="Continue the action forward"
              onClick={() =>
                setComposerDraft(
                  `Extend the video [video:${job.id}] forward. Continue with: `,
                )
              }
            />
            <DockAction
              icon={<BookmarkPlus className="size-3.5" />}
              label="Use as reference"
              hint="Register as an asset for omni-reference"
              onClick={() => {
                if (!job.videoUrl) return;
                addAsset(workspace.id, {
                  kind: "video",
                  name: `take-${job.id.slice(0, 6)}`,
                  url: job.videoUrl,
                });
                setNotice("registered — the director can reference it");
                window.setTimeout(() => setNotice(null), 2500);
              }}
            />

            {/* Finish pass */}
            <p className="tc mt-1">finish &amp; deliver</p>
            <div className="flex items-center">
              <select
                aria-label="Finish quality"
                value={finishTier}
                onChange={(e) => setFinishTier(e.target.value)}
                className="h-8 rounded-l-md border border-line-strong bg-inset px-1.5 font-mono text-[11px] text-bone-300 focus:border-safelight-600 focus:outline-none"
              >
                {(job.provider === "atlas"
                  ? ["720p", "720p-esr", "4k-esr"]
                  : ["720p", "1080p"]
                ).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busyAction === "finish"}
                onClick={() => {
                  setBusyAction("finish");
                  void finishJob(job, finishTier)
                    .then((id) => useStudio.getState().selectJob(id))
                    .finally(() => setBusyAction(null));
                }}
                className="flex h-8 items-center gap-1.5 rounded-r-md border border-l-0 border-safelight-600/60 bg-safelight-950/40 px-2.5 text-xs font-medium text-safelight-300 transition-colors hover:bg-safelight-950 disabled:opacity-50"
              >
                <Sparkles className="size-3.5" />
                {busyAction === "finish" ? "firing…" : "Finish"}
              </button>
            </div>

            <DockAction
              icon={<LinkIcon className="size-3.5" />}
              label={busyAction === "chain" ? "extracting frame…" : "Chain next from last frame"}
              hint="Literal continuity: next shot starts on this take's final frame"
              onClick={() => {
                if (!job.videoUrl || busyAction) return;
                setBusyAction("chain");
                void fetch("/api/video/last-frame", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ videoUrl: job.videoUrl }),
                })
                  .then((r) => r.json())
                  .then(async (d: { dataUrl?: string; error?: string }) => {
                    if (!d.dataUrl) throw new Error(d.error ?? "Extraction failed.");
                    const asset = useStudio.getState().addAsset(workspace.id, {
                      kind: "image",
                      name: `last-frame-${job.id.slice(0, 6)}.png`,
                      dataUrl: d.dataUrl,
                    });
                    setComposerAssets([asset.id]);
                    setComposerDraft(
                      "Continue the stabilized walkthrough from this last frame — glide smoothly into the next space (no footsteps, locked horizon): ",
                    );
                    setNotice("last frame attached — brief the next space");
                    window.setTimeout(() => setNotice(null), 2500);
                  })
                  .catch((err: unknown) => {
                    setNotice(err instanceof Error ? err.message : "Extraction failed.");
                    window.setTimeout(() => setNotice(null), 3000);
                  })
                  .finally(() => setBusyAction(null));
              }}
            />

            <DockAction
              icon={<Smartphone className="size-3.5" />}
              label={busyAction === "crop" ? "rendering 9:16…" : "9:16 social cut"}
              hint="Center-crop 1080×1920 for Reels/TikTok"
              onClick={() => {
                if (!job.videoUrl || busyAction) return;
                setBusyAction("crop");
                void fetch("/api/video/crop", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ videoUrl: job.videoUrl, title: `take-${job.id.slice(0, 6)}` }),
                })
                  .then(async (r) => {
                    if (!r.ok) {
                      const d = (await r.json().catch(() => ({}))) as { error?: string };
                      throw new Error(d.error ?? `Crop failed (${r.status}).`);
                    }
                    const blob = await r.blob();
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = `take-${job.id.slice(0, 6)}-9x16.mp4`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                    setNotice("9:16 cut downloaded");
                    window.setTimeout(() => setNotice(null), 2500);
                  })
                  .catch((err: unknown) => {
                    setNotice(err instanceof Error ? err.message : "Crop failed.");
                    window.setTimeout(() => setNotice(null), 3000);
                  })
                  .finally(() => setBusyAction(null));
              }}
            />

            <div className="my-1 h-px bg-ink-800" />

            <p className="tc">share</p>
            <button
              type="button"
              disabled={!job.videoUrl || busyAction === "download"}
              onClick={() => {
                if (!job.videoUrl) return;
                setBusyAction("download");
                void freshJobUrl(job)
                  .then((url) => url ?? job.videoUrl)
                  .then((url) =>
                    fetch("/api/video/download", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        videoUrl: url,
                        title: `take-${job.id.slice(0, 8)}`,
                      }),
                    }),
                  )
                  .then(async (r) => {
                    if (!r.ok) {
                      const d = (await r.json().catch(() => ({}))) as { error?: string };
                      throw new Error(d.error ?? `Download failed (${r.status}).`);
                    }
                    const blob = await r.blob();
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = `take-${job.id.slice(0, 8)}.mp4`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                  })
                  .catch((err: unknown) => {
                    setNotice(err instanceof Error ? err.message : "Download failed.");
                    window.setTimeout(() => setNotice(null), 3000);
                  })
                  .finally(() => setBusyAction(null));
              }}
              className={cn(
                "flex items-center gap-2 rounded-md border border-line-strong bg-inset/60 px-2.5 py-2 text-xs text-bone-300 transition-colors",
                job.videoUrl
                  ? "hover:border-safelight-600 hover:text-safelight-300"
                  : "pointer-events-none opacity-40",
              )}
            >
              <Download className="size-3.5" />
              {busyAction === "download" ? "downloading…" : "Download MP4"}
            </button>
            <DockAction
              icon={<Link2 className="size-3.5" />}
              label="Copy video URL"
              onClick={() => {
                if (!job.videoUrl) return;
                void navigator.clipboard.writeText(job.videoUrl);
                setNotice("url copied");
                window.setTimeout(() => setNotice(null), 2000);
              }}
            />
            <DockAction
              icon={<Copy className="size-3.5" />}
              label="Copy prompt"
              onClick={() => {
                void navigator.clipboard.writeText(job.prompt);
                setNotice("prompt copied");
                window.setTimeout(() => setNotice(null), 2000);
              }}
            />

            <div className="my-1 h-px bg-ink-800" />

            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-rec-400/70">
              reshoot or remove
            </p>
            <DockAction
              icon={<RotateCcw className="size-3.5" />}
              label="Reshoot (same prompt)"
              danger
              onClick={() => void retryJob(job)}
            />
            <DockAction
              icon={<Trash2 className="size-3.5" />}
              label="Delete take"
              danger
              onClick={() => removeJob(job.id)}
            />

            <details className="mt-1" open>
              <summary className="tc cursor-pointer list-none transition-colors hover:text-bone-300">
                final prompt
              </summary>
              <p className="mt-1.5 max-h-40 overflow-y-auto rounded-md border border-line bg-ink-950 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-bone-500">
                {job.prompt}
              </p>
            </details>
          </div>
        </div>
      )}
    </section>
  );
}

function TrimButton({
  label,
  value,
  onClick,
}: {
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-7 rounded-md border border-line-strong bg-inset px-2 font-mono text-[10px] uppercase tracking-wider text-ink-2 transition-colors hover:border-safelight-600 hover:text-bone-100"
    >
      {label}
      {value ? <span className="ml-1 normal-case tabular-nums text-safelight-400">{value}</span> : null}
    </button>
  );
}

function DockAction({
  icon,
  label,
  hint,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex items-start gap-2.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors",
        danger
          ? "border-line-strong bg-inset/60 text-bone-500 hover:border-rec-500/50 hover:bg-rec-900/20 hover:text-rec-400"
          : "border-line-strong bg-inset/60 text-bone-300 hover:border-safelight-600/70 hover:bg-hover hover:text-safelight-300",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border border-line-strong bg-inset transition-colors",
          danger
            ? "text-ink-2 group-hover:border-rec-500/40 group-hover:text-rec-400"
            : "text-ink-2 group-hover:border-safelight-600/50 group-hover:text-safelight-300",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-[10px] leading-snug text-ink-3">{hint}</span>}
      </span>
    </button>
  );
}
