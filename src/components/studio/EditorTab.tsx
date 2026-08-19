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
import { cn, timecode } from "@/lib/utils";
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
    if (!v.src.endsWith(activeClip.videoUrl)) {
      v.src = activeClip.videoUrl;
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
      if (!v.src.endsWith(activeClip.videoUrl)) v.src = activeClip.videoUrl;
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
      if (activeClip && !v.src.endsWith(activeClip.videoUrl)) {
        v.src = activeClip.videoUrl;
        v.currentTime = activeClip.start + (playPos - starts[activeIndex]);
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
      probe.src = url;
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
          className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900"
          style={{ width: layout.bin }}
        >
          <div className="flex items-center gap-1.5 border-b border-ink-700 px-3 py-2">
            <Clapperboard className="size-3.5 text-safelight-500" />
            <span className="tc text-bone-300">takes</span>
            <span className="tc ml-auto text-bone-600">{mediaBin.length}</span>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
            {mediaBin.length === 0 && (
              <p className="px-1 py-4 text-center text-xs leading-relaxed text-bone-600">
                No finished takes yet. Generate in the Studio tab first.
              </p>
            )}
            {mediaBin.map((job) => (
              <button
                key={job.id}
                type="button"
                onClick={() => void addFromBin(job)}
                className="group flex w-full items-center gap-2 rounded-md border border-ink-700 bg-ink-850 p-1.5 text-left transition-colors hover:border-safelight-600"
              >
                {job.posterUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={job.posterUrl} alt="" className="h-9 w-16 shrink-0 rounded object-cover" />
                ) : (
                  <video src={job.videoUrl} muted preload="metadata" className="h-9 w-16 shrink-0 rounded object-cover" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] text-bone-200">{job.prompt.slice(0, 40) || job.route}</span>
                  <span className="tc text-bone-600">{job.params.resolution} · {job.route}</span>
                </span>
                <Plus className="size-3.5 shrink-0 text-bone-600 group-hover:text-safelight-400" />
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
        <section className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-lg border border-ink-700 bg-ink-950">
          <video
            ref={videoRef}
            playsInline
            className="max-h-full max-w-full flex-1 rounded-md border border-ink-700 bg-black object-contain"
            onEnded={() => {
              // clip ended inside sequential play — the rAF loop advances pos
            }}
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              disabled={clips.length === 0}
              className="rounded-full bg-safelight-500 p-2.5 text-ink-950 transition-colors hover:bg-safelight-400 disabled:opacity-40"
              aria-label={playing ? "Pause" : "Play"}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <span className="tc tabular-nums text-bone-400">
              {timecode(playPos)} / {timecode(totalDuration)}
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
          className="flex shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 p-3"
          style={{ width: layout.inspector }}
        >
          {/* Selected clip */}
          <div className="space-y-1.5">
            <h3 className="tc flex items-center gap-1.5 text-safelight-500">
              <Scissors className="size-3" /> clip
            </h3>
            {selectedClip ? (
              <div className="space-y-1.5 rounded-md border border-ink-700 bg-ink-850 p-2">
                <p className="truncate text-xs text-bone-200">{selectedClip.name}</p>
                <div className="flex items-center gap-1">
                  <span className="tc w-8 text-bone-600">in</span>
                  <button type="button" className="rounded border border-ink-600 px-1.5 text-xs text-bone-300 hover:border-safelight-600" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start - 0.1, selectedClip.end)}>−</button>
                  <span className="tc flex-1 text-center tabular-nums text-bone-300">{selectedClip.start.toFixed(2)}s</span>
                  <button type="button" className="rounded border border-ink-600 px-1.5 text-xs text-bone-300 hover:border-safelight-600" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start + 0.1, selectedClip.end)}>+</button>
                </div>
                <div className="flex items-center gap-1">
                  <span className="tc w-8 text-bone-600">out</span>
                  <button type="button" className="rounded border border-ink-600 px-1.5 text-xs text-bone-300 hover:border-safelight-600" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start, selectedClip.end - 0.1)}>−</button>
                  <span className="tc flex-1 text-center tabular-nums text-bone-300">{selectedClip.end.toFixed(2)}s</span>
                  <button type="button" className="rounded border border-ink-600 px-1.5 text-xs text-bone-300 hover:border-safelight-600" onClick={() => trimEditClip(workspace.id, selectedClip.id, selectedClip.start, selectedClip.end + 0.1)}>+</button>
                </div>
                <p className="tc text-bone-600">len {(selectedClip.end - selectedClip.start).toFixed(2)}s — or drag the clip edges on the timeline</p>
              </div>
            ) : (
              <p className="tc text-bone-600">select a clip on the timeline</p>
            )}
          </div>

          {/* Transition */}
          <div className="space-y-1.5">
            <h3 className="tc text-safelight-500">transition</h3>
            <select
              value={transition === "crossfade" ? "fade" : transition}
              onChange={(e) => setEditTransition(workspace.id, e.target.value, transitionDuration)}
              className="w-full rounded border border-ink-600 bg-ink-850 px-2 py-1 text-xs text-bone-200 focus:border-safelight-600 focus:outline-none"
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
                  className="flex-1 accent-[#f59e1b]"
                />
              </label>
            )}
          </div>

          {/* Voice / music */}
          <div className="space-y-1.5">
            <h3 className="tc flex items-center gap-1.5 text-safelight-500">
              <Music className="size-3" /> voice
            </h3>
            {audioAssets.length === 0 ? (
              <p className="text-xs leading-relaxed text-bone-600">
                No audio yet — in the Studio tab ask the director to “write and
                generate a voiceover for this tour”.
              </p>
            ) : (
              <select
                value={project.audioAssetId ?? ""}
                onChange={(e) => setEditAudio(workspace.id, e.target.value || null)}
                className="w-full rounded border border-ink-600 bg-ink-850 px-2 py-1 text-xs text-bone-200"
              >
                <option value="">no audio</option>
                {audioAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            )}
          </div>

          {/* Captions */}
          <div className="space-y-1.5">
            <h3 className="tc flex items-center gap-1.5 text-safelight-500">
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
                className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-850 px-2 py-1 text-xs text-bone-100 placeholder:text-bone-600 focus:border-safelight-600 focus:outline-none"
              />
            </div>
            {project.texts.map((t) => (
              <div key={t.id} className="flex items-center gap-1.5 rounded border border-ink-700 bg-ink-850 px-2 py-1">
                <span className="tc shrink-0 text-bone-600">{t.from.toFixed(1)}s</span>
                <span className="min-w-0 flex-1 truncate text-xs text-bone-200">{t.text}</span>
                <button type="button" aria-label="Remove caption" onClick={() => removeEditText(workspace.id, t.id)} className="text-bone-600 hover:text-rec-400">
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
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-ink-700 text-sm text-bone-600">
          Generate takes in the Studio tab, then build your edit here.
        </div>
      )}

      {/* Export bar */}
      <div className="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setActiveTab("studio")}
          className="rounded-md border border-ink-600 px-3 py-1.5 text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300"
        >
          ← Studio
        </button>
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="rounded-md border border-ink-600 px-3 py-1.5 text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300 disabled:opacity-40"
        >
          Undo
        </button>
        <span className="tc hidden text-bone-700 lg:inline">
          space play · I/O trim · del remove · ctrl+z undo
        </span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="file name"
          className="w-40 rounded-md border border-ink-600 bg-ink-850 px-2.5 py-1.5 text-xs text-bone-100 focus:border-safelight-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void render()}
          disabled={clips.length === 0 || rendering}
          className="flex items-center gap-2 rounded-md bg-safelight-500 px-4 py-1.5 text-xs font-medium text-ink-950 transition-colors hover:bg-safelight-400 disabled:opacity-40"
        >
          {rendering ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {rendering ? "rendering…" : `Export ${clips.length}-clip edit`}
        </button>
        {notice && <span className="text-xs text-print-400">{notice}</span>}
      </div>
    </div>
  );
}
