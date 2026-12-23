"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, Type, Music, ZoomIn } from "lucide-react";
import { cn, playableMediaUrl, timecode } from "@/lib/utils";
import type { EditClip, EditText } from "@/lib/types";

const ZOOM_KEY = "kino-timeline-zoom";
const ZOOM_DEFAULT = 44;

interface EditTimelineProps {
  clips: EditClip[];
  texts: EditText[];
  audioName: string | null;
  /** Timeline start of each clip (crossfade-aware), seconds. */
  starts: number[];
  totalDuration: number;
  playPos: number;
  selectedClipId: string | null;
  onSeek: (t: number) => void;
  onSelectClip: (id: string) => void;
  onTrim: (id: string, start: number, end: number) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onRemove: (id: string) => void;
}

/** CapCut-style timeline: filmstrip video track with drag-trim grips, audio + text tracks. */
export function EditTimeline({
  clips,
  texts,
  audioName,
  starts,
  totalDuration,
  playPos,
  selectedClipId,
  onSeek,
  onSelectClip,
  onTrim,
  onMove,
  onRemove,
}: EditTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rulerInnerRef = useRef<HTMLDivElement>(null);
  const [pxPerSec, setPxPerSec] = useState(() => {
    const raw = Number(localStorage.getItem(ZOOM_KEY));
    return Number.isFinite(raw) && raw >= 16 ? Math.min(160, raw) : ZOOM_DEFAULT;
  });
  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_KEY, String(pxPerSec));
    } catch {
      // cosmetic
    }
  }, [pxPerSec]);
  // The ruler sits outside the track scroll container, so its ticks never
  // scroll with the tracks — mirror scrollLeft into a transform to keep the
  // time labels locked to what's underneath (direct DOM write: a setState
  // per scroll frame would re-render the whole timeline).
  useEffect(() => {
    const sync = () => {
      const scroller = scrollerRef.current;
      if (scroller && rulerInnerRef.current) {
        rulerInnerRef.current.style.transform = `translateX(${-scroller.scrollLeft}px)`;
      }
    };
    sync();
    const scroller = scrollerRef.current;
    scroller?.addEventListener("scroll", sync, { passive: true });
    return () => scroller?.removeEventListener("scroll", sync);
  }, [pxPerSec]);
  const PX_PER_SEC = pxPerSec;
  const width = Math.max(600, (totalDuration + 2) * PX_PER_SEC);

  function handleTrimStart(e: React.PointerEvent, clip: EditClip) {
    e.stopPropagation();
    const x0 = e.clientX;
    const start0 = clip.start;
    const end = clip.end;
    const move = (ev: PointerEvent) => {
      const delta = (ev.clientX - x0) / PX_PER_SEC;
      onTrim(clip.id, Math.max(0, Math.min(end - 0.3, start0 + delta)), end);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function handleTrimEnd(e: React.PointerEvent, clip: EditClip) {
    e.stopPropagation();
    const x0 = e.clientX;
    const end0 = clip.end;
    const start = clip.start;
    const move = (ev: PointerEvent) => {
      const delta = (ev.clientX - x0) / PX_PER_SEC;
      onTrim(clip.id, start, Math.max(start + 0.3, end0 + delta));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-ink-900">
      {/* Ruler + playhead */}
      <div
        className="relative h-7 shrink-0 cursor-pointer overflow-hidden border-b border-line bg-ink-850"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const scrollLeft = scrollerRef.current?.scrollLeft ?? 0;
          onSeek(Math.max(0, (e.clientX - rect.left + scrollLeft) / PX_PER_SEC));
        }}
      >
        <div ref={rulerInnerRef} className="relative h-full will-change-transform" style={{ width }}>
          {Array.from({ length: Math.ceil(totalDuration) + 1 }).map((_, s) => (
            <div key={s} className="absolute top-0 h-full" style={{ left: s * PX_PER_SEC }}>
              <div
                className={cn(
                  "w-px",
                  s % 5 === 0 ? "h-3.5 bg-safelight-600/70" : "h-2 bg-ink-600",
                )}
              />
              {s % 5 === 0 ? (
                <span className="absolute left-1 top-0.5 font-mono text-[10px] font-medium tracking-[0.14em] tabular-nums text-safelight-300">
                  {s}s
                </span>
              ) : s % 2 === 0 ? (
                <span className="tc absolute left-1 top-1 tabular-nums">{s}s</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <div ref={scrollerRef} data-scroll className="min-h-0 flex-1 overflow-x-auto">
        <div className="relative" style={{ width }}>
          {/* Elapsed-region shading (subtle wash up to the playhead) */}
          <div
            className="pointer-events-none absolute top-0 z-[15] h-full bg-safelight-500/[0.07]"
            style={{ width: playPos * PX_PER_SEC }}
          />

          {/* Playhead — amber line + banner flag */}
          <div
            className="pointer-events-none absolute top-0 z-20 h-full w-px bg-safelight-400 shadow-[0_0_8px_rgba(245,158,27,0.55)]"
            style={{ left: playPos * PX_PER_SEC }}
          >
            <div className="absolute -left-[5px] -top-px h-3 w-2.5 rounded-[1px] bg-safelight-400 [clip-path:polygon(0_0,100%_0,100%_62%,50%_100%,0_62%)]" />
          </div>

          {/* Video track — filmstrip */}
          <div className="relative flex h-24 items-stretch gap-0 px-0 py-2">
            {clips.length === 0 && (
              <div className="flex h-full w-full items-center justify-center">
                <p className="font-mono text-[10.4px] uppercase tracking-[0.14em] text-bone-600">
                  add takes from the bin — drag clip edges to trim
                </p>
              </div>
            )}
            {clips.map((clip, i) => {
              const selected = clip.id === selectedClipId;
              const left = starts[i] * PX_PER_SEC;
              const w = (clip.end - clip.start) * PX_PER_SEC;
              return (
                <div
                  key={clip.id}
                  className={cn(
                    "group/clip absolute top-2 bottom-2 overflow-hidden rounded-md border-2 transition-shadow",
                    selected
                      ? "border-safelight-500 shadow-[0_0_0_1px_rgba(245,158,27,0.35),0_0_14px_rgba(245,158,27,0.18)]"
                      : "border-ink-600 hover:border-ink-600/80",
                  )}
                  style={{ left, width: w }}
                  onPointerDown={() => onSelectClip(clip.id)}
                >
                  {clip.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={clip.posterUrl} alt="" className="absolute inset-0 size-full object-cover opacity-70 transition-opacity group-hover/clip:opacity-90" />
                  ) : (
                    <video src={playableMediaUrl(clip.videoUrl)} muted preload="metadata" className="absolute inset-0 size-full object-cover opacity-70 transition-opacity group-hover/clip:opacity-90" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-ink-950/90 via-transparent to-ink-950/50" />
                  {/* Sprocket-hole rails — filmstrip perforations */}
                  <div className="sprockets pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-ink-950/70" aria-hidden />
                  <div className="sprockets pointer-events-none absolute inset-x-0 bottom-0 h-1.5 bg-ink-950/70" aria-hidden />
                  <span className="tc absolute left-2 top-2.5 max-w-[calc(100%-16px)] truncate text-bone-100">
                    {clip.name}
                  </span>
                  <span className="absolute bottom-2.5 right-2 font-mono text-[10.4px] uppercase tracking-[0.14em] tabular-nums text-safelight-300">
                    {(clip.end - clip.start).toFixed(1)}s
                  </span>
                  {selected && (
                    <span className="absolute right-1.5 top-2 flex gap-0.5">
                      <button type="button" aria-label="Move left" onClick={(e) => { e.stopPropagation(); onMove(clip.id, -1); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 transition-colors hover:text-safelight-300">
                        <ChevronLeft className="size-3" />
                      </button>
                      <button type="button" aria-label="Move right" onClick={(e) => { e.stopPropagation(); onMove(clip.id, 1); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 transition-colors hover:text-safelight-300">
                        <ChevronRight className="size-3" />
                      </button>
                      <button type="button" aria-label="Delete clip" onClick={(e) => { e.stopPropagation(); onRemove(clip.id); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 transition-colors hover:text-rec-400">
                        <Trash2 className="size-3" />
                      </button>
                    </span>
                  )}
                  {/* Trim handles — amber grips, hover enlarge, generous hit area */}
                  <div
                    onPointerDown={(e) => handleTrimStart(e, clip)}
                    className="group/trim absolute inset-y-0 left-0 z-10 w-3 cursor-ew-resize"
                    title="drag to trim start"
                  >
                    <span
                      className={cn(
                        "pointer-events-none absolute left-0 top-1/2 flex h-10 w-[7px] -translate-y-1/2 flex-col justify-center gap-[3px] rounded-r-md bg-safelight-500 px-[2px] shadow-[0_0_10px_rgba(245,158,27,0.45)] transition-all duration-150",
                        selected
                          ? "opacity-100"
                          : "opacity-0 group-hover/clip:opacity-90 group-hover/trim:h-14 group-hover/trim:opacity-100",
                      )}
                    >
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                    </span>
                  </div>
                  <div
                    onPointerDown={(e) => handleTrimEnd(e, clip)}
                    className="group/trim absolute inset-y-0 right-0 z-10 w-3 cursor-ew-resize"
                    title="drag to trim end"
                  >
                    <span
                      className={cn(
                        "pointer-events-none absolute right-0 top-1/2 flex h-10 w-[7px] -translate-y-1/2 flex-col justify-center gap-[3px] rounded-l-md bg-safelight-500 px-[2px] shadow-[0_0_10px_rgba(245,158,27,0.45)] transition-all duration-150",
                        selected
                          ? "opacity-100"
                          : "opacity-0 group-hover/clip:opacity-90 group-hover/trim:h-14 group-hover/trim:opacity-100",
                      )}
                    >
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                      <span className="h-[2px] w-full rounded-full bg-ink-950/85" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Audio track */}
          <div className="relative h-10 border-t border-ink-800">
            {audioName ? (
              <div
                className="absolute inset-y-1 left-0 flex items-center gap-2 overflow-hidden rounded-md border border-safelight-600/50 bg-safelight-950/40 bg-[repeating-linear-gradient(90deg,rgba(245,158,27,0.14)_0_2px,transparent_2px_8px)] px-2"
                style={{ width: Math.max(80, totalDuration * PX_PER_SEC) }}
              >
                <Music className="size-3 shrink-0 text-safelight-400" />
                <span className="truncate text-xs text-safelight-300">{audioName}</span>
              </div>
            ) : (
              <div className="flex h-full items-center px-3">
                <span className="font-mono text-[10.4px] uppercase tracking-[0.14em] text-bone-600">
                  voice / music track — pick one in the inspector
                </span>
              </div>
            )}
          </div>

          {/* Text track */}
          <div className="relative h-9 border-t border-ink-800">
            {texts.map((t) => (
              <div
                key={t.id}
                className="absolute inset-y-1 flex items-center overflow-hidden rounded-md border border-line-strong bg-inset px-2 transition-colors hover:border-safelight-600/60"
                style={{ left: t.from * PX_PER_SEC, width: Math.max(60, (t.to - t.from) * PX_PER_SEC) }}
                title={t.text}
              >
                <Type className="mr-1.5 size-3 shrink-0 text-bone-500" />
                <span className="truncate text-[11px] text-bone-300">{t.text}</span>
              </div>
            ))}
            {texts.length === 0 && (
              <div className="flex h-full items-center px-3">
                <span className="font-mono text-[10.4px] uppercase tracking-[0.14em] text-bone-600">
                  caption track
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Status bar */}
      <div className="flex shrink-0 items-center gap-3 border-t border-line bg-ink-850 px-3 py-1.5">
        <span className="font-mono text-[10.4px] uppercase tracking-[0.14em] tabular-nums text-safelight-400">
          {timecode(playPos)}
        </span>
        <span className="tc tabular-nums text-ink-3">/ {timecode(totalDuration)}</span>
        <span className="tc ml-auto text-ink-3">
          {clips.length} {clips.length === 1 ? "clip" : "clips"} ·{" "}
          {texts.length} {texts.length === 1 ? "caption" : "captions"} · drag edges to trim
        </span>
        <label className="tc flex shrink-0 items-center gap-1.5" title="Timeline zoom">
          <ZoomIn className="size-3 text-bone-500" />
          <input
            type="range"
            min={16}
            max={160}
            step={4}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-24 accent-safelight-500"
          />
        </label>
      </div>
    </div>
  );
}
