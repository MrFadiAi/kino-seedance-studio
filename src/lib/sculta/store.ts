import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * On-disk store for sculpt artifacts: <cwd>/sculpt-data/<model3dId>/.
 *
 * Deliberately NOT under public/ — Next only guarantees build-time public
 * assets in production deployments, and this keeps generated GLBs out of git
 * (sculpt-data/ is .gitignore'd). Artifacts are served by
 * GET /api/sculpt/asset?file=<id>/<name>.
 */

/** Per-call (not module-load) so a changed cwd is respected — same as saveRender. */
function sculptDataDir(): string {
  return join(process.cwd(), "sculpt-data");
}

/** Same id scheme as saveRender (ffmpeg.ts) — fits the asset route's `[\w-]+`. */
export function newSculptId(): string {
  return randomUUID().slice(0, 12);
}

export interface SculptArtifacts {
  glb: Buffer;
  png: Buffer | null;
  /** Sanitized Sculta-Pipe source, kept alongside the artifacts for provenance. */
  pipe: string;
}

export async function saveSculptArtifacts(art: SculptArtifacts): Promise<string> {
  const id = newSculptId();
  const dir = join(sculptDataDir(), id);
  await mkdir(dir, { recursive: true });
  const writes: Promise<unknown>[] = [
    writeFile(join(dir, "room.glb"), art.glb),
    writeFile(join(dir, "plan.pipe"), art.pipe, "utf8"),
  ];
  if (art.png) {
    writes.push(writeFile(join(dir, "preview-0.png"), art.png));
  }
  await Promise.all(writes);
  return id;
}

/**
 * Read a saved artifact. `name` must be room.glb or preview-<n>.png — the same
 * allow-list as the asset route, re-checked here so no caller can widen it.
 * Returns null when the file does not exist.
 */
export async function readSculptArtifact(
  id: string,
  name: string,
): Promise<Buffer | null> {
  if (!/^[\w-]+$/.test(id) || !/^(room\.glb|preview-\d+\.png)$/.test(name)) {
    return null;
  }
  return readFile(join(sculptDataDir(), id, name)).catch(() => null);
}
