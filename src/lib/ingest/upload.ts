// ── Property intake: multi-photo upload (spec §A.1) ─────────────────────────
// Client-side ingest that mirrors the Composer attachment pipeline exactly
// (ChatPanel.handleFiles): compress → MediaAsset → POST /api/seedance/upload
// → hosted URL back onto the asset. Per-file failure handling — partial
// success is allowed and reported; no new image processing is done here.

import { nanoid } from "nanoid";
import { settingsHeaders, useStudio } from "@/lib/store";
import { compressImage } from "@/lib/utils";

/** Same per-asset cap the upload route enforces (and ChatPanel pre-checks). */
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export interface RoomPhotoUpload {
  /** Stable key for UI mapping (drop-order independent). */
  key: string;
  name: string;
  status: "uploading" | "ready" | "failed";
  /** MediaAsset id — set as soon as the asset exists, even if hosting fails. */
  assetId?: string;
  /** Compressed data URL thumbnail (same chat/vision compression). */
  dataUrl?: string;
  /** Hosted URL once the upload endpoint accepted the file. */
  url?: string;
  error?: string;
}

/**
 * Upload N property photos in parallel. `onUpdate` fires synchronously once
 * per file (in drop order) with an "uploading" entry, then again on every
 * state transition — callers replace-by-key to keep drop order stable.
 * Resolves with the final state per file.
 */
export async function uploadRoomPhotos(
  files: File[],
  onUpdate: (u: RoomPhotoUpload) => void,
): Promise<RoomPhotoUpload[]> {
  return Promise.all(files.map((file) => uploadOne(file, onUpdate)));
}

async function uploadOne(
  file: File,
  onUpdate: (u: RoomPhotoUpload) => void,
): Promise<RoomPhotoUpload> {
  const key = nanoid(8);
  const done = (u: RoomPhotoUpload): RoomPhotoUpload => {
    onUpdate(u);
    return u;
  };
  const fail = (error: string) =>
    done({ key, name: file.name, status: "failed", error });

  // First emit is synchronous per file → callers see drop order immediately.
  onUpdate({ key, name: file.name, status: "uploading" });

  if (!file.type.startsWith("image/")) {
    return fail("Not an image file — property photos only.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return fail(`${file.name} is over 30 MB.`);
  }

  const state = useStudio.getState();
  const workspace =
    state.workspaces.find((w) => w.id === state.activeWorkspaceId) ??
    state.workspaces[0];
  if (!workspace) return fail("No active workspace.");

  // Same compression the Composer uses for chat thumbnails + agent vision.
  let dataUrl: string;
  try {
    dataUrl = await compressImage(file);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not read image.");
  }

  let assetId: string;
  try {
    assetId = state.addAsset(workspace.id, {
      kind: "image",
      name: file.name,
      dataUrl,
    }).id;
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not store asset.");
  }
  onUpdate({ key, name: file.name, status: "uploading", assetId, dataUrl });

  // Identical endpoint/headers/body contract as ChatPanel.handleFiles.
  try {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/seedance/upload", {
      method: "POST",
      headers: settingsHeaders(useStudio.getState().settings),
      body: form,
    });
    const data = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed.");
    useStudio.getState().updateAsset(workspace.id, assetId, { url: data.url });
    return done({
      key,
      name: file.name,
      status: "ready",
      assetId,
      dataUrl,
      url: data.url,
    });
  } catch (err) {
    return fail(
      err instanceof Error ? err.message : "Upload failed.",
    );
  }
}
