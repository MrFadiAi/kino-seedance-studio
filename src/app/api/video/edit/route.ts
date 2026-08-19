import { z } from "zod";
import { renderEdit, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

const bodySchema = z.object({
  clips: z
    .array(
      z.object({
        videoUrl: z.httpUrl(),
        start: z.number().min(0).max(600),
        end: z.number().min(0.2).max(600),
      }),
    )
    .min(1)
    .max(20),
  transition: z.enum(["cut", "crossfade"]).default("cut"),
  transitionDuration: z.number().min(0.2).max(3).default(0.6),
  audioUrl: z.httpUrl().optional(),
  audioVolume: z.number().min(0).max(2).default(0.9),
  texts: z
    .array(
      z.object({
        text: z.string().min(1).max(300),
        from: z.number().min(0).max(3600),
        to: z.number().min(0.1).max(3600),
      }),
    )
    .max(20)
    .default([]),
  title: z.string().max(80).optional(),
});

/** Render the edit-tab timeline (trims, transitions, captions, narration). */
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid edit render request.", detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const d = parsed.data;
  if (d.clips.some((c) => c.end <= c.start)) {
    return Response.json({ error: "Every clip needs end > start." }, { status: 400 });
  }
  try {
    const { buffer, contentType } = await renderEdit({
      clips: d.clips,
      transition: d.transition,
      transitionDuration: d.transitionDuration,
      audioUrl: d.audioUrl,
      audioVolume: d.audioVolume,
      texts: d.texts,
    });
    const safe =
      (d.title ?? "kino-edit").replace(/[^a-zA-Z0-9-_ ]/g, "").slice(0, 60) || "kino-edit";
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${safe}.mp4"`,
      },
    });
  } catch (err) {
    const status = err instanceof VideoError ? err.status : 500;
    return Response.json(
      { error: err instanceof Error ? err.message : "Edit render failed." },
      { status },
    );
  }
}
