import { z } from "zod";
import { extractLastFrame, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({ videoUrl: z.httpUrl() });

/** Last frame of a take as a base64 PNG data URL (for chaining anchors). */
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
    const dataUrl = await extractLastFrame(parsed.data.videoUrl);
    return Response.json({ dataUrl });
  } catch (err) {
    const status = err instanceof VideoError ? err.status : 500;
    return Response.json(
      { error: err instanceof Error ? err.message : "Frame extraction failed." },
      { status },
    );
  }
}
