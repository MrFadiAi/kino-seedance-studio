import { z } from "zod";
import { cropVertical, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  videoUrl: z.httpUrl(),
  title: z.string().max(80).optional(),
});

/** Center-crop a take to 9:16 1080×1920 for social cuts. */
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
    const { buffer, contentType } = await cropVertical(parsed.data.videoUrl);
    const safe = (parsed.data.title ?? "kino-vertical").replace(/[^a-zA-Z0-9-_ ]/g, "").slice(0, 60) || "kino-vertical";
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${safe}-9x16.mp4"`,
      },
    });
  } catch (err) {
    const status = err instanceof VideoError ? err.status : 500;
    return Response.json(
      { error: err instanceof Error ? err.message : "Crop failed." },
      { status },
    );
  }
}
