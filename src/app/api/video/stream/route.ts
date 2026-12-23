import { assertFetchableUrl, VideoError } from "@/lib/video/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Same-origin inline video/media proxy for host-allowlisted CDN URLs.
 *
 * Atlas Cloud archives finished renders onto Aliyun OSS default domains
 * (*.aliyuncs.com), which force `Content-Disposition: attachment` without CORS
 * headers. Chromium's Opaque Response Blocking (ORB) rejects those in <video>
 * elements with `net::ERR_BLOCKED_BY_ORB`. Streaming through this route
 * strips the attachment disposition and forwards HTTP Range headers so seeking
 * and playback work natively.
 */
export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url");
  if (!url) {
    return new Response("Missing url parameter.", { status: 400 });
  }
  try {
    assertFetchableUrl(url);
  } catch (err) {
    const msg = err instanceof VideoError ? err.message : "Disallowed media URL.";
    return new Response(msg, { status: 400 });
  }

  const upstreamHeaders = new Headers();
  const range = req.headers.get("range");
  if (range) upstreamHeaders.set("range", range);

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      headers: upstreamHeaders,
      cache: "no-store",
      signal: req.signal,
    });
  } catch (err) {
    return new Response(
      err instanceof Error ? err.message : "Upstream media fetch failed.",
      { status: 502 },
    );
  }

  if (!upstream.ok && upstream.status !== 206) {
    return new Response(`Upstream returned ${upstream.status}.`, {
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    });
  }

  const headers = new Headers();
  headers.set("Content-Type", upstream.headers.get("content-type") ?? "video/mp4");
  headers.set("Content-Disposition", "inline");
  headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") ?? "bytes");
  headers.set("Cache-Control", "private, max-age=3600");
  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}
