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
});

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
    const { predictionId } = await atlasGenerateVideo(key, {
      model: parsed.data.model,
      params,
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
