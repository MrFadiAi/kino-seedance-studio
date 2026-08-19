import { fetchVideoBytes, MuApiError } from "@/lib/seedance/client";
import { muapiKey } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Downloads a finished generation by requestId. The video URL is resolved
 * server-side, so this endpoint can never be used as an open proxy.
 */
export async function GET(req: Request) {
  const requestId = new URL(req.url).searchParams.get("requestId");
  const name = new URL(req.url).searchParams.get("name") ?? "kino-video";
  if (!requestId || !/^[a-zA-Z0-9_-]{4,128}$/.test(requestId)) {
    return new Response("Invalid requestId.", { status: 400 });
  }
  const safeName = name.replace(/[^a-zA-Z0-9-_ ]/g, "").slice(0, 60) || "kino-video";
  try {
    const upstream = await fetchVideoBytes(requestId, muapiKey(req));
    if (!upstream.ok || !upstream.body) {
      return new Response(`Upstream returned ${upstream.status}.`, {
        status: 502,
      });
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "video/mp4",
        "Content-Disposition": `attachment; filename="${safeName}.mp4"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const status =
      err instanceof MuApiError && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    const message = err instanceof Error ? err.message : "Download failed.";
    return new Response(message, { status });
  }
}
