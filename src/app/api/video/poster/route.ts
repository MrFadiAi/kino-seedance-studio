import { z } from "zod";
import { extractPoster, probeDuration, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({ videoUrl: z.httpUrl() });

/** Poster (first frame) + real duration for a take. */
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "videoUrl required." }, { status: 400 });
  }
  try {
    const [png, duration] = await Promise.all([
      extractPoster(parsed.data.videoUrl),
      probeDuration(parsed.data.videoUrl).catch(() => undefined),
    ]);
    return Response.json({
      dataUrl: `data:image/png;base64,${png.toString("base64")}`,
      duration,
    });
  } catch (err) {
    const status = err instanceof VideoError ? err.status : 500;
    return Response.json(
      { error: err instanceof Error ? err.message : "Poster extraction failed." },
      { status },
    );
  }
}
