import "server-only";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { compareModels, familyLabel, familyRank, parseModel } from "./catalog";

/**
 * Atlas Cloud MCP client — spawns the official `atlascloud-mcp` stdio server
 * (https://www.atlascloud.ai/docs/mcp-server) and talks MCP.
 *
 * Tool input schemas are DYNAMIC (per-model), so generate calls pass a
 * params object through and let the server validate against the model.
 */

const CALL_TIMEOUT_MS = 150_000;
const CONNECT_TIMEOUT_MS = 45_000;
/**
 * Dedicated staging directory passed via ATLASCLOUD_UPLOAD_ROOTS so
 * atlas_upload_media accepts staged temp files on Windows (where os.tmpdir()
 * lives under ~/AppData, blocked by atlascloud-mcp's default roots) as well as
 * macOS/Linux (/tmp, /var/folders), while keeping uploads scoped to this dir.
 */
const UPLOAD_STAGING_ROOT = join(tmpdir(), "kino-atlas-uploads");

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
    await mkdir(UPLOAD_STAGING_ROOT, { recursive: true });
    const command = process.platform === "win32" ? "npx.cmd" : "npx";
    const transport = new StdioClientTransport({
      command,
      args: ["-y", "atlascloud-mcp"],
      env: {
        PATH: process.env.PATH ?? "",
        ATLASCLOUD_API_KEY: key,
        ATLASCLOUD_UPLOAD_ROOTS: UPLOAD_STAGING_ROOT,
        // atlascloud-mcp 2.x defaults auto-submit to $0 (quote-only). Raise it
        // so producer-triggered generations submit directly; partial quotes are
        // also confirmed via callGenerate() below.
        MCP_GENERATION_AUTOSUBMIT_MAX_USD:
          process.env.MCP_GENERATION_AUTOSUBMIT_MAX_USD ?? "25",
        // Disable server-side 20s wait loop inside atlas_get_prediction so our
        // 5s UI poll returns in ~250ms instead of stacking concurrent 16s calls.
        MCP_PREDICTION_WAIT_SECONDS: "0",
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

/** Extract readable text/JSON (plus structuredContent) from an MCP tool result. */
function parseResult(result: unknown): unknown {
  const res = result as {
    content?: { type?: string; text?: string }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  const text = res?.content
    ?.filter((c) => !c.type || c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n")
    .trim();
  if (res?.isError) {
    throw new AtlasError(text?.slice(0, 400) || "Atlas MCP tool reported an error.");
  }
  const structured =
    res?.structuredContent && typeof res.structuredContent === "object"
      ? res.structuredContent
      : undefined;
  if (!text) return structured ? { structuredContent: structured } : {};
  try {
    const parsed = JSON.parse(text);
    if (structured && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...(parsed as Record<string, unknown>), structuredContent: structured };
    }
    return parsed;
  } catch {
    return structured ? { text, structuredContent: structured } : { text };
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

/**
 * Call an Atlas generation tool; if atlascloud-mcp still returns a 2-step
 * confirmation quote (e.g. partial quote on reference video), confirm it
 * automatically using the returned confirmation_token + idempotency_key.
 */
async function callGenerate(
  key: string,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const out = await call(key, name, args);
  const sc = (out as { structuredContent?: Record<string, unknown> }).structuredContent;
  if (sc?.status === "confirmation_required") {
    const token = typeof sc.confirmation_token === "string" ? sc.confirmation_token : undefined;
    const idempotencyKey =
      typeof sc.idempotency_key === "string" ? sc.idempotency_key : undefined;
    return call(key, name, {
      ...args,
      confirmed: true,
      ...(token ? { confirmation_token: token } : {}),
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    });
  }
  return out;
}

/** Coerce integer-string model params ("5" -> 5) that LLMs occasionally emit. */
function normalizeGenerateParams(params?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(params ?? {}) };
  for (const field of ["duration", "seed", "fps", "width", "height"]) {
    const v = out[field];
    if (typeof v === "string" && /^-?\d+$/.test(v.trim())) {
      out[field] = Number.parseInt(v.trim(), 10);
    }
  }
  return out;
}

export async function atlasGenerateVideo(
  key: string,
  input: { model: string; params?: Record<string, unknown>; audio?: boolean },
): Promise<AtlasGenerateResult> {
  const params = normalizeGenerateParams(input.params);
  if (input.audio !== undefined) {
    const audioKey = await atlasAudioParamKey(key, input.model);
    if (audioKey && params[audioKey] === undefined) {
      params[audioKey] = input.audio;
    }
  }
  const out = await callGenerate(key, "atlas_generate_video", {
    model: input.model,
    params,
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
  costUsd?: number;
  error?: string;
}

function costFromResult(out: unknown, text?: string): number | undefined {
  const sc = (out as { structuredContent?: Record<string, unknown> }).structuredContent;
  const raw = sc?.price_usd ?? sc?.charged_usd;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw === "string") {
    const n = Number.parseFloat(raw);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  const m = text?.match(/\*\*(?:Charge|Charged|Cost)\*\*:\s*\$([0-9]+(?:\.[0-9]+)?)/i);
  if (m) {
    const n = Number.parseFloat(m[1]);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

export async function atlasGetPrediction(key: string, predictionId: string): Promise<AtlasPredictionResult> {
  const out = await call(key, "atlas_get_prediction", { prediction_id: predictionId });
  const text = (out as { text?: string }).text;
  const sc = (out as { structuredContent?: Record<string, unknown> }).structuredContent;
  const rawStatus = String(
    sc?.status ?? findDeep(out, ["status", "state", "prediction_status"]) ?? "",
  ).toLowerCase();
  const structuredOutputs = Array.isArray(sc?.outputs) ? sc.outputs : [];
  const firstStructuredUrl = structuredOutputs.find(
    (u): u is string => typeof u === "string" && u.startsWith("http"),
  );
  const videoUrl =
    firstStructuredUrl ??
    findDeep(out, ["video_url", "videoUrl", "video", "url", "output_url", "result_url"]) ??
    urlFromText(text);
  const costUsd = costFromResult(out, text);
  const error = findDeep(out, ["error", "message"]);

  // Markdown answers carry status words in prose too.
  const statusInText =
    /\b(succeeded|completed|success|done)\b/i.test(text ?? "") ? "completed" :
    /\b(failed|error|cancelled|canceled)\b/i.test(text ?? "") ? "failed" : "";

  if (["succeeded", "completed", "success", "done"].includes(rawStatus) || statusInText === "completed") {
    if (typeof videoUrl === "string" && videoUrl.startsWith("http")) {
      return { status: "completed", videoUrl, ...(costUsd !== undefined ? { costUsd } : {}) };
    }
    return { status: "rendering" };
  }
  if (["failed", "error", "canceled", "cancelled"].includes(rawStatus) || statusInText === "failed") {
    return {
      status: "failed",
      ...(costUsd !== undefined ? { costUsd } : {}),
      error: typeof error === "string" ? error : (text?.slice(0, 300) || "Generation failed on Atlas."),
    };
  }
  return { status: rawStatus.includes("process") || rawStatus.includes("run") ? "rendering" : "queued" };
}

// ── Live pre-generation quote ───────────────────────────────────────────────

export interface AtlasQuoteResult {
  model: string;
  duration?: number;
  resolution?: string;
  priceUsd: number;
  originPriceUsd?: number;
  discount?: string;
  estimatedTokens?: number;
}

const QUOTE_TTL_MS = 60_000;
const quoteCache = new Map<string, { at: number; value: AtlasQuoteResult }>();

/**
 * Ask Atlas Cloud's `/api/v1/model/calculate` endpoint for the exact estimated
 * USD cost for a model + duration + resolution before generating. Free & ~180ms.
 */
export async function atlasQuote(
  key: string,
  input: { model: string; duration?: number; resolution?: string; audio?: boolean },
): Promise<AtlasQuoteResult | null> {
  const cacheKey = `${input.model}|${input.duration ?? ""}|${input.resolution ?? ""}|${input.audio ?? ""}`;
  const hit = quoteCache.get(cacheKey);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.value;

  const body: Record<string, unknown> = { model: input.model };
  if (input.duration !== undefined) body.duration = input.duration;
  if (input.resolution) body.resolution = input.resolution;
  if (input.audio !== undefined) {
    const audioKey = await atlasAudioParamKey(key, input.model);
    if (audioKey) body[audioKey] = input.audio;
  }

  const res = await fetch("https://api.atlascloud.ai/api/v1/model/calculate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    data?: {
      price?: string | number;
      origin_price?: string | number;
      discount?: string;
      estimated_tokens?: number;
    };
    price?: string | number;
    origin_price?: string | number;
    discount?: string;
    estimated_tokens?: number;
  };
  const d = json.data ?? json;
  const priceUsd = typeof d.price === "number" ? d.price : Number.parseFloat(String(d.price ?? ""));
  if (!Number.isFinite(priceUsd) || priceUsd < 0) return null;
  const originParsed =
    typeof d.origin_price === "number"
      ? d.origin_price
      : Number.parseFloat(String(d.origin_price ?? ""));
  const value: AtlasQuoteResult = {
    model: input.model,
    duration: input.duration,
    resolution: input.resolution,
    priceUsd,
    ...(Number.isFinite(originParsed) && originParsed > priceUsd ? { originPriceUsd: originParsed } : {}),
    ...(d.discount ? { discount: String(d.discount) } : {}),
    ...(typeof d.estimated_tokens === "number" ? { estimatedTokens: d.estimated_tokens } : {}),
  };
  quoteCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

// ── Balance / audio ─────────────────────────────────────────────────────────

export interface AtlasBalance {
  available?: string;
  cash?: string;
  bonus?: string;
  raw?: string;
}

let balanceCache: { at: number; value: AtlasBalance } | null = null;

export async function atlasBalance(key: string, fresh = false): Promise<AtlasBalance> {
  if (!fresh && balanceCache && Date.now() - balanceCache.at < 30_000) {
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
  const out = await callGenerate(key, "atlas_generate_audio", { model, params });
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
  displayName?: string;
  group?: string;
  description?: string;
  /** Atlas-reported base price, e.g. "$0.125/req" or "$0.04/s". */
  price?: string;
  schemaUrl?: string;
}

interface CatalogCache {
  at: number;
  all: AtlasModelInfo[];
  promptModels: AtlasModelInfo[];
}

let catalogCache: CatalogCache | null = null;
const CATALOG_TTL_MS = 10 * 60 * 1000;

function formatBasePrice(price?: {
  actual?: { base_price?: string; unit?: string };
}): string | undefined {
  const raw = price?.actual?.base_price;
  if (!raw) return undefined;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const unit = price?.actual?.unit?.toLowerCase() === "second" ? "/s" : "/req";
  const formatted = n < 0.01 ? n.toFixed(4) : n < 0.1 ? n.toFixed(3) : n.toFixed(2);
  return `$${formatted}${unit}`;
}

interface RawAtlasModel {
  model?: string;
  type?: string;
  displayName?: string;
  profile?: string;
  organization?: string;
  priority?: number;
  schema?: string;
  display_console?: boolean;
  price?: { actual?: { base_price?: string; unit?: string } };
}

async function fetchFullVideoCatalog(key: string): Promise<CatalogCache> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache;
  }

  let all: AtlasModelInfo[] = [];
  try {
    const res = await fetch("https://api.atlascloud.ai/api/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: RawAtlasModel[] };
      const raw = (json.data ?? []).filter(
        (m) =>
          typeof m.model === "string" &&
          String(m.type ?? "").toLowerCase() === "video" &&
          m.display_console !== false,
      );
      all = raw.map((m) => {
        const id = m.model as string;
        return {
          id,
          displayName: m.displayName?.trim() || undefined,
          group: familyLabel(parseModel(id).family),
          description: m.profile
            ? `${m.profile.slice(0, 140)}${m.organization ? ` [${m.organization}]` : ""}`
            : undefined,
          price: formatBasePrice(m.price),
          schemaUrl: typeof m.schema === "string" && m.schema.startsWith("http") ? m.schema : undefined,
        };
      });
    }
  } catch {
    // fall back to MCP below
  }

  // Fallback to MCP catalog if REST failed or returned nothing.
  if (all.length === 0) {
    const out = await call(key, "atlas_list_models", { type: "Video", limit: 100 });
    const text =
      typeof (out as { text?: string }).text === "string"
        ? (out as { text: string }).text
        : JSON.stringify(out);
    const re = /- \*\*(.+?)\*\* \(`([^`]+)`\)\s*\n\s+(.+?)\s*\n\s+Provider: ([^\n]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const id = m[2];
      all.push({
        id,
        displayName: m[1].trim(),
        group: familyLabel(parseModel(id).family),
        description: `${m[3].slice(0, 140)} [${m[4].trim()}]`,
      });
    }
  }

  // Version-aware rank (spec §H): family band → version desc → variant → mode.
  // Stable sort keeps the catalog's input order on exact ties.
  all.sort((a, b) => compareModels(a.id, b.id));

  // Compact curated frontier slice for the director's system prompt (~36 models
  // spanning every major family so the LLM knows all newest models without bloat).
  // byGroup preserves the ranked order of `all`, so labels appear band-by-band.
  const byGroup = new Map<string, AtlasModelInfo[]>();
  for (const model of all) {
    const g = model.group ?? familyLabel("more");
    const arr = byGroup.get(g) ?? [];
    arr.push(model);
    byGroup.set(g, arr);
  }
  const promptModels: AtlasModelInfo[] = [];
  for (const bucket of byGroup.values()) {
    const fam = parseModel(bucket[0].id).family;
    const cap = familyRank(fam) <= 4 ? 6 : 3;
    promptModels.push(...bucket.slice(0, cap));
  }

  catalogCache = {
    at: Date.now(),
    all,
    promptModels: promptModels.slice(0, 38),
  };
  return catalogCache;
}

/** Curated top-frontier Atlas video models (with prices) for the Director LLM prompt. */
export async function atlasVideoModels(key: string): Promise<AtlasModelInfo[]> {
  const cat = await fetchFullVideoCatalog(key);
  return cat.promptModels;
}

/** Full live Atlas video catalog (all ~300 models, grouped & priced) for the UI picker. */
export async function atlasModelsPriced(key: string): Promise<AtlasModelInfo[]> {
  const cat = await fetchFullVideoCatalog(key);
  return cat.all;
}

/**
 * What "Auto" means everywhere (spec §H): the top-ranked model ending in
 * /image-to-video — the leading family's newest flagship i2v. Served from the
 * same cached catalog as atlasModelsPriced.
 */
export async function atlasResolvedAuto(key: string): Promise<AtlasModelInfo | null> {
  const cat = await fetchFullVideoCatalog(key);
  return cat.all.find((m) => m.id.toLowerCase().endsWith("/image-to-video")) ?? null;
}

// ── Schema-aware audio parameter detection ──────────────────────────────────

const audioKeyCache = new Map<string, "generate_audio" | "audio" | "sound" | null>();

/**
 * Inspect a model's live JSON schema (cached per model id) to find which
 * boolean audio parameter it accepts ("generate_audio", "audio", "sound"),
 * or null if the model has no audio toggle parameter.
 */
export async function atlasAudioParamKey(
  key: string,
  modelId: string,
): Promise<"generate_audio" | "audio" | "sound" | null> {
  if (audioKeyCache.has(modelId)) return audioKeyCache.get(modelId) ?? null;

  let schemaUrl: string | undefined;
  try {
    const cat = await fetchFullVideoCatalog(key);
    schemaUrl = cat.all.find((m) => m.id === modelId)?.schemaUrl;
  } catch {
    // ignore
  }
  if (!schemaUrl) {
    // Direct convention fallback for Atlas schema CDN URLs.
    schemaUrl = `https://static.atlascloud.ai/model/schema/${modelId.replace(/\//g, "-")}.json`;
  }
  try {
    const res = await fetch(schemaUrl, { signal: AbortSignal.timeout(4_000) });
    if (!res.ok) {
      audioKeyCache.set(modelId, null);
      return null;
    }
    const schema = (await res.json()) as {
      components?: { schemas?: { Input?: { properties?: Record<string, { type?: string }> } } };
      properties?: Record<string, { type?: string }>;
    };
    const props = schema.components?.schemas?.Input?.properties ?? schema.properties ?? {};
    for (const candidate of ["generate_audio", "audio", "sound"] as const) {
      if (props[candidate]?.type === "boolean") {
        audioKeyCache.set(modelId, candidate);
        return candidate;
      }
    }
    audioKeyCache.set(modelId, null);
    return null;
  } catch {
    return null;
  }
}

/**
 * Upload media via atlas_upload_media, which takes an ABSOLUTE local file
 * path. We stage the bytes to a temp file, upload, then clean up.
 */
export async function atlasUploadMedia(
  key: string,
  input: { filename: string; base64: string },
): Promise<{ url: string }> {
  await mkdir(UPLOAD_STAGING_ROOT, { recursive: true });
  const dir = await mkdtemp(join(UPLOAD_STAGING_ROOT, "u-"));
  const safeName =
    input.filename
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(-80)
      .replace(/^\.+/, "") || "upload";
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
