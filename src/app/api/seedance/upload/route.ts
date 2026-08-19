import { NextResponse } from "next/server";
import { uploadFile, MuApiError } from "@/lib/seedance/client";
import { atlasUploadMedia, AtlasError } from "@/lib/atlas/client";
import { atlasKey, muapiKey } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_BYTES = 30 * 1024 * 1024; // MuAPI per-asset limit
const ALLOWED_KINDS = /^(image|video|audio)\//;

/**
 * Dev runs on localhost; a cross-origin page can fire a FormData POST without
 * a CORS preflight, so verify the Origin header matches our own host.
 */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser client (curl, desktop tool)
  try {
    const originHost = new URL(origin).host;
    const host = req.headers.get("host");
    return !host || originHost === host;
  } catch {
    return false;
  }
}

/**
 * Universal asset upload: hosts the file so it can anchor generation input.
 * Prefers MuAPI's uploader; falls back to Atlas Cloud (atlas_upload_media
 * stages the bytes to a temp file server-side) when only its key is present.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin uploads are not allowed." }, { status: 403 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing 'file' field." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File too large (${(file.size / 1048576).toFixed(1)} MB, max 30 MB).` },
      { status: 413 },
    );
  }
  if (file.type && !ALLOWED_KINDS.test(file.type)) {
    return NextResponse.json(
      { error: `Unsupported file type '${file.type}'. Images, video and audio only.` },
      { status: 415 },
    );
  }

  const muapi = muapiKey(req);
  const atlas = atlasKey(req);

  // MuAPI handles browser bytes directly.
  if (muapi) {
    try {
      const url = await uploadFile(file, muapi);
      return NextResponse.json({ url, provider: "muapi" });
    } catch (err) {
      if (err instanceof MuApiError) {
        return NextResponse.json(
          { error: err.message },
          { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
        );
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Upload failed." },
        { status: 500 },
      );
    }
  }

  // Atlas takes an absolute local path — stage to a temp file first.
  if (atlas) {
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const { url } = await atlasUploadMedia(atlas, {
        filename: file.name || "upload",
        base64: buf.toString("base64"),
      });
      return NextResponse.json({ url, provider: "atlas" });
    } catch (err) {
      if (err instanceof AtlasError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Upload failed." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json(
    { error: "No upload backend configured — set a MuAPI or Atlas key." },
    { status: 503 },
  );
}
