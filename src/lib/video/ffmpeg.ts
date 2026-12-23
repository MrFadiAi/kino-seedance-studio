import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

const FFMPEG = process.platform === "win32" ? "ffmpeg" : "ffmpeg";
const MAX_DOWNLOAD = 300 * 1024 * 1024;

/** Hosts we allow the server to fetch media from (our generation CDNs). */
const ALLOWED_HOST_SUFFIXES = [
  "aliyuncs.com",
  "volces.com",
  "muapi.ai",
  "fal.media",
  "fal.ai",
];

export class VideoError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "VideoError";
  }
}

export function assertFetchableUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new VideoError("Invalid media URL.");
  }
  if (parsed.protocol !== "https:") throw new VideoError("Only https media URLs.");
  if (!ALLOWED_HOST_SUFFIXES.some((h) => parsed.hostname.endsWith(h))) {
    throw new VideoError(`Host ${parsed.hostname} is not an allowed media host.`);
  }
}

async function ff(args: string[], opts: { cwd?: string } = {}): Promise<string> {
  try {
    const { stdout } = await exec(FFMPEG, args, { timeout: 240_000, maxBuffer: 16 * 1024 * 1024, ...opts });
    return stdout;
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err);
    throw new VideoError(`ffmpeg failed: ${detail}`, 500);
  }
}

interface Workspace_ {
  dir: string;
  cleanup: () => Promise<void>;
}

async function workspace(): Promise<Workspace_> {
  const dir = await mkdtemp(join(tmpdir(), "kino-video-"));
  return {
    dir,
    cleanup: () => rm(dir, { recursive: true, force: true }).catch(() => undefined),
  };
}

export async function downloadToTemp(url: string, dir: string, name: string): Promise<string> {
  assertFetchableUrl(url);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new VideoError(`Media fetch failed (HTTP ${res.status}).`, 502);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_DOWNLOAD) throw new VideoError("Media too large.", 413);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_DOWNLOAD) throw new VideoError("Media too large.", 413);
  const path = join(dir, name);
  await writeFile(path, buf);
  return path;
}

async function probeJson(path: string): Promise<Record<string, unknown>> {
  const { stdout } = await exec(
    "ffprobe",
    [
      "-v", "error",
      "-print_format", "json",
      "-show_streams",
      "-show_format",
      path,
    ],
    { timeout: 60_000 },
  );
  return JSON.parse(stdout) as Record<string, unknown>;
}

interface StreamInfo {
  codec?: string;
  width?: number;
  height?: number;
}

function videoStreamOf(probe: Record<string, unknown>): StreamInfo {
  const streams = (probe.streams ?? []) as Record<string, unknown>[];
  const v = streams.find((s) => s.codec_type === "video");
  return v ? { codec: String(v.codec_name), width: Number(v.width), height: Number(v.height) } : {};
}

export interface TitleCardSpec {
  title: string;
  subtitle?: string;
  /** Card length in seconds. Default 2.5, clamped to 1..6. */
  durationSec?: number;
}

/**
 * Render a tour title card as a standalone silent MP4: 1280×720, ink-950
 * (#0a0908) background, Arial-bold title, amber (#f59e1b) rule + subtitle
 * when provided. Runs with cwd=<workspace> so the staged `font.ttf` (same
 * staging trick as renderEdit) resolves by bare filename — no C:/ colon
 * escaping in the filter string, and the staged Arial Bold is actually
 * loaded (a relative fontfile from the app cwd silently falls back to a
 * fontconfig default elsewhere).
 */
async function renderTitleCard(dir: string, card: TitleCardSpec): Promise<string> {
  const { copyFile } = await import("node:fs/promises");
  try {
    await copyFile("C:\\Windows\\Fonts\\arialbd.ttf", join(dir, "font.ttf"));
  } catch {
    try {
      await copyFile("C:\\Windows\\Fonts\\arial.ttf", join(dir, "font.ttf"));
    } catch {
      throw new VideoError("Title card needs a Windows font (arialbd.ttf/arial.ttf).", 500);
    }
  }
  const duration = Math.min(6, Math.max(1, card.durationSec ?? 2.5));
  const titleSize = card.title.length > 40 ? 54 : 72;
  const filters: string[] = [
    `drawtext=fontfile=font.ttf:text='${escapeDrawText(card.title)}':fontsize=${titleSize}:fontcolor=white:x=(w-text_w)/2:y=${card.subtitle ? "h/2-100" : "(h-text_h)/2"}`,
  ];
  if (card.subtitle) {
    // Note drawbox's w/h refer to the BOX, the frame is iw/ih — using h/2
    // here would silently draw the rule off-frame (verified empirically).
    filters.push("drawbox=x=(iw-140)/2:y=ih/2-14:w=140:h=3:color=0xF59E1B:t=fill");
    filters.push(
      `drawtext=fontfile=font.ttf:text='${escapeDrawText(card.subtitle)}':fontsize=30:fontcolor=0xE7E5E4:x=(w-text_w)/2:y=h/2+22`,
    );
  }
  const out = join(dir, "titlecard.mp4");
  await ff(
    [
      "-y", "-loglevel", "error",
      "-f", "lavfi", "-i", `color=c=0x0A0908:s=1280x720:r=30:d=${duration.toFixed(2)}`,
      "-vf", filters.join(","),
      "-c:v", "libx264", "-preset", "medium", "-crf", "20",
      "-pix_fmt", "yuv420p",
      "-t", duration.toFixed(2),
      out,
    ],
    { cwd: dir },
  );
  return out;
}

/**
 * Concatenate clips into one MP4. Uses stream copy when every clip shares
 * codec + dimensions (our Seedance batches do); otherwise re-encodes to a
 * common 720p H.264 baseline for clean joins.
 *
 * Additive options:
 * - `titleCard`: renders a 1280×720 ink-950 (#0a0908) title card (Arial-bold
 *   title, amber rule + subtitle when provided) and prepends it to the
 *   sequence. A title card never matches the takes' codec/dims, so its
 *   presence always forces the normalize+re-encode path.
 * - `transition: "fadeblack"`: every clip boundary becomes a dip-to-black
 *   (0.4s fade in + 0.4s fade out per clip, scaled down for very short
 *   clips). Implemented as per-clip fades inside the existing concat filter
 *   graph — no xfade restructuring, total duration unchanged. Clips whose
 *   duration can't be probed keep hard cuts.
 */
export async function concatenate(
  urls: string[],
  opts: {
    audioUrl?: string;
    audioVolume?: number;
    titleCard?: TitleCardSpec;
    transition?: "cut" | "fadeblack";
  } = {},
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!urls.length) throw new VideoError("No clips to sequence.");
  const ws = await workspace();
  try {
    const files: string[] = [];
    if (opts.titleCard) {
      files.push(await renderTitleCard(ws.dir, opts.titleCard));
    }
    for (let i = 0; i < urls.length; i++) {
      files.push(await downloadToTemp(urls[i], ws.dir, `clip${String(i).padStart(3, "0")}.mp4`));
    }
    const probes = await Promise.all(files.map((f) => probeJson(f)));
    const infos = probes.map(videoStreamOf);
    const durations = probes.map(
      (p) => Number(((p.format ?? {}) as { duration?: string }).duration ?? 0),
    );
    // Stream copy needs uniform codecs/dims across the list — a title card
    // never matches the takes, and fades can't be applied without re-encode,
    // so either one forces the normalize+re-encode path.
    const uniform =
      !opts.titleCard &&
      opts.transition !== "fadeblack" &&
      infos.length > 0 &&
      infos.every(
        (i) =>
          i.codec === infos[0].codec &&
          i.width === infos[0].width &&
          i.height === infos[0].height,
      );

    const out = join(ws.dir, "sequence.mp4");
    if (uniform && !opts.audioUrl) {
      // Stream copy: list demuxer, no re-encode.
      const listPath = join(ws.dir, "list.txt");
      await writeFile(listPath, files.map((f) => `file '${f.replaceAll("\\", "/").replaceAll("'", "'\\''")}'`).join("\n"));
      await ff(["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", out]);
    } else {
      // Normalize + concat filter (also used when mixing narration underneath).
      const inputs: string[] = [];
      files.forEach((f) => inputs.push("-i", f));
      const filterParts: string[] = [];
      const n = files.length;
      const dip = opts.transition === "fadeblack";
      for (let i = 0; i < n; i++) {
        let chain = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:-1:-1,setsar=1,fps=30";
        if (dip) {
          const d = durations[i];
          if (Number.isFinite(d) && d > 0.3) {
            const fd = Math.min(0.4, d / 3).toFixed(2);
            const stOut = Math.max(0, d - Number(fd)).toFixed(2);
            chain += `,fade=t=in:st=0:d=${fd},fade=t=out:st=${stOut}:d=${fd}`;
          }
        }
        filterParts.push(`[${i}:v]${chain}[v${i}]`);
      }
      const vChain = filterParts.join(";") + ";" + Array.from({ length: n }, (_, i) => `[v${i}]`).join("") + `concat=n=${n}:v=1:a=0[v]`;
      let map: string[] = ["-map", "[v]"];
      let audioChain = "";
      if (opts.audioUrl) {
        const audioPath = await downloadToTemp(opts.audioUrl, ws.dir, "audio.bin");
        inputs.push("-i", audioPath);
        const vol = opts.audioVolume ?? 1;
        audioChain = `;[${n}:a]volume=${vol},aloop=loop=-1:size=2e+09[a]`;
        map = ["-map", "[v]", "-map", "[a]", "-shortest"];
      }
      await ff([
        "-y", "-loglevel", "error",
        ...inputs,
        "-filter_complex", vChain + audioChain,
        ...map,
        "-c:v", "libx264", "-preset", "medium", "-crf", "20",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        out,
      ]);
    }
    const buf = await readFile(out);
    return { buffer: buf, contentType: "video/mp4" };
  } finally {
    await ws.cleanup();
  }
}

/** Extract the last frame of a clip as a base64 data URL. */
export async function extractLastFrame(url: string): Promise<string> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const probe = await probeJson(clip);
    const format = (probe.format ?? {}) as { duration?: string };
    const duration = Number(format.duration ?? 0);
    const at = Math.max(0, duration - 0.1).toFixed(3);
    const frame = join(ws.dir, "last.png");
    await ff(["-y", "-loglevel", "error", "-ss", at, "-i", clip, "-vframes", "1", frame]);
    const buf = await readFile(frame);
    return `data:image/png;base64,${buf.toString("base64")}`;
  } finally {
    await ws.cleanup();
  }
}

/** Extract the first frame of a clip as a base64 data URL (finish-pass anchor). */
export async function extractFirstFrame(url: string): Promise<string> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const frame = join(ws.dir, "first.png");
    await ff(["-y", "-loglevel", "error", "-ss", "0.05", "-i", clip, "-vframes", "1", frame]);
    const buf = await readFile(frame);
    return `data:image/png;base64,${buf.toString("base64")}`;
  } finally {
    await ws.cleanup();
  }
}

/** First-frame poster as PNG bytes. */
export async function extractPoster(url: string): Promise<Buffer> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const poster = join(ws.dir, "poster.png");
    await ff(["-y", "-loglevel", "error", "-ss", "0.1", "-i", clip, "-vframes", "1", "-vf", "scale=640:-2", poster]);
    return await readFile(poster);
  } finally {
    await ws.cleanup();
  }
}

/** Duration of a remote clip in seconds (ffprobe). */
export async function probeDuration(url: string): Promise<number | undefined> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const probe = await probeJson(clip);
    const duration = Number(((probe.format ?? {}) as { duration?: string }).duration ?? 0);
    return Number.isFinite(duration) && duration > 0 ? duration : undefined;
  } catch {
    return undefined;
  } finally {
    await ws.cleanup();
  }
}

/** Sample N frames spread across a clip as JPEG base64 data URLs. */
export async function extractFrameSamples(
  url: string,
  count = 4,
): Promise<string[]> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const probe = await probeJson(clip);
    const duration = Number(((probe.format ?? {}) as { duration?: string }).duration ?? 0);
    const ats = Array.from({ length: count }, (_, i) =>
      Math.max(0.1, (duration * (i + 0.5)) / count),
    );
    const frames: string[] = [];
    for (let i = 0; i < ats.length; i++) {
      const frame = join(ws.dir, `frame${i}.jpg`);
      await ff([
        "-y", "-loglevel", "error",
        "-ss", ats[i].toFixed(2), "-i", clip,
        "-vframes", "1", "-vf", "scale=640:-2", frame,
      ]);
      frames.push(`data:image/jpeg;base64,${(await readFile(frame)).toString("base64")}`);
    }
    return frames;
  } finally {
    await ws.cleanup();
  }
}

/** Poster + duration in ONE download (probes the local temp file). */
export async function posterAndDuration(
  url: string,
): Promise<{ poster: Buffer; duration?: number }> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const probe = await probeJson(clip);
    const duration = Number(
      ((probe.format ?? {}) as { duration?: string }).duration ?? 0,
    );
    const poster = join(ws.dir, "poster.png");
    await ff([
      "-y", "-loglevel", "error",
      "-ss", "0.1", "-i", clip,
      "-vframes", "1", "-vf", "scale=640:-2", poster,
    ]);
    return {
      poster: await readFile(poster),
      duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
    };
  } finally {
    await ws.cleanup();
  }
}

/** Persist a rendered MP4 as a downloadable artifact; returns its id. */
export async function saveRender(buffer: Buffer): Promise<string> {
  const { randomUUID } = await import("node:crypto");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = join(process.cwd(), "renders");
  await mkdir(dir, { recursive: true });
  const id = randomUUID().slice(0, 12);
  await writeFile(join(dir, `${id}.mp4`), buffer);
  return id;
}

/** Center-crop a clip to 9:16 (1080×1920) for social cuts. */
export async function cropVertical(url: string): Promise<{ buffer: Buffer; contentType: string }> {
  const ws = await workspace();
  try {
    const clip = await downloadToTemp(url, ws.dir, "clip.mp4");
    const out = join(ws.dir, "vertical.mp4");
    await ff([
      "-y", "-loglevel", "error", "-i", clip,
      "-vf", "crop=ih*9/16:ih,scale=1080:1920",
      "-c:v", "libx264", "-preset", "medium", "-crf", "20",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart",
      out,
    ]);
    return { buffer: await readFile(out), contentType: "video/mp4" };
  } finally {
    await ws.cleanup();
  }
}

// ── Edit-tab render engine ──────────────────────────────────────────────────

export interface EditRenderClip {
  videoUrl: string;
  start: number;
  end: number;
}

export interface EditRenderText {
  text: string;
  from: number;
  to: number;
}

/** Escape a string for use inside a drawtext filter. */
function escapeDrawText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/,/g, "\\,");
}

/**
 * Full edit render: trims → normalize → joins (hard cut or crossfade) →
 * burned captions → narration mixed under. The CapCut pipeline.
 */
export async function renderEdit(input: {
  clips: EditRenderClip[];
  /** "cut" or any ffmpeg xfade transition name ("fade", "wipeleft", …). */
  transition: string;
  transitionDuration: number;
  audioUrl?: string;
  audioVolume: number;
  texts: EditRenderText[];
}): Promise<{ buffer: Buffer; contentType: string }> {
  if (input.clips.length === 0) throw new VideoError("No clips on the timeline.");
  const ws = await workspace();
  try {
    // Stage A — trim + normalize every clip to a common baseline.
    const norms: string[] = [];
    for (let i = 0; i < input.clips.length; i++) {
      const c = input.clips[i];
      const src = await downloadToTemp(c.videoUrl, ws.dir, `src${i}.mp4`);
      const dur = Math.max(0.2, c.end - c.start);
      const out = join(ws.dir, `norm${i}.mp4`);
      await ff([
        "-y", "-loglevel", "error",
        "-ss", c.start.toFixed(3), "-t", dur.toFixed(3), "-i", src,
        "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:-1:-1,setsar=1,fps=30",
        "-af", "aresample=44100,aformat=channel_layouts=stereo",
        "-c:v", "libx264", "-crf", "20", "-preset", "medium",
        "-c:a", "aac", "-b:a", "128k",
        out,
      ]);
      norms.push(out);
    }

    // Stage B — join.
    const xfadeName = input.transition === "crossfade" ? "fade" : input.transition;
    const D = Math.min(
      input.transition !== "cut" ? Math.max(0.2, input.transitionDuration) : 0,
      ...norms.map(() => Number.MAX_SAFE_INTEGER),
    );
    const durations = await Promise.all(
      norms.map(async (f) => {
        const probe = await probeJson(f);
        return Number(((probe.format ?? {}) as { duration?: string }).duration ?? 0);
      }),
    );

    let base = join(ws.dir, "base.mp4");
    if (input.clips.length === 1 || input.transition === "cut" || D === 0) {
      const listPath = join(ws.dir, "list.txt");
      await writeFile(
        listPath,
        norms.map((f) => `file '${f.replaceAll("\\", "/").replaceAll("'", "'\\''")}'`).join("\n"),
      );
      await ff(["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", base]);
    } else {
      // xfade/acrossfade chain across normalized clips.
      const inputs: string[] = [];
      norms.forEach((f) => inputs.push("-i", f));
      const parts: string[] = [];
      // video chain
      let vLabel = "0:v";
      let offset = durations[0] - D;
      for (let i = 1; i < norms.length; i++) {
        const outLabel = `xv${i}`;
        parts.push(`[${vLabel}][${i}:v]xfade=transition=${xfadeName}:duration=${D.toFixed(2)}:offset=${Math.max(0, offset).toFixed(3)}[${outLabel}]`);
        vLabel = outLabel;
        offset += durations[i] - D;
      }
      // audio chain
      let aLabel = "0:a";
      for (let i = 1; i < norms.length; i++) {
        const outLabel = `xa${i}`;
        parts.push(`[${aLabel}][${i}:a]acrossfade=d=${D.toFixed(2)}[${outLabel}]`);
        aLabel = outLabel;
      }
      await ff([
        "-y", "-loglevel", "error", ...inputs,
        "-filter_complex", parts.join(";"),
        "-map", `[${vLabel}]`, "-map", `[${aLabel}]`,
        "-c:v", "libx264", "-crf", "20", "-preset", "medium",
        "-c:a", "aac", "-b:a", "128k",
        base,
      ]);
    }

    // Stage C — captions + narration.
    const needsText = input.texts.length > 0;
    const needsAudio = Boolean(input.audioUrl);
    if (!needsText && !needsAudio) {
      return { buffer: await readFile(base), contentType: "video/mp4" };
    }

    // Stage A5 — stage a font into the workspace for drawtext (avoids the
    // C:/ colon-escaping minefield in filter strings).
    if (needsText) {
      const { copyFile } = await import("node:fs/promises");
      try {
        await copyFile("C:\\Windows\\Fonts\\arialbd.ttf", join(ws.dir, "font.ttf"));
      } catch {
        await copyFile("C:\\Windows\\Fonts\\arial.ttf", join(ws.dir, "font.ttf"));
      }
    }

    const out = join(ws.dir, "final.mp4");
    const args: string[] = ["-y", "-loglevel", "error", "-i", base];
    if (needsAudio && input.audioUrl) {
      args.push("-i", await downloadToTemp(input.audioUrl, ws.dir, "narration.bin"));
    }

    const filters: string[] = [];
    if (needsText) {
      for (const t of input.texts) {
        filters.push(
          `drawtext=fontfile=font.ttf:text='${escapeDrawText(t.text)}':fontsize=44:fontcolor=white:borderw=2:bordercolor=black@0.75:box=1:boxcolor=black@0.30:boxborderw=14:x=(w-text_w)/2:y=h-150:enable='between(t,${t.from.toFixed(2)},${t.to.toFixed(2)})'`,
        );
      }
    }

    if (needsAudio) {
      // Mix narration under the base audio (looped to cover, video-length).
      const fc =
        `[1:a]volume=${input.audioVolume.toFixed(2)},aloop=loop=-1:size=2000000000[na];` +
        `[0:a][na]amix=inputs=2:duration=first:normalize=0[aout]`;
      args.push(
        "-filter_complex",
        (filters.length ? `[0:v]${filters.join(",")}[vout];` : "") + fc,
      );
      if (filters.length) args.push("-map", "[vout]");
      else args.push("-map", "0:v");
      args.push("-map", "[aout]");
    } else {
      args.push("-vf", filters.join(","));
      args.push("-map", "0:v", "-map", "0:a");
    }
    args.push(
      "-c:v", "libx264", "-crf", "20", "-preset", "medium",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart",
      out,
    );
    await ff(args);
    return { buffer: await readFile(out), contentType: "video/mp4" };
  } finally {
    await ws.cleanup();
  }
}
