import "server-only";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/**
 * Atlas Cloud MCP client — spawns the official `atlascloud-mcp` stdio server
 * (https://www.atlascloud.ai/docs/mcp-server) and talks MCP.
 *
 * Tool input schemas are DYNAMIC (per-model), so generate calls pass a
 * params object through and let the server validate against the model.
 */

const CALL_TIMEOUT_MS = 150_000;
const CONNECT_TIMEOUT_MS = 45_000;

interface CachedConnection {
  key: string;
  client: Client;
}

let cached: CachedConnection | null = null;
let connecting: Promise<CachedConnection> | null = null;

export class AtlasError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
    this.name = "AtlasError";
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new AtlasError(`Atlas MCP ${what} timed out.`, 504)), ms),
    ),
  ]);
}

async function connect(key: string): Promise<CachedConnection> {
  if (cached?.key === key) return cached;
  if (connecting) return connecting;

  connecting = (async () => {
    const client = new Client(
      { name: "kino-seedance-studio", version: "0.1.0" },
      { capabilities: {} },
    );
    const command = process.platform === "win32" ? "npx.cmd" : "npx";
    const transport = new StdioClientTransport({
      command,
      args: ["-y", "atlascloud-mcp"],
      env: {
        PATH: process.env.PATH ?? "",
        ATLASCLOUD_API_KEY: key,
      },
      stderr: "pipe",
    });
    try {
      await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, "connect");
    } catch (err) {
      try {
        await transport.close();
      } catch {
        // best effort
      }
      throw new AtlasError(
        `Could not start the Atlas MCP server: ${err instanceof Error ? err.message : String(err)}`,
        503,
      );
    }
    const conn: CachedConnection = { key, client };
    cached = conn;
    return conn;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

function dropConnection(): void {
  cached = null;
}

/** Extract readable text/JSON from an MCP tool result. */
function parseResult(result: unknown): unknown {
  const res = result as { content?: { type?: string; text?: string }[]; isError?: boolean };
  const text = res?.content
    ?.filter((c) => !c.type || c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n")
    .trim();
  if (res?.isError) {
    throw new AtlasError(text?.slice(0, 400) || "Atlas MCP tool reported an error.");
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

/**
 * Atlas tools often answer in markdown ("- **URL**: https://…"). Pull a
 * https URL out of a text blob, preferring ones labelled URL/video/output.
 */
function urlFromText(value: unknown): string | undefined {
  const text = typeof value === "string" ? value : "";
  if (!text) return undefined;
  const labelled = text.match(/\*\*(?:URL|Video|Output|Result)\*\*:?\s*(https:\/\/\S+)/i);
  if (labelled) return labelled[1].replace(/[).,]+$/, "");
  const bare = text.match(/https:\/\/\S+\.(?:mp4|mov|webm|png|jpe?g|webp|mp3|wav)\S*/i);
  return bare?.[0].replace(/[).,]+$/, "");
}

/** Prediction ids also arrive as markdown: "- **Prediction ID**: `abc123`". */
function idFromText(value: unknown): string | undefined {
  const text = typeof value === "string" ? value : "";
  if (!text) return undefined;
  const labelled = text.match(/\*\*Prediction ID\*\*:?\s*`?([a-zA-Z0-9_-]{8,})`?/i);
  if (labelled) return labelled[1];
  const backticked = text.match(/`([a-zA-Z0-9]{16,64})`/);
  return backticked?.[1];
}

async function call(key: string, name: string, args: Record<string, unknown>): Promise<unknown> {
  const { client } = await connect(key);
  try {
    const result = await withTimeout(
      client.callTool({ name, arguments: args }),
      CALL_TIMEOUT_MS,
      name,
    );
    return parseResult(result);
  } catch (err) {
    if (err instanceof AtlasError) {
      // Broken pipe / timeout likely means the child process died — reconnect
      // on the next call.
      dropConnection();
      throw err;
    }
    dropConnection();
    throw new AtlasError(
      `Atlas MCP ${name} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ── Prediction helpers ──────────────────────────────────────────────────────

function findDeep(value: unknown, keys: string[], depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== "object") return undefined;
  const obj = value as Record<string, unknown>;
  for (const k of keys) {
    if (typeof obj[k] === "string" && obj[k]) return obj[k];
  }
  for (const v of Object.values(obj)) {
    const found = findDeep(v, keys, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

export interface AtlasGenerateResult {
  predictionId: string;
}

export async function atlasGenerateVideo(
  key: string,
  input: { model: string; params?: Record<string, unknown> },
): Promise<AtlasGenerateResult> {
  const out = await call(key, "atlas_generate_video", {
    model: input.model,
    params: input.params ?? {},
  });
  const id =
    findDeep(out, ["prediction_id", "predictionId", "task_id", "taskId", "id"]) ??
    idFromText((out as { text?: string }).text);
  if (typeof id !== "string" || !id) {
    throw new AtlasError(
      `Atlas returned no prediction id: ${JSON.stringify(out).slice(0, 300)}`,
    );
  }
  return { predictionId: id };
}

export interface AtlasPredictionResult {
  status: "queued" | "rendering" | "completed" | "failed";
  videoUrl?: string;
  error?: string;
}

export async function atlasGetPrediction(key: string, predictionId: string): Promise<AtlasPredictionResult> {
  const out = await call(key, "atlas_get_prediction", { prediction_id: predictionId });
  const text = (out as { text?: string }).text;
  const rawStatus = String(
    findDeep(out, ["status", "state", "prediction_status"]) ?? "",
  ).toLowerCase();
  const videoUrl =
    findDeep(out, ["video_url", "videoUrl", "video", "url", "output_url", "result_url"]) ??
    urlFromText(text);
  const error = findDeep(out, ["error", "message"]);

  // Markdown answers carry status words in prose too.
  const statusInText =
    /\b(succeeded|completed|success|done)\b/i.test(text ?? "") ? "completed" :
    /\b(failed|error|cancelled|canceled)\b/i.test(text ?? "") ? "failed" : "";

  if (["succeeded", "completed", "success", "done"].includes(rawStatus) || statusInText === "completed") {
    if (typeof videoUrl === "string" && videoUrl.startsWith("http")) {
      return { status: "completed", videoUrl };
    }
    return { status: "rendering" };
  }
  if (["failed", "error", "canceled", "cancelled"].includes(rawStatus) || statusInText === "failed") {
    return {
      status: "failed",
      error: typeof error === "string" ? error : (text?.slice(0, 300) || "Generation failed on Atlas."),
    };
  }
  return { status: rawStatus.includes("process") || rawStatus.includes("run") ? "rendering" : "queued" };
}

// ── Balance / audio ─────────────────────────────────────────────────────────

export interface AtlasBalance {
  available?: string;
  cash?: string;
  bonus?: string;
  raw?: string;
}

let balanceCache: { at: number; value: AtlasBalance } | null = null;

export async function atlasBalance(key: string): Promise<AtlasBalance> {
  if (balanceCache && Date.now() - balanceCache.at < 30_000) {
    return balanceCache.value;
  }
  const out = await call(key, "atlas_get_balance", {});
  const text = (out as { text?: string }).text ?? JSON.stringify(out);
  const pick = (label: string) => text.match(new RegExp(`\\*\\*${label}\\*\\*:\\s*\\$?([0-9.,]+)`))?.[1];
  const value: AtlasBalance = {
    available: pick("Available"),
    cash: pick("Cash"),
    bonus: pick("Bonus"),
    raw: text.slice(0, 200),
  };
  balanceCache = { at: Date.now(), value };
  return value;
}

let audioModelsCache: { at: number; models: string[] } | null = null;

async function atlasAudioModels(key: string): Promise<string[]> {
  if (audioModelsCache && Date.now() - audioModelsCache.at < CATALOG_TTL_MS) {
    return audioModelsCache.models;
  }
  const out = await call(key, "atlas_list_models", { type: "Audio" });
  const text = (out as { text?: string }).text ?? "";
  const re = /\(`([^`]+)`\)/g;
  const ids: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) ids.push(m[1]);
  const tts = ids.filter((id) => /tts|speech|voice/i.test(id));
  const models = tts.length ? tts : ids;
  audioModelsCache = { at: Date.now(), models: models.slice(0, 20) };
  return audioModelsCache.models;
}

export interface AtlasAudioResult {
  predictionId: string;
  model: string;
}

export async function atlasGenerateAudio(
  key: string,
  input: { text: string; voice?: string },
): Promise<AtlasAudioResult> {
  const models = await atlasAudioModels(key);
  if (!models.length) {
    throw new AtlasError("No audio/TTS models found on Atlas.");
  }
  const model = models[0];
  const params: Record<string, unknown> = { text: input.text };
  if (input.voice) params.voice = input.voice;
  const out = await call(key, "atlas_generate_audio", { model, params });
  const id =
    findDeep(out, ["prediction_id", "predictionId", "id"]) ??
    idFromText((out as { text?: string }).text);
  if (typeof id !== "string" || !id) {
    throw new AtlasError(`Atlas audio returned no prediction id: ${JSON.stringify(out).slice(0, 200)}`);
  }
  return { predictionId: id, model };
}

// ── Catalog (cached) ────────────────────────────────────────────────────────

export interface AtlasModelInfo {
  id: string;
  description?: string;
  /** Atlas-reported base price, e.g. "$0.134/req" or "$0.02/s". */
  price?: string;
}

interface CatalogCache {
  at: number;
  models: AtlasModelInfo[];
}

let catalogCache: CatalogCache | null = null;
const CATALOG_TTL_MS = 10 * 60 * 1000;

export async function atlasVideoModels(key: string): Promise<AtlasModelInfo[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.models;
  }
  const out = await call(key, "atlas_list_models", { type: "Video" });
  // The tool returns a markdown catalog:
  //   - **Name** (`vendor/model/path`)
  //     One-line description.
  //     Provider: VENDOR
  const text =
    typeof (out as { text?: string }).text === "string"
      ? (out as { text: string }).text
      : JSON.stringify(out);
  const re =
    /- \*\*(.+?)\*\* \(`([^`]+)`\)\s*\n\s+(.+?)\s*\n\s+Provider: ([^\n]+)/g;
  const all: AtlasModelInfo[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    all.push({
      id: m[2],
      description: `${m[3].slice(0, 140)} [${m[4].trim()}]`,
    });
  }
  // Curate for the system prompt: frontier families first, then cap.
  const PRIORITY = [
    "seedance",
    "kling",
    "sora",
    "veo",
    "h3",
    "wan",
    "happyhorse",
    "grok",
  ];
  const seen = new Set<string>();
  const curated: AtlasModelInfo[] = [];
  for (const family of PRIORITY) {
    for (const model of all) {
      if (curated.length >= 24) break;
      if (model.id.toLowerCase().includes(family) && !seen.has(model.id)) {
        seen.add(model.id);
        curated.push(model);
      }
    }
  }
  for (const model of all) {
    if (curated.length >= 28) break;
    if (!seen.has(model.id)) {
      seen.add(model.id);
      curated.push(model);
    }
  }
  const models = curated.length ? curated : all.slice(0, 28);
  catalogCache = { at: Date.now(), models };
  return models;
}

let pricingCache: { at: number; models: AtlasModelInfo[] } | null = null;

/**
 * Catalog enriched with per-model base pricing (from atlas_get_model_info,
 * parallel, cached 10 min). Used by the UI picker; the chat prompt keeps the
 * fast un-priced catalog.
 */
export async function atlasModelsPriced(key: string): Promise<AtlasModelInfo[]> {
  if (pricingCache && Date.now() - pricingCache.at < CATALOG_TTL_MS) {
    return pricingCache.models;
  }
  const models = await atlasVideoModels(key);
  const priced = await Promise.all(
    models.map(async (m) => {
      try {
        const out = await call(key, "atlas_get_model_info", { model: m.id });
        const text = (out as { text?: string }).text ?? "";
        const base = text.match(/-?\s*(?:\*\*)?Base(?:\*\*)?:\s*\$([0-9.]+)\s*\/\s*(request|second)/i);
        if (base) {
          return { ...m, price: `$${base[1]}/${base[2] === "second" ? "s" : "req"}` };
        }
        return m;
      } catch {
        return m;
      }
    }),
  );
  pricingCache = { at: Date.now(), models: priced };
  return priced;
}

/**
 * Upload media via atlas_upload_media, which takes an ABSOLUTE local file
 * path. We stage the bytes to a temp file, upload, then clean up.
 */
export async function atlasUploadMedia(
  key: string,
  input: { filename: string; base64: string },
): Promise<{ url: string }> {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");

  const dir = await mkdtemp(join(tmpdir(), "kino-atlas-"));
  const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "upload";
  const filePath = join(dir, safeName);
  try {
    await writeFile(filePath, Buffer.from(input.base64, "base64"));
    const out = await call(key, "atlas_upload_media", { file_path: filePath });
    const url =
      findDeep(out, ["url", "file_url", "upload_url", "link"]) ??
      urlFromText((out as { text?: string }).text);
    if (typeof url !== "string" || !url.startsWith("http")) {
      throw new AtlasError(
        `Atlas upload returned no URL: ${JSON.stringify(out).slice(0, 250)}`,
      );
    }
    return { url };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
