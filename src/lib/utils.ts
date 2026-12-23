import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** mm:ss.d timecode for the editor. */
export function timecode(seconds: number): string {
  if (!Number.isFinite(seconds)) return "00:00.0";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const d = Math.floor((seconds % 1) * 10);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${d}`;
}

/**
 * Compress an image file to a data URL sized for chat/vision use.
 * Keeps localStorage and model context small.
 */
export async function compressImage(
  file: File,
  maxDim = 1280,
  quality = 0.82,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", quality);
}

export function readTimeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/** Extract a human message from error text that may arrive as a JSON body. */
export function friendlyError(message: string): string {
  const trimmed = message.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // fall through — not JSON after all
    }
  }
  return trimmed;
}

/**
 * Route Aliyun OSS media URLs through our same-origin Range proxy so Chromium's
 * ORB doesn't block <video> playback when OSS sends `Content-Disposition: attachment`.
 */
export function playableMediaUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("/") || url.startsWith("blob:") || url.startsWith("data:")) {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && parsed.hostname.endsWith("aliyuncs.com")) {
      return `/api/video/stream?url=${encodeURIComponent(url)}`;
    }
  } catch {
    // leave malformed strings untouched
  }
  return url;
}

/** Format a USD amount cleanly ($0.65, $2.28, or $0.004 for sub-cent quotes). */
export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "$0.00";
  if (amount > 0 && amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

/** Compact human elapsed duration ("42s", "2m 58s"). */
export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0s";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

/** Human-friendly label for verbose Atlas model ids (e.g. bytedance/seedance-2.5/image-to-video). */
export function shortModelName(modelId: string | undefined): string {
  if (!modelId || modelId === "auto") return "Auto · Seedance 2.5";
  if (modelId === "muapi") return "Seedance 2.5 · MuAPI";
  const parts = modelId.split("/");
  const core = (parts[1] ?? parts[0] ?? modelId)
    .replace(/^seedance-/i, "Seedance ")
    .replace(/^kling-v?/i, "Kling ")
    .replace(/^h3/i, "MiniMax H3")
    .replace(/^bach-/i, "Bach ")
    .replace(/-/g, " ")
    .replace(/\b([a-z])/g, (c) => c.toUpperCase());
  const modeRaw = parts[2]?.toLowerCase() ?? "";
  const mode =
    modeRaw === "image-to-video"
      ? "I2V"
      : modeRaw === "text-to-video"
        ? "T2V"
        : modeRaw === "reference-to-video"
          ? "Ref"
          : modeRaw === "draft-complete"
            ? "1080p Final"
            : modeRaw === "video-extend"
              ? "Extend"
              : modeRaw
                ? modeRaw.replace(/-/g, " ")
                : "";
  return mode ? `${core} · ${mode}` : core;
}

/** Compact route badge for an Atlas model id suffix (I2V / T2V / R2V / EXT / TOOL). */
export function modelModeBadge(modelId: string): string {
  const mode = modelId.split("/").pop()?.toLowerCase() ?? "";
  if (mode.includes("image-to-video")) return "I2V";
  if (mode.includes("text-to-video")) return "T2V";
  if (mode.includes("reference-to-video")) return "R2V";
  if (mode.includes("video-extend")) return "EXT";
  return "TOOL";
}

/**
 * Estimated per-clip price label for a catalog price string.
 * "$0.13/req" passes through as-is; "$0.04/s" is multiplied by the clip
 * duration and rendered as "≈$0.20 / 5s".
 */
export function estimateClipPrice(price: string | undefined, durationSeconds: number): string {
  if (!price) return "";
  const perSecond = price.match(/^\$?(\d+(?:\.\d+)?)\s*\/\s*s$/i);
  if (perSecond) {
    const perS = Number.parseFloat(perSecond[1]);
    if (Number.isFinite(perS)) {
      const dur =
        Number.isFinite(durationSeconds) && durationSeconds > 0
          ? Math.max(1, Math.round(durationSeconds))
          : 5;
      return `≈${formatUsd(perS * dur)} / ${dur}s`;
    }
  }
  return price;
}
