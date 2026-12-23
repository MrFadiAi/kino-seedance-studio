"use client";

import { useCallback, useRef, useState } from "react";
import {
  CheckCircle2,
  ImagePlus,
  LoaderCircle,
  Plus,
  Sparkles,
  Star,
  TriangleAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useStudio } from "@/lib/store";
import { buildDraftRooms, ROOM_TYPES } from "@/lib/ingest/rooms";
import { uploadRoomPhotos, type RoomPhotoUpload } from "@/lib/ingest/upload";
import type { Room, RoomType } from "@/lib/types";

const TYPE_LABEL: Record<RoomType, string> = {
  living: "Living",
  bedroom: "Bedroom",
  kitchen: "Kitchen",
  bath: "Bath",
  dining: "Dining",
  hallway: "Hallway",
  exterior: "Exterior",
  other: "Other",
};

/** Local draft entry — one per dropped photo, in drop order. */
interface IntakeItem {
  key: string;
  name: string;
  status: RoomPhotoUpload["status"];
  /** Set once the asset exists and hosting succeeded. */
  room?: Room;
  dataUrl?: string;
  error?: string;
}

interface PropertyIntakeProps {
  /** Called when the intake is closed (backdrop, Esc, close or Done). */
  onDone?: () => void;
}

/**
 * "List a property" — multi-photo intake surface (spec §A.1). Drop N room
 * photos at once: each becomes a MediaAsset (existing upload pipeline) and a
 * draft Room card with an editable label + room-type chip selector (filename
 * guess preselected). "Save rooms" appends to the workspace's room inventory,
 * dedup by anchor asset id. Self-contained: only store touches are setRooms
 * (plus a save-time read for dedup) — everything else is local state.
 */
export function PropertyIntake({ onDone }: PropertyIntakeProps) {
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpdate = useCallback((u: RoomPhotoUpload) => {
    // Build the draft Room outside the state updater (nanoid ids must stay
    // stable across StrictMode double-invocation).
    const room =
      u.status === "ready" && u.assetId
        ? buildDraftRooms([{ id: u.assetId, name: u.name }])[0]
        : undefined;
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.key === u.key);
      if (idx === -1) {
        // First sight = the synchronous per-file emit → drop order preserved.
        return [
          ...prev,
          { key: u.key, name: u.name, status: u.status, dataUrl: u.dataUrl, error: u.error, room },
        ];
      }
      return prev.map((i) =>
        i.key === u.key
          ? {
              ...i,
              status: u.status,
              dataUrl: u.dataUrl ?? i.dataUrl,
              error: u.error,
              room: room ?? i.room,
            }
          : i,
      );
    });
  }, []);

  const startUploads = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      void uploadRoomPhotos(files, handleUpdate);
    },
    [handleUpdate],
  );

  function patchRoom(key: string, patch: Partial<Room>) {
    setItems((prev) =>
      prev.map((i) => (i.key === key && i.room ? { ...i, room: { ...i.room, ...patch } } : i)),
    );
  }

  function removeItem(key: string) {
    setItems((prev) => prev.filter((i) => i.key !== key));
  }

  function saveRooms() {
    const state = useStudio.getState();
    const workspace =
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) ??
      state.workspaces[0];
    if (!workspace) return;
    // Append; dedup by anchor asset id against existing rooms and within
    // this batch. Same-file-twice creates two distinct assets — merging
    // same-room photos is a later manual action (out of scope v1).
    const existingAnchors = new Set(
      workspace.rooms.map((r) => r.anchorAssetId).filter((id): id is string => Boolean(id)),
    );
    const seen = new Set<string>();
    const newRooms: Room[] = [];
    for (const item of items) {
      const anchor = item.room?.anchorAssetId;
      if (!item.room || !anchor) continue;
      if (existingAnchors.has(anchor) || seen.has(anchor)) continue;
      seen.add(anchor);
      newRooms.push({
        ...item.room,
        // Never persist a cleared label — fall back to the source filename.
        label: item.room.label.trim() || item.name,
      });
    }
    if (!newRooms.length) return;
    state.setRooms(workspace.id, [...workspace.rooms, ...newRooms]);
    setSavedCount(newRooms.length);
    setSaved(true);
  }

  const uploading = items.some((i) => i.status === "uploading");
  const readyItems = items.filter((i) => i.room);
  const failedCount = items.filter((i) => i.status === "failed").length;
  /** First ready draft in drop order — the tour's opening shot. */
  const firstReadyKey = items.find((i) => i.room)?.key;
  const canSave = !uploading && readyItems.length > 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/80 p-4 backdrop-blur-sm"
      onClick={onDone}
      role="presentation"
      onKeyDown={(e) => e.key === "Escape" && onDone?.()}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-panel border border-line-strong bg-ink-900 shadow-elev-4 animate-fade-up motion-reduce:animate-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="List a property"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <ImagePlus className="size-4 text-safelight-400" />
          <h2 className="font-display text-lg italic text-bone-50">List a property</h2>
          <span className="tc hidden sm:inline">drop room photos, label rooms, plan a tour</span>
          <button
            type="button"
            aria-label="Close"
            onClick={onDone}
            className="ml-auto rounded-md p-1 text-ink-3 transition-colors hover:bg-hover-2 hover:text-bone-100"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="sprockets h-1.5 shrink-0 opacity-50" aria-hidden />

        {saved ? (
          <div className="flex flex-col items-center gap-4 px-6 py-8 text-center">
            <CheckCircle2 className="size-9 text-print-400" strokeWidth={1.5} />
            <div>
              <h3 className="font-display text-xl italic text-bone-50">Rooms saved</h3>
              <p className="mt-1 text-xs leading-relaxed text-bone-400">
                {savedCount} {savedCount === 1 ? "room" : "rooms"} added to this workspace. Photos
                stay in the asset library.
              </p>
            </div>
            <div className="w-full rounded-xl border border-safelight-500/30 bg-safelight-500/10 p-4 text-left">
              <p className="tc mb-1.5 flex items-center gap-1.5">
                <Sparkles className="size-3 text-safelight-400" aria-hidden />
                next step
              </p>
              <p className="text-xs leading-relaxed text-bone-300">
                Switch the skill picker to <span className="text-safelight-300">Property &amp;
                Hotel Tours</span> (rental-tour), then tell the director{" "}
                <span className="font-medium text-safelight-300">&ldquo;Plan my tour&rdquo;</span>.
                You&apos;ll get an interactive shot list with per-room costs before anything is
                billed.
              </p>
            </div>
            <button
              type="button"
              onClick={onDone}
              className="rounded-lg bg-safelight-500 px-4 py-2 text-xs font-semibold text-ink-950 shadow-[0_2px_14px_-2px_var(--color-safelight-500)] transition-all duration-150 hover:bg-safelight-400 active:scale-95"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {/* Dropzone — full-size while empty, compact row once drafts exist */}
              {items.length === 0 ? (
                <button
                  type="button"
                  aria-label="Choose room photos"
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "flex w-full flex-col items-center justify-center gap-2.5 rounded-panel border border-dashed px-6 py-10 text-center transition-all duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-safelight-500/20",
                    dragging
                      ? "border-safelight-500/70 bg-safelight-950/20"
                      : "border-line-strong bg-ink-850/40 hover:border-safelight-500/50 hover:bg-ink-850/70",
                  )}
                >
                  <span className="flex size-11 items-center justify-center rounded-2xl border border-safelight-500/30 bg-safelight-500/10">
                    <ImagePlus className="size-5 text-safelight-300" />
                  </span>
                  <span className="text-sm font-medium text-bone-100">
                    Drop room photos here
                  </span>
                  <span className="max-w-xs text-xs leading-relaxed text-bone-500">
                    Living room, bedrooms, kitchen, bath, exterior — one photo per room for now.
                    Or click to browse.
                  </span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="tc">
                    {readyItems.length} room{readyItems.length === 1 ? "" : "s"}
                    {uploading ? " · uploading…" : ""}
                    {failedCount > 0 ? ` · ${failedCount} failed` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1 rounded-chip border border-line bg-inset px-2.5 py-1 text-[11px] text-bone-300 transition-colors hover:border-safelight-500/50 hover:text-safelight-300"
                  >
                    <Plus className="size-3" />
                    Add photos
                  </button>
                </div>
              )}

              {/* Draft room cards */}
              {items.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {items.map((item) => (
                    <div
                      key={item.key}
                      className="group relative flex flex-col gap-2 rounded-panel border border-line-strong bg-ink-850/70 p-2.5 shadow-elev-1 animate-fade-up motion-reduce:animate-none"
                      title={item.error ?? item.name}
                    >
                      {item.room && item.key === firstReadyKey && (
                        <span className="absolute -top-2 left-2 z-10 flex items-center gap-1 rounded-chip border border-safelight-500/50 bg-ink-900 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-safelight-300 shadow-elev-1">
                          <Star className="size-2.5" aria-hidden />
                          opening shot
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => removeItem(item.key)}
                        className="absolute right-1.5 top-1.5 z-10 rounded-md bg-ink-900/80 p-1 text-bone-400 opacity-60 transition-all duration-100 hover:text-rec-400 hover:opacity-100 focus-visible:opacity-100 active:scale-90"
                      >
                        <X className="size-3" />
                      </button>

                      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-line bg-ink-950">
                        {item.status === "failed" ? (
                          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-3 text-center">
                            <TriangleAlert className="size-4 text-rec-400" />
                            <p className="text-[10.5px] leading-snug text-rec-400">
                              {item.error ?? "Upload failed."}
                            </p>
                          </div>
                        ) : item.dataUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.dataUrl}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center">
                            <LoaderCircle className="size-5 animate-spin text-safelight-400" />
                          </div>
                        )}
                        {item.status === "uploading" && item.dataUrl && (
                          <span className="absolute inset-0 flex items-center justify-center bg-ink-950/60">
                            <span className="flex items-center gap-1.5 rounded-chip bg-ink-900/90 px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-safelight-300">
                              <LoaderCircle className="size-3 animate-spin" />
                              hosting
                            </span>
                          </span>
                        )}
                      </div>

                      {item.room ? (
                        <>
                          <input
                            value={item.room.label}
                            onChange={(e) => patchRoom(item.key, { label: e.target.value })}
                            aria-label={`Label for ${item.name}`}
                            placeholder={item.name}
                            className="w-full rounded-md border border-line bg-ink-900/80 px-2 py-1.5 text-xs font-medium text-bone-100 placeholder:text-bone-600/70 focus:border-safelight-500/60 focus:outline-none"
                          />
                          <div className="flex flex-wrap gap-1" role="group" aria-label="Room type">
                            {ROOM_TYPES.map((t) => (
                              <button
                                key={t}
                                type="button"
                                aria-pressed={item.room?.type === t}
                                onClick={() => patchRoom(item.key, { type: t })}
                                className={cn(
                                  "rounded-chip border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider transition-colors duration-100",
                                  item.room?.type === t
                                    ? "border-safelight-500/70 bg-safelight-500/10 text-safelight-300"
                                    : "border-line bg-ink-900/60 text-bone-500 hover:border-ink-600 hover:text-bone-300",
                                )}
                              >
                                {TYPE_LABEL[t]}
                              </button>
                            ))}
                          </div>
                        </>
                      ) : item.status !== "failed" ? (
                        <p className="truncate px-0.5 text-[11px] text-bone-400">{item.name}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <p className="tc opacity-80">
                {items.length === 0
                  ? "one room per photo · merge same-room shots later"
                  : canSave
                    ? "ready to save"
                    : uploading
                      ? "hosting photos…"
                      : "nothing to save"}
              </p>
              <button
                type="button"
                onClick={saveRooms}
                disabled={!canSave}
                className={cn(
                  "rounded-lg px-4 py-2 text-xs font-semibold transition-all duration-150 active:scale-95",
                  canSave
                    ? "bg-safelight-500 text-ink-950 shadow-[0_2px_14px_-2px_var(--color-safelight-500)] hover:bg-safelight-400"
                    : "cursor-not-allowed bg-ink-800 text-bone-600/70 shadow-none",
                )}
              >
                Save rooms
              </button>
            </div>
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) startUploads(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
