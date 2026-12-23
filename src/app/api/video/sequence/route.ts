import { z } from "zod";
import { concatenate, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const titleCardSchema = z.object({
  title: z.string().min(1).max(120),
  subtitle: z.string().max(120).optional(),
  /** Card length in seconds; default 2.5, clamped to 1..6 by concatenate(). */
  durationSec: z.number().optional(),
});

const bodySchema = z.object({
  urls: z.array(z.httpUrl()).min(2).max(20),
  title: z.string().max(80).optional(),
  audioUrl: z.httpUrl().optional(),
  audioVolume: z.number().min(0).max(2).optional(),
  /** Opening title card rendered by the export pipeline. */
  titleCard: titleCardSchema.optional(),
  /** "cut" (default) or "fadeblack" (0.4s dip-to-black at every boundary). */
  transition: z.enum(["cut", "fadeblack"]).optional(),
});

/** Stitch completed takes into one tour video (optionally under narration). */
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid sequence request." }, { status: 400 });
  }
  try {
    const { buffer, contentType } = await concatenate(parsed.data.urls, {
      audioUrl: parsed.data.audioUrl,
      audioVolume: parsed.data.audioVolume,
      titleCard: parsed.data.titleCard,
      transition: parsed.data.transition,
    });
    const safe = (parsed.data.title ?? "kino-tour").replace(/[^a-zA-Z0-9-_ ]/g, "").slice(0, 60) || "kino-tour";
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${safe}.mp4"`,
      },
    });
  } catch (err) {
    const status = err instanceof VideoError ? err.status : 500;
    return Response.json(
      { error: err instanceof Error ? err.message : "Sequencing failed." },
      { status },
    );
  }
}
