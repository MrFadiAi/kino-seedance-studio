import { NextResponse } from "next/server";
import { z } from "zod";
import { atlasGenerateVideo, AtlasError } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";
import { extractFirstFrame } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  model: z.string().min(1).max(200),
  prompt: z.string().min(1).max(20000),
  params: z.record(z.string(), z.unknown()).optional(),
  /**
   * For retries/finish passes of image-anchored takes whose params lost the
   * base64 anchor: derive the first-frame image from this source video.
   */
  firstFrameFromVideo: z.httpUrl().optional(),
  /**
   * Hosted anchor image (tour queue): fetched + inlined base64 server-side so
   * 15 MB payloads never cross the client→server hop. Reuses the validated
   * staging path — `params.image` ends up in the same data-URL shape.
   */
  imageUrl: z.httpUrl().optional(),
});

/** Fetch a hosted image and inline it as a base64 data URL — the same staging
 * shape extractFirstFrame produces for video-derived anchors. */
async function fetchHostedImage(url: string): Promise<string> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch the anchored image (${res.status}).`);
  }
  const mime = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0];
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > 15 * 1024 * 1024) {
    throw new Error("Anchored image too large (max 15 MB).");
  }
  return `data:${mime};base64,${buf.toString("base64")}`;
}

export async function POST(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json(
      { error: "No Atlas Cloud key. Add ATLASCLOUD_API_KEY to .env.local or set it in Settings." },
      { status: 503 },
    );
  }
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Atlas generation request.", detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const params = { ...(parsed.data.params ?? {}) };
    if (parsed.data.firstFrameFromVideo && params.image === undefined) {
      params.image = await extractFirstFrame(parsed.data.firstFrameFromVideo);
    }
    if (parsed.data.imageUrl && params.image === undefined) {
      params.image = await fetchHostedImage(parsed.data.imageUrl);
    }
    // Dry-run seam (E2E): full zod validation + image staging ran above; skip
    // the MCP spawn and billing entirely. The id encodes the submit time for
    // the stateless mock in /api/atlas/status.
    if (req.headers.get("x-kino-dry-run") === "1") {
      return NextResponse.json({
        requestId: `dryrun-${Date.now().toString(36)}`,
        provider: "atlas",
        dryRun: true,
      });
    }
    const videoAudio = req.headers.get("x-kino-video-audio") === "true";
    const { predictionId } = await atlasGenerateVideo(key, {
      model: parsed.data.model,
      params,
      audio: videoAudio,
    });
    return NextResponse.json({ requestId: predictionId, provider: "atlas" });
  } catch (err) {
    const status = err instanceof AtlasError && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Atlas generation failed." },
      { status },
    );
  }
}
