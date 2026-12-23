"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clapperboard,
  Download,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Type,
} from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { freshJobUrl } from "@/lib/jobs";
import { cn, playableMediaUrl, timecode } from "@/lib/utils";
import { EditTimeline } from "@/components/studio/EditTimeline";
import type { VideoJob } from "@/lib/types";

// ── Resizable layout (persisted per browser) ────────────────────────────────

const LAYOUT_DEFAULTS = { bin: 184, inspector: 250, timeline: 216 };
const LAYOUT_KEY = "kino-editor-layout";

function loadLayout(): { bin: number; inspector: number; timeline: number } {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (raw) return { ...LAYOUT_DEFAULTS, ...JSON.parse(raw) };
  } catch {
    // fall through to defaults
  }
  return { ...LAYOUT_DEFAULTS };
}

function persistLayout(l: { bin: number; inspector: number; timeline: number }): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(l));
  } catch {
    // cosmetic — ignore quota
  }
}

/**
 * A slim draggable divider. onDelta receives pixels since pointerdown;
 * double-click calls onReset. orientation picks the cursor + hit area.
 */
function DragHandle({
  orientation,
  onDelta,
  onReset,
  onDragStart,
}: {
  orientation: "vertical" | "horizontal";
  onDelta: (delta: number) => void;
  onReset: () => void;
  onDragStart?: () => void;
}) {
  const [active, setActive] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      onPointerDown={(e) => {
        e.preventDefault();
        onDragStart?.();
        const x0 = e.clientX;
        const y0 = e.clientY;
        setActive(true);
        const move = (ev: PointerEvent) => {
          onDelta(orientation === "vertical" ? ev.clientX - x0 : ev.clientY - y0);
        };
        const up = () => {
          setActive(false);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      onDoubleClick={onReset}
      title="drag to resize · double-click to reset"
      className={cn(
        "group relative z-10 shrink-0 touch-none select-none",
        orientation === "vertical" ? "w-1.5 cursor-col-resize" : "h-1.5 cursor-row-resize",
      )}
    >
      <div
        className={cn(
          "absolute inset-0 rounded-full transition-colors",
          active ? "bg-safelight-500" : "bg-transparent group-hover:bg-safelight-600/50",
        )}
      />
    </div>
  );
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** xfade transition menu (name → label). "cut" joins without a transition. */
const TRANSITIONS: { value: string; label: string }[] = [
  { value: "cut", label: "hard cut" },
  { value: "fade", label: "crossfade" },
  { value: "fadeblack", label: "dip to black" },
  { value: "dissolve", label: "dissolve" },
  { value: "wipeleft", label: "wipe left" },
  { value: "wiperight", label: "wipe right" },
  { value: "slideup", label: "slide up" },
  { value: "slidedown", label: "slide down" },
  { value: "circleopen", label: "circle open" },
  { value: "zoomin", label: "zoom in" },
  { value: "smoothleft", label: "smooth left" },
];

/**
 * The Editor tab — a CapCut-style cut page: media bin → timeline with
 * drag-trim clips → captions + voice → one rendered MP4.
 */
export function EditorTab() {
  const workspace = useStudio(activeWorkspaceSelector);
  const setActiveTab = useStudio((s) => s.setActiveTab);
  const addEditClip = useStudio((s) => s.addEditClip);
  const removeEditClip = useStudio((s) => s.removeEditClip);
  const moveEditClip = useStudio((s) => s.moveEditClip);
  const trimEditClip = useStudio((s) => s.trimEditClip);
  const setEditAudio = useStudio((s) => s.setEditAudio);
  const setEditTransition = useStudio((s) => s.setEditTransition);
  const addEditText = useStudio((s) => s.addEditText);
  const removeEditText = useStudio((s) => s.removeEditText);
  const setEditProject = useStudio((s) => s.setEditProject);

  const project = workspace?.editProject;
  const clips = project?.clips ?? [];
  const transition = project?.transition ?? "cut";
  const transitionDuration = project?.transitionDuration ?? 0.6;

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playPos, setPlayPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captionDraft, setCaptionDraft] = useState("");
  const [title, setTitle] = useState("kino-edit");
  const [rendering, setRendering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Resizable layout — bin | preview | inspector widths + timeline height.
  const [layout, setLayout] = useState(loadLayout);
  useEffect(() => persistLayout(layout), [layout]);
  // Base values captured at drag start so deltas stay accurate.
  const dragBase = useRef(layout);
  function beginDrag() {
    dragBase.current = layout;
  }

  // Crossfade-aware timeline geometry.
  const D = transition !== "cut" ? transitionDuration : 0;
  const { starts, totalDuration } = useMemo(() => {
    const starts: number[] = [];
    let t = 0;
    for (const c of clips) {
      starts.push(t);
      t += c.end - c.start - D;
    }
    return { starts, totalDuration: Math.max(0, t + (clips.length ? D : 0)) };
  }, [clips, D]);

  const activeIndex = useMemo(() => {
    for (let i = clips.length - 1; i >= 0; i--) {
      if (playPos >= starts[i]) return i;
    }
    return 0;
  }, [playPos, starts, clips.length]);
  const activeClip = clips[activeIndex];

  const audioAssets = useMemo(
    () => (workspace?.assets ?? []).filter((a) => a.kind === "audio" && a.url),
    [workspace],
  );
  const audioAsset = audioAssets.find((a) => a.id === project?.audioAssetId);

  const mediaBin = useMemo(() => {
    const jobs: VideoJob[] = (workspace?.jobs ?? []).filter(
      (j) => j.status === "completed" && j.videoUrl,
    );
    return jobs;
  }, [workspace]);

  // ── Sequential preview player ──
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeClip || !playing) return;
    const targetSrc = playableMediaUrl(activeClip.videoUrl) ?? activeClip.videoUrl;
    if (!v.src.endsWith(targetSrc)) {
      v.src = targetSrc;
      v.currentTime = activeClip.start + (playPos - starts[activeIndex]);
    }
    void v.play().catch(() => undefined);
    let raf = 0;
    const tick = () => {
      const clipStart = starts[activeIndex];
      const pos = clipStart + (v.currentTime - activeClip.start);
      if (pos >= totalDuration) {
        v.pause();
        setPlaying(false);
        setPlayPos(0);
        return;
      }
      setPlayPos(pos);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, activeIndex, activeClip?.id]);

  function seek(t: number) {
    const clamped = Math.max(0, Math.min(totalDuration, t));
    setPlayPos(clamped);
    const v = videoRef.current;
    if (v && activeClip) {
      const targetSrc = playableMediaUrl(activeClip.videoUrl) ?? activeClip.videoUrl;
      if (!v.src.endsWith(targetSrc)) v.src = targetSrc;
      v.currentTime = activeClip.start + (clamped - starts[activeIndex]);
    }
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (playing) {
      v.pause();
      setPlaying(false);
    } else {
      if (activeClip) {
        const targetSrc = playableMediaUrl(activeClip.videoUrl) ?? activeClip.videoUrl;
        if (!v.src.endsWith(targetSrc)) {
          v.src = targetSrc;
          v.currentTime = activeClip.start + (playPos - starts[activeIndex]);
        }
      }
      setPlaying(true);
    }
  }

  // Add from bin: refresh a possibly-expired URL, probe duration, place.
  async function addFromBin(job: VideoJob) {
    if (!workspace || !job.videoUrl) return;
    const url = (await freshJobUrl(job)) ?? job.videoUrl;
    const duration = await new Promise<number>((resolve) => {
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.onloadedmetadata = () => resolve(probe.duration || 6);
      probe.onerror = () => resolve(6);
      probe.src = playableMediaUrl(url) ?? url;
    });
    pushHistory();
    addEditClip(workspace.id, {
      videoUrl: url,
      name: job.prompt.slice(0, 26) || job.route,
      posterUrl: job.posterUrl,
      start: 0,
      end: Math.max(0.5, Number(duration.toFixed(2))),
    });
  }

  // ── Undo: snapshot the edit project before each mutation. ──
  const historyRef = useRef<NonNullable<typeof project>[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  function pushHistory() {
    if (!project) return;
    historyRef.current.push(JSON.parse(JSON.stringify(project)));
    if (historyRef.current.length > 40) historyRef.current.shift();
    setCanUndo(true);
  }
  function undo() {
    if (!workspace) return;
    const prev = historyRef.current.pop();
    if (prev) setEditProject(workspace.id, prev);
    setCanUndo(historyRef.current.length > 0);
  }

  // ── Keyboard shortcuts: space = play, I/O = trim at playhead, Del = remove,
  // Ctrl+Z = undo. Ignored while typing. ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
        return;
      }
      const selected = clips.find((c) => c.id === selectedClipId);
      if (!selected || !workspace) return;
      if (e.key === "i" || e.key === "I") {
        const idx = clips.findIndex((c) => c.id === selected.id);
        const src = selected.start + Math.max(0, playPos - starts[idx]);
        pushHistory();
        trimEditClip(workspace.id, selected.id, Math.min(src, selected.end - 0.3), selected.end);
      } else if (e.key === "o" || e.key === "O") {
        const idx = clips.findIndex((c) => c.id === selected.id);
        const src = selected.start + Math.max(0, playPos - starts[idx]);
        trimEditClip(workspace.id, selected.id, selected.start, Math.max(src, selected.start + 0.3));
        pushHistory();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        pushHistory();
        removeEditClip(workspace.id, selected.id);
        setSelectedClipId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, starts, playPos, selectedClipId, workspace, playing]);

  async function render() {
    if (!workspace || clips.length === 0 || rendering) return;
    setRendering(true);
    setNotice(null);
    try {
      // Refresh possibly-expired take URLs before rendering.
      const jobList = workspace.jobs;
      const refreshedClips = await Promise.all(
        clips.map(async (c) => {
          const job = jobList.find((j) => j.videoUrl === c.videoUrl);
          const fresh = job ? await freshJobUrl(job) : undefined;
          return { ...c, videoUrl: fresh ?? c.videoUrl };
        }),
      );
      const res = await fetch("/api/video/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clips: refreshedClips.map((c) => ({ videoUrl: c.videoUrl, start: c.start, end: c.end })),
          transition,
          transitionDuration,
          audioUrl: audioAsset?.url,
          audioVolume: project?.audioVolume ?? 0.9,
          texts: project?.texts.map(({ text, from, to }) => ({ text, from, to })) ?? [],
          title,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error ?? `Render failed (${res.status}).`);
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${title || "kino-edit"}.mp4`;
      a.click();
      URL.revokeObjectURL(a.href);
      setNotice("rendered ✓");
      window.setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Render failed.");
      window.setTimeout(() => setNotice(null), 4000);
    } finally {
      setRendering(false);
    }
  }

  if (!workspace || !project) return null;
  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col p-3">
      <div className="flex min-h-0 flex-1">
        {/* Media bin */}
        <aside
          className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-ink-900"
          style={{ width: layout.bin }}
        >
          <div className="flex items-center gap-1.5 border-b border-line bg-surface px-3 py-2">
            <Clapperboard className="size-3.5 text-safelight-400" />
            <span className="tc">takes</span>
            <span className="tc ml-auto rounded bg-inset px-1.5 py-0.5 tabular-nums text-ink-3">
              {mediaBin.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
            {mediaBin.length === 0 && (
              <div className="rounded-md border border-dashed border-line px-2 py-4 text-center">
                <p className="tc text-ink-3">bin empty</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-bone-500">
                  No finished takes yet. Generate in the Studio tab first.
                </p>
              </div>
            )}
            {mediaBin.map((job) => (
              <button
                key={job.id}
                type="button"
                onClick={() => void addFromBin(job)}
                className="group flex w-full items-center gap-2 rounded-md border border-line-strong bg-inset p-1.5 text-left transition-colors hover:border-safelight-600/70 hover:bg-hover"
              >
                {job.posterUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={job.posterUrl} alt="" className="h-9 w-16 shrink-0 rounded border border-line object-cover" />
                ) : (
                  <video src={playableMediaUrl(job.videoUrl)} muted preload="metadata" className="h-9 w-16 shrink-0 rounded border border-line object-cover" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] text-bone-100">{job.prompt.slice(0, 40) || job.route}</span>
                  <span className="block truncate font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-3">
                    {job.params.resolution} · {job.route}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-3">
                  {Math.round(job.durationSec ?? job.params.duration)}s
                </span>
                <Plus className="size-3.5 shrink-0 text-ink-3 transition-colors group-hover:text-safelight-400" />
              </button>
            ))}
          </div>
        </aside>

        <DragHandle
          orientation="vertical"
          onDragStart={beginDrag}
          onDelta={(dx) => setLayout((l) => ({ ...l, bin: clamp(dragBase.current.bin + dx, 130, 420) }))}
          onReset={() => setLayout((l) => ({ ...l, bin: LAYOUT_DEFAULTS.bin }))}
        />

        {/* Preview */}
        <section className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-lg border border-line bg-ink-950">
          <video
            ref={videoRef}
            playsInline
            className="max-h-full max-w-full flex-1 rounded-md border border-line bg-black object-contain"
            onEnded={() => {
              // clip ended inside sequential play — the rAF loop advances pos
            }}
          />
          <div className="flex items-center gap-3 pb-1">
            <span className="tc hidden tabular-nums text-ink-3 md:inline">
              {activeClip ? `clip ${activeIndex + 1}/${clips.length}` : "no clips"}
            </span>
            <button
              type="button"
              onClick={togglePlay}
              disabled={clips.length === 0}
              className="grid size-9 place-items-center rounded-full bg-safelight-500 text-ink-950 shadow-[0_0_14px_rgba(245,158,27,0.3)] transition-colors hover:bg-safelight-400 disabled:opacity-40 disabled:shadow-none"
              aria-label={playing ? "Pause" : "Play"}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <span className="rounded-md border border-line-strong bg-inset px-2 py-1 font-mono text-xs tabular-nums text-bone-100">
              {timecode(playPos)} <span className="text-ink-3">/ {timecode(totalDuration)}</span>
            </span>
          </div>
        </section>

        <DragHandle
          orientation="vertical"
          onDragStart={beginDrag}
          onDelta={(dx) => setLayout((l) => ({ ...l, inspector: clamp(dragBase.current.inspector - dx, 210, 460) }))}
          onReset={() => setLayout((l) => ({ ...l, inspector: LAYOUT_DEFAULTS.inspector }))}
        />

        {/* Inspector */}
        <aside
          className="flex shrink-0 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line bg-ink-900 p-3"
          style={{ width: layout.inspector }}
        >
          {/* Selected clip */}
          <div className="space-y-1.5 pb-3">
            <h3 className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-safelight-400">
              <Scissors className="size-3" /> clip
            </h3>
            {selectedClip ? (
              <div className="space-y-1.5 rounded-md border border-line-strong bg-inset p-2">
                <p className="truncate text-xs text-bone-100">{selectedClip.name}</p>
                <div className="flex items-center gap-1.5">
                  <span className="tc w-8 shrink-0 text-ink-3">in</span>
                  <div className="flex flex-1 items-center overflow-hidden rounded-md border border-line-strong bg-ink-950/60">
                    <button type="button" aria-label="Trim in earlier" className="grid h-7 w-7 shrink-0 place-items-center text-sm text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start - 0.1, selectedClip.end)}>−</button>
                    <span className="flex-1 text-center font-mono text-xs tabular-nums text-bone-100">{selectedClip.start.toFixed(2)}s</span>
                    <button type="button" aria-label="Trim in later" className="grid h-7 w-7 shrink-0 place-items-center text-sm text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start + 0.1, selectedClip.end)}>+</button>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="tc w-8 shrink-0 text-ink-3">out</span>
                  <div className="flex flex-1 items-center overflow-hidden rounded-md border border-line-strong bg-ink-950/60">
                    <button type="button" aria-label="Trim out earlier" className="grid h-7 w-7 shrink-0 place-items-center text-sm text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start, selectedClip.end - 0.1)}>−</button>
                    <span className="flex-1 text-center font-mono text-xs tabular-nums text-bone-100">{selectedClip.end.toFixed(2)}s</span>
                    <button type="button" aria-label="Trim out later" className="grid h-7 w-7 shrink-0 place-items-center text-sm text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start, selectedClip.end + 0.1)}>+</button>
                  </div>
                </div>
                <p className="tc text-ink-3">len {(selectedClip.end - selectedClip.start).toFixed(2)}s — or drag the clip edges on the timeline</p>
              </div>
            ) : (
              <p className="tc text-ink-3">select a clip on the timeline</p>
            )}
          </div>

          {/* Transition */}
          <div className="space-y-1.5 py-3">
            <h3 className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-safelight-400">
              transition
            </h3>
            <select
              value={transition === "crossfade" ? "fade" : transition}
              onChange={(e) => setEditTransition(workspace.id, e.target.value, transitionDuration)}
              className="h-7 w-full rounded-md border border-line-strong bg-inset px-2 text-xs text-bone-100 focus:border-safelight-600 focus:outline-none"
            >
              {TRANSITIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            {transition !== "cut" && (
              <label className="tc flex items-center gap-2">
                len {transitionDuration.toFixed(1)}s
                <input
                  type="range" min={0.3} max={1.5} step={0.1}
                  value={transitionDuration}
                  onChange={(e) => setEditTransition(workspace.id, transition === "crossfade" ? "fade" : transition, Number(e.target.value))}
                  className="flex-1 accent-safelight-500"
                />
              </label>
            )}
          </div>

          {/* Voice / music */}
          <div className="space-y-1.5 py-3">
            <h3 className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-safelight-400">
              <Music className="size-3" /> voice
            </h3>
            {audioAssets.length === 0 ? (
              <p className="text-xs leading-relaxed text-bone-500">
                No audio yet — in the Studio tab ask the director to “write and
                generate a voiceover for this tour”.
              </p>
            ) : (
              <select
                value={project.audioAssetId ?? ""}
                onChange={(e) => setEditAudio(workspace.id, e.target.value || null)}
                className="h-7 w-full rounded-md border border-line-strong bg-inset px-2 text-xs text-bone-100 focus:border-safelight-600 focus:outline-none"
              >
                <option value="">no audio</option>
                {audioAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            )}
          </div>

          {/* Captions */}
          <div className="space-y-1.5 pt-3">
            <h3 className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-safelight-400">
              <Type className="size-3" /> captions
            </h3>
            <div className="flex gap-1">
              <input
                value={captionDraft}
                onChange={(e) => setCaptionDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && captionDraft.trim()) {
                    addEditText(workspace.id, {
                      text: captionDraft.trim().slice(0, 200),
                      from: playPos,
                      to: Math.min(totalDuration, playPos + 3),
                    });
                    setCaptionDraft("");
                  }
                }}
                placeholder="caption at playhead…"
                className="h-7 min-w-0 flex-1 rounded-md border border-line-strong bg-inset px-2 text-xs text-bone-100 placeholder:text-ink-3 focus:border-safelight-600 focus:outline-none"
              />
            </div>
            {project.texts.map((t) => (
              <div key={t.id} className="flex items-center gap-1.5 rounded-md border border-line-strong bg-inset px-2 py-1 transition-colors hover:border-ink-600">
                <span className="tc shrink-0 tabular-nums text-ink-3">{t.from.toFixed(1)}s</span>
                <span className="min-w-0 flex-1 truncate text-xs text-bone-100">{t.text}</span>
                <button type="button" aria-label="Remove caption" onClick={() => removeEditText(workspace.id, t.id)} className="text-ink-3 transition-colors hover:text-rec-400">
                  <Trash2 className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <DragHandle
        orientation="horizontal"
        onDragStart={beginDrag}
        onDelta={(dy) => setLayout((l) => ({ ...l, timeline: clamp(dragBase.current.timeline - dy, 130, 460) }))}
        onReset={() => setLayout((l) => ({ ...l, timeline: LAYOUT_DEFAULTS.timeline }))}
      />

      {/* Timeline */}
      {clips.length > 0 || mediaBin.length > 0 ? (
        <div className="flex shrink-0" style={{ height: layout.timeline }}>
          <EditTimeline
          clips={clips}
          texts={project.texts}
          audioName={audioAsset?.name ?? null}
          starts={starts}
          totalDuration={totalDuration}
          playPos={playPos}
          selectedClipId={selectedClipId}
          onSeek={seek}
          onSelectClip={setSelectedClipId}
          onTrim={(id, s, e) => trimEditClip(workspace.id, id, s, e)}
          onMove={(id, dir) => {
            const idx = clips.findIndex((c) => c.id === id);
            if (idx >= 0) moveEditClip(workspace.id, id, idx + dir);
          }}
          onRemove={(id) => {
            removeEditClip(workspace.id, id);
            if (selectedClipId === id) setSelectedClipId(null);
          }}
          />
        </div>
      ) : (
        <div className="flex h-24 shrink-0 items-center justify-center gap-4 rounded-lg border border-dashed border-line bg-ink-900/40">
          <div className="sprockets h-1.5 w-24 opacity-50" aria-hidden />
          <p className="text-sm text-bone-500">
            Generate takes in the Studio tab, then build your edit here.
          </p>
          <div className="sprockets h-1.5 w-24 opacity-50" aria-hidden />
        </div>
      )}

      {/* Export bar */}
      <div className="flex shrink-0 items-center gap-3 pt-1">
        <div className="flex items-center gap-1 rounded-lg border border-line-strong bg-surface p-1">
          <button
            type="button"
            onClick={() => setActiveTab("studio")}
            className="rounded-md px-2.5 py-1 text-xs text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300"
          >
            ← Studio
          </button>
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-md px-2.5 py-1 text-xs text-ink-2 transition-colors hover:bg-hover-2 hover:text-safelight-300 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-2"
          >
            Undo
          </button>
        </div>
        <span className="tc hidden lg:inline">
          space play · I/O trim · del remove · ctrl+z undo
        </span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="file name"
          className="ml-auto w-40 rounded-md border border-line-strong bg-inset px-2.5 py-1.5 text-xs text-bone-100 placeholder:text-ink-3 focus:border-safelight-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void render()}
          disabled={clips.length === 0 || rendering}
          className="flex items-center gap-2 rounded-md bg-safelight-500 px-4 py-1.5 text-xs font-medium text-ink-950 shadow-[0_0_14px_rgba(245,158,27,0.25)] transition-colors hover:bg-safelight-400 disabled:opacity-40 disabled:shadow-none"
        >
          {rendering ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {rendering ? "rendering…" : `Export ${clips.length}-clip edit`}
        </button>
        {notice && <span className="text-xs text-print-400">{notice}</span>}
      </div>
    </div>
  );
}
