import { z } from "zod";
import { assertFetchableUrl } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  videoUrl: z.httpUrl(),
  title: z.string().max(80).optional(),
});

/** Download any completed take by its hosted URL (host-allowlisted). */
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
    assertFetchableUrl(parsed.data.videoUrl);
    const upstream = await fetch(parsed.data.videoUrl, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) {
      return Response.json(
        { error: `Upstream returned ${upstream.status}.` },
        { status: 502 },
      );
    }
    const safe =
      (parsed.data.title ?? "kino-video").replace(/[^a-zA-Z0-9-_ ]/g, "").slice(0, 60) ||
      "kino-video";
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "video/mp4",
        "Content-Disposition": `attachment; filename="${safe}.mp4"`,
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Download failed." },
      { status: 400 },
    );
  }
}
