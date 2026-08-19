import "server-only";
import type { RouteKind } from "@/lib/types";

/**
 * Server-side client for Seedance 2.5 as delivered by MuAPI (api.muapi.ai).
 * Route families × resolution tiers; 720p is the base slug (no suffix).
 * Docs: https://github.com/SamurAIGPT/Seedance-2.5-API
 */

const BASE = "https://api.muapi.ai/api/v1";

export class MuApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MuApiError";
  }
}

function apiKey(override?: string): string {
  const key = override ?? process.env.MUAPI_API_KEY;
  if (!key || key.startsWith("your_")) {
    throw new MuApiError(
      "MUAPI_API_KEY is not configured. Add it to .env.local (see .env.example) or in Settings.",
      503,
    );
  }
  return key;
}

function headers(json = true, override?: string): HeadersInit {
  const h: Record<string, string> = { "x-api-key": apiKey(override) };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

/** seedance-2.5[-intl]-<route>[-480p|-1080p|-4k]; 720p is the bare slug. */
export function routeSlug(
  route: RouteKind,
  resolution: string,
  variant: "standard" | "intl" = "standard",
): string {
  const intl = variant === "intl" ? "-intl" : "";
  const tier = resolution === "720p" ? "" : `-${resolution}`;
  return `seedance-2.5${intl}-${route}${tier}`;
}

export interface GenerateInput {
  route: RouteKind;
  resolution: string;
  variant?: "standard" | "intl";
  prompt: string;
  aspectRatio: string;
  duration: number;
  seed?: number;
  imageUrl?: string;
  imagesList?: string[];
  videosList?: string[];
  audiosList?: string[];
  video?: string;
  lastImage?: string;
  generateAudio?: boolean;
}

interface MuApiEnvelope {
  request_id?: string;
  id?: string;
  error?: string | { message?: string };
  [key: string]: unknown;
}

export async function generate(input: GenerateInput, keyOverride?: string): Promise<string> {
  const body: Record<string, unknown> = {
    prompt: input.prompt,
    aspect_ratio: input.aspectRatio,
    duration: input.duration,
  };
  if (input.seed !== undefined && input.seed !== null) body.seed = input.seed;
  if (input.imageUrl) body.image_url = input.imageUrl;
  if (input.imagesList?.length) body.images_list = input.imagesList;
  if (input.videosList?.length) body.videos_list = input.videosList;
  if (input.audiosList?.length) body.audios_list = input.audiosList;
  if (input.video) body.video = input.video;
  if (input.lastImage) body.last_image = input.lastImage;
  if (input.generateAudio !== undefined)
    body.generate_audio = input.generateAudio;

  const res = await fetch(
    `${BASE}/${routeSlug(input.route, input.resolution, input.variant ?? "standard")}`,
    {
      method: "POST",
      headers: headers(true, keyOverride),
      body: JSON.stringify(body),
      cache: "no-store",
    },
  );

  const text = await res.text();
  if (!res.ok) {
    throw new MuApiError(
      `MuAPI generate failed (${res.status}): ${text.slice(0, 400)}`,
      res.status,
    );
  }
  let parsed: MuApiEnvelope;
  try {
    parsed = JSON.parse(text) as MuApiEnvelope;
  } catch {
    throw new MuApiError(`MuAPI returned non-JSON: ${text.slice(0, 200)}`, 502);
  }
  const requestId = parsed.request_id ?? parsed.id;
  if (!requestId) {
    throw new MuApiError(
      `MuAPI response missing request_id: ${text.slice(0, 300)}`,
      502,
    );
  }
  return requestId;
}

export interface SeedanceResult {
  status: "queued" | "rendering" | "completed" | "failed";
  videoUrl?: string;
  error?: string;
}

function extractVideoUrl(output: unknown): string | undefined {
  if (!output) return undefined;
  if (typeof output === "string") return output.startsWith("http") ? output : undefined;
  if (Array.isArray(output)) {
    for (const item of output) {
      const found = extractVideoUrl(item);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof output === "object") {
    const o = output as Record<string, unknown>;
    const direct = o.video ?? o.url ?? o.video_url ?? o.output;
    const found = extractVideoUrl(direct);
    if (found) return found;
    if (Array.isArray(o.outputs)) return extractVideoUrl(o.outputs);
  }
  return undefined;
}

export async function getResult(
  requestId: string,
  keyOverride?: string,
): Promise<SeedanceResult> {
  const res = await fetch(`${BASE}/predictions/${requestId}/result`, {
    headers: headers(false, keyOverride),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new MuApiError(
      `MuAPI result failed (${res.status}): ${text.slice(0, 300)}`,
      res.status,
    );
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new MuApiError(`MuAPI returned non-JSON: ${text.slice(0, 200)}`, 502);
  }

  const raw = String(parsed.status ?? "queued").toLowerCase();
  const videoUrl = extractVideoUrl(parsed.output) ?? extractVideoUrl(parsed);
  const errSrc =
    parsed.error ?? (parsed.output as Record<string, unknown> | undefined)?.error;
  const error =
    typeof errSrc === "string"
      ? errSrc
      : (errSrc as { message?: string } | undefined)?.message;

  if (raw === "completed" || raw === "succeeded" || raw === "success") {
    if (!videoUrl) {
      // Upstream sometimes attaches the asset a poll or two later — keep
      // polling rather than permanently failing a recoverable job.
      return { status: "rendering" };
    }
    return { status: "completed", videoUrl };
  }
  if (raw === "failed" || raw === "error" || raw === "canceled") {
    return { status: "failed", error: error ?? "Generation failed upstream." };
  }
  if (raw === "processing" || raw === "running" || raw === "in_progress") {
    return { status: "rendering" };
  }
  return { status: "queued" };
}

/** Fetch the finished video bytes (for downloads) without exposing an open proxy. */
export async function fetchVideoBytes(requestId: string, keyOverride?: string): Promise<Response> {
  const result = await getResult(requestId, keyOverride);
  if (result.status !== "completed" || !result.videoUrl) {
    throw new MuApiError(`Video not ready (status: ${result.status}).`, 409);
  }
  return fetch(result.videoUrl, { cache: "no-store" });
}

/** Upload a local file; returns the hosted URL to use as generation input. */
export async function uploadFile(file: File, keyOverride?: string): Promise<string> {
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch(`${BASE}/upload_file`, {
    method: "POST",
    headers: headers(false, keyOverride),
    body: form,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new MuApiError(
      `MuAPI upload failed (${res.status}): ${text.slice(0, 300)}`,
      res.status,
    );
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new MuApiError(`MuAPI upload returned non-JSON: ${text.slice(0, 200)}`, 502);
  }
  const url =
    (typeof parsed.url === "string" && parsed.url) ||
    (typeof parsed.upload_url === "string" && parsed.upload_url) ||
    ((parsed as { output?: unknown }).output as string | undefined) ||
    undefined;
  if (!url || !url.startsWith("http")) {
    throw new MuApiError(
      `MuAPI upload returned no URL: ${text.slice(0, 200)}`,
      502,
    );
  }
  return url;
}
