"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, Type, Music, ZoomIn } from "lucide-react";
import { cn, timecode } from "@/lib/utils";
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

/** CapCut-style timeline: video track with drag-trim handles, audio + text tracks. */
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
  const rulerRef = useRef<HTMLDivElement>(null);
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
      {/* Ruler + playhead */}
      <div
        ref={rulerRef}
        className="relative h-7 shrink-0 cursor-pointer border-b border-ink-700 bg-ink-850"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const container = e.currentTarget.parentElement?.querySelector("[data-scroll]") as HTMLElement | null;
          const scrollLeft = container?.scrollLeft ?? 0;
          onSeek(Math.max(0, (e.clientX - rect.left + scrollLeft) / PX_PER_SEC));
        }}
      >
        <div className="relative h-full" style={{ width }}>
          {Array.from({ length: Math.ceil(totalDuration) + 1 }).map((_, s) => (
            <div key={s} className="absolute top-0 h-full" style={{ left: s * PX_PER_SEC }}>
              <div className="h-2 w-px bg-ink-600" />
              {s % 2 === 0 && <span className="tc absolute left-1 top-1">{s}s</span>}
            </div>
          ))}
        </div>
      </div>

      <div data-scroll className="min-h-0 flex-1 overflow-x-auto">
        <div className="relative" style={{ width }}>
          {/* Playhead */}
          <div
            className="pointer-events-none absolute top-0 z-20 h-full w-px bg-safelight-400"
            style={{ left: playPos * PX_PER_SEC }}
          >
            <div className="absolute -left-1.5 -top-0 size-3 rotate-45 bg-safelight-400" />
          </div>

          {/* Video track */}
          <div className="relative flex h-24 items-stretch gap-0 px-0 py-2">
            {clips.length === 0 && (
              <div className="flex h-full w-full items-center justify-center text-xs text-bone-600">
                add takes from the bin — drag clip edges to trim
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
                    "group/clip absolute top-2 bottom-2 overflow-hidden rounded-md border-2",
                    selected ? "border-safelight-500" : "border-ink-600 hover:border-ink-500",
                  )}
                  style={{ left, width: w }}
                  onPointerDown={() => onSelectClip(clip.id)}
                >
                  {clip.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={clip.posterUrl} alt="" className="absolute inset-0 size-full object-cover opacity-70" />
                  ) : (
                    <video src={clip.videoUrl} muted preload="metadata" className="absolute inset-0 size-full object-cover opacity-70" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-ink-950/90 via-transparent to-ink-950/50" />
                  <span className="tc absolute left-2 top-1.5 max-w-[calc(100%-16px)] truncate text-bone-200">
                    {clip.name}
                  </span>
                  <span className="tc absolute bottom-1 right-2 text-safelight-300">
                    {(clip.end - clip.start).toFixed(1)}s
                  </span>
                  {selected && (
                    <span className="absolute right-1.5 top-1.5 flex gap-0.5">
                      <button type="button" aria-label="Move left" onClick={(e) => { e.stopPropagation(); onMove(clip.id, -1); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 hover:text-safelight-300">
                        <ChevronLeft className="size-3" />
                      </button>
                      <button type="button" aria-label="Move right" onClick={(e) => { e.stopPropagation(); onMove(clip.id, 1); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 hover:text-safelight-300">
                        <ChevronRight className="size-3" />
                      </button>
                      <button type="button" aria-label="Delete clip" onClick={(e) => { e.stopPropagation(); onRemove(clip.id); }} className="rounded bg-ink-950/80 p-0.5 text-bone-300 hover:text-rec-400">
                        <Trash2 className="size-3" />
                      </button>
                    </span>
                  )}
                  {/* Trim handles */}
                  <div
                    onPointerDown={(e) => handleTrimStart(e, clip)}
                    className="absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize bg-safelight-500/0 transition-colors hover:bg-safelight-500/70"
                    title="drag to trim start"
                  />
                  <div
                    onPointerDown={(e) => handleTrimEnd(e, clip)}
                    className="absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize bg-safelight-500/0 transition-colors hover:bg-safelight-500/70"
                    title="drag to trim end"
                  />
                </div>
              );
            })}
          </div>

          {/* Audio track */}
          <div className="relative h-10 border-t border-ink-800">
            {audioName ? (
              <div
                className="absolute inset-y-1 left-0 flex items-center gap-2 overflow-hidden rounded border border-safelight-600/50 bg-safelight-950/40 px-2"
                style={{ width: Math.max(80, totalDuration * PX_PER_SEC) }}
              >
                <Music className="size-3 shrink-0 text-safelight-400" />
                <span className="truncate text-xs text-safelight-200">{audioName}</span>
              </div>
            ) : (
              <div className="tc flex h-full items-center px-3 text-bone-700">
                voice / music track — pick one in the inspector
              </div>
            )}
          </div>

          {/* Text track */}
          <div className="relative h-9 border-t border-ink-800">
            {texts.map((t) => (
              <div
                key={t.id}
                className="absolute inset-y-1 flex items-center overflow-hidden rounded border border-ink-600 bg-ink-850 px-2"
                style={{ left: t.from * PX_PER_SEC, width: Math.max(60, (t.to - t.from) * PX_PER_SEC) }}
                title={t.text}
              >
                <Type className="mr-1.5 size-3 shrink-0 text-bone-500" />
                <span className="truncate text-[11px] text-bone-300">{t.text}</span>
              </div>
            ))}
            {texts.length === 0 && (
              <div className="tc flex h-full items-center px-3 text-bone-700">caption track</div>
            )}
          </div>
        </div>
      </div>

      {/* Status bar */}
      <div className="flex shrink-0 items-center gap-3 border-t border-ink-700 bg-ink-850 px-3 py-1">
        <span className="tc text-safelight-400">{timecode(playPos)}</span>
        <span className="tc text-bone-600">/ {timecode(totalDuration)}</span>
        <span className="tc ml-auto text-bone-600">
          {clips.length} clips · {texts.length} captions · drag edges to trim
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
            className="w-24 accent-[#f59e1b]"
          />
        </label>
      </div>
    </div>
  );
}
