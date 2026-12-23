import { NextResponse } from "next/server";
import { readSculptArtifact } from "@/lib/sculta/store";

export const dynamic = "force-dynamic";

/**
 * Serve saved sculpt artifacts from sculpt-data/.
 * `file` is strictly `<id>/<name>` with id `[\w-]+` and name room.glb or
 * preview-<n>.png — no traversal, plan.pipe is deliberately not servable
 * (the sanitized script is returned in the /api/sculpt response).
 */
const FILE_RE = /^([\w-]+)\/(room\.glb|preview-\d+\.png)$/;

const CONTENT_TYPES: Record<string, string> = {
  "room.glb": "model/gltf-binary",
  png: "image/png",
};

export async function GET(req: Request) {
  const file = new URL(req.url).searchParams.get("file") ?? "";
  const match = FILE_RE.exec(file);
  if (!match) {
    return NextResponse.json({ error: "Invalid file parameter." }, { status: 400 });
  }
  const [, id, name] = match;
  const buf = await readSculptArtifact(id, name);
  if (!buf) {
    return NextResponse.json({ error: "Artifact not found." }, { status: 404 });
  }
  const contentType =
    name === "room.glb" ? CONTENT_TYPES["room.glb"] : CONTENT_TYPES.png;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": contentType,
      // ids are unique per generation, so artifact content at <id>/<name> is immutable
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
