import { z } from "zod";
import { concatenate, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  urls: z.array(z.httpUrl()).min(2).max(20),
  title: z.string().max(80).optional(),
  audioUrl: z.httpUrl().optional(),
  audioVolume: z.number().min(0).max(2).optional(),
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
