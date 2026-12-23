import { NextResponse } from "next/server";
import { z } from "zod";
import { generate, MuApiError } from "@/lib/seedance/client";
import { muapiKey } from "@/lib/keys";
import { ASPECT_RATIOS, RESOLUTIONS } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({
  route: z.enum([
    "text-to-video",
    "image-to-video",
    "first-last-frame",
    "omni-reference",
    "video-edit",
    "video-extend",
  ]),
  prompt: z.string().min(1).max(20000),
  aspectRatio: z.enum(ASPECT_RATIOS as [string, ...string[]]),
  duration: z.number().int().min(4).max(30),
  resolution: z.enum(RESOLUTIONS as [string, ...string[]]),
  seed: z.number().int().min(-1).max(4294967295).optional(),
  variant: z.enum(["standard", "intl"]).default("standard"),
  imageUrl: z.httpUrl().optional(),
  imagesList: z.array(z.httpUrl()).max(30).optional(),
  videosList: z.array(z.httpUrl()).max(10).optional(),
  audiosList: z.array(z.httpUrl()).max(10).optional(),
  video: z.httpUrl().optional(),
  lastImage: z.httpUrl().optional(),
  generateAudio: z.boolean().optional(),
});

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid generation request.", detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const d = parsed.data;

  // Route/ input coherence checks — fail fast with useful messages.
  const issues: string[] = [];
  if (d.route === "image-to-video" && !d.imageUrl)
    issues.push("image-to-video needs imageUrl.");
  if (d.route === "first-last-frame" && (d.imagesList?.length ?? 0) !== 2)
    issues.push("first-last-frame needs exactly 2 images (first + last frame).");
  if (
    (d.route === "video-edit" || d.route === "video-extend") &&
    !d.video
  )
    issues.push(`${d.route} needs a source video URL.`);
  if (issues.length) {
    return NextResponse.json({ error: issues.join(" ") }, { status: 400 });
  }

  try {
    const muapi = muapiKey(req);
    const requestId = await generate({
      route: d.route,
      resolution: d.resolution,
      variant: d.variant,
      prompt: d.prompt,
      aspectRatio: d.aspectRatio,
      duration: d.duration,
      seed: d.seed,
      imageUrl: d.imageUrl,
      imagesList: d.imagesList,
      videosList: d.videosList,
      audiosList: d.audiosList,
      video: d.video,
      lastImage: d.lastImage,
      generateAudio: d.generateAudio ?? req.headers.get("x-kino-video-audio") === "true",
    }, muapi);
    return NextResponse.json({ requestId });
  } catch (err) {
    if (err instanceof MuApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status >= 400 && err.status < 600 ? err.status : 502 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed." },
      { status: 500 },
    );
  }
}
