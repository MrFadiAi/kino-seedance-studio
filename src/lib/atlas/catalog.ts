/**
 * Version-aware catalog ranker for the Atlas video model list (spec §H).
 *
 * Pure module — no fetches, no server-only. Model ids are parsed into
 * { family, version, variant } and ranked without any hardcoded model ids:
 * family band → version desc → variant tier → mode, so a brand-new family or
 * generation (e.g. pixverse v7 over v4, seedance-2.7 over 2.6) floats up with
 * zero code changes. Unknown families fall into the "more" band and still
 * sort by parsed version.
 *
 * Display groups preserve today's picker order: Seedance → Kling → Wan →
 * Veo/Gemini → MiniMax → Grok → Luma·Flux·LTX·Vidu → PixVerse·Meta·More
 * (catch-all).
 */

export type AtlasFamily =
  | "seedance"
  | "kling"
  | "wan"
  | "veo"
  | "minimax"
  | "grok"
  | "pixverse"
  | "meta"
  | "magi"
  | "sonilo"
  | "veed"
  | "vega"
  | "luma"
  | "flux"
  | "ltx"
  | "vidu"
  | "more";

export type AtlasVariant =
  | "base"
  | "pro"
  | "fast"
  | "flash"
  | "lite"
  | "mini"
  | "preview"
  | "developer"
  | "std"
  | "turbo"
  | "";

export interface ParsedModel {
  family: AtlasFamily;
  /** Version tuple, e.g. `seedance-2.6` → [2, 6]; `[]` when unparseable. */
  version: number[];
  /** Detected variant token; `""` when none (treated as the base tier). */
  variant: AtlasVariant;
}

// ── Family detection (ordered matchers — first hit wins) ────────────────────

const FAMILY_MATCHERS: [AtlasFamily, (s: string) => boolean][] = [
  ["seedance", (s) => s.includes("seedance")],
  ["kling", (s) => s.includes("kling")],
  [
    "wan",
    (s) =>
      /(^|[^a-z])wan([-._\d]|$)/.test(s) ||
      s.includes("happyhorse") ||
      s.includes("happywan") ||
      s.startsWith("alibaba/"),
  ],
  ["veo", (s) => s.includes("veo") || s.includes("gemini") || s.startsWith("google/")],
  ["minimax", (s) => s.includes("minimax") || s.includes("hailuo")],
  ["grok", (s) => s.includes("grok") || s.startsWith("xai/")],
  ["pixverse", (s) => s.includes("pixverse")],
  ["meta", (s) => /(^|[^a-z])muse([-._]|$)/.test(s) || s.startsWith("meta/")],
  ["magi", (s) => s.includes("magi")],
  ["sonilo", (s) => s.includes("sonilo")],
  ["veed", (s) => s.includes("veed")],
  ["vega", (s) => s.includes("vega")],
  ["luma", (s) => s.includes("luma")],
  ["flux", (s) => s.includes("flux") || s.startsWith("black-forest-labs/")],
  ["ltx", (s) => s.includes("ltx")],
  ["vidu", (s) => s.includes("vidu")],
];

function detectFamily(s: string): AtlasFamily {
  for (const [family, test] of FAMILY_MATCHERS) {
    if (test(s)) return family;
  }
  return "more";
}

/** Rank per family; bands preserve the picker's group order (catch-all last). */
const FAMILY_RANK: Record<AtlasFamily, number> = {
  seedance: 1,
  kling: 2,
  wan: 3,
  veo: 4,
  minimax: 5,
  grok: 6,
  luma: 7,
  flux: 8,
  ltx: 9,
  vidu: 10,
  // Catch-all band — families inside it separate purely by parsed version.
  pixverse: 11,
  meta: 11,
  magi: 11,
  sonilo: 11,
  veed: 11,
  vega: 11,
  more: 11,
};

export function familyRank(family: AtlasFamily): number {
  return FAMILY_RANK[family];
}

/** Display group label per family (same labels/order as today's picker). */
const FAMILY_LABELS: Record<AtlasFamily, string> = {
  seedance: "Seedance · ByteDance",
  kling: "Kling · Kuaishou",
  wan: "Wan · HappyWan · Alibaba",
  veo: "Veo & Gemini · Google",
  minimax: "MiniMax · H3 & Hailuo",
  grok: "Grok Imagine · xAI",
  luma: "Luma · Flux · LTX · Vidu",
  flux: "Luma · Flux · LTX · Vidu",
  ltx: "Luma · Flux · LTX · Vidu",
  vidu: "Luma · Flux · LTX · Vidu",
  pixverse: "PixVerse · Meta · More",
  meta: "PixVerse · Meta · More",
  magi: "PixVerse · Meta · More",
  sonilo: "PixVerse · Meta · More",
  veed: "PixVerse · Meta · More",
  vega: "PixVerse · Meta · More",
  more: "PixVerse · Meta · More",
};

export function familyLabel(family: AtlasFamily): string {
  return FAMILY_LABELS[family];
}

// ── Version parsing ─────────────────────────────────────────────────────────

/** First `v?d+(.d+)*` token in the string → version tuple. */
const VERSION_RE = /v?(\d+(?:\.\d+)*)/;

/** MiniMax's H3 line is version 3.0 despite the "h3" token. */
const H3_RE = /(^|[^a-z0-9])h3(?![a-z0-9])/;

// ── Variant detection ───────────────────────────────────────────────────────

const VARIANT_TOKENS: { variant: AtlasVariant; bonus: number; re: RegExp }[] = (
  [
    ["base", 30],
    ["pro", 25],
    ["fast", 22],
    ["flash", 20],
    ["lite", 15],
    ["mini", 15],
    ["std", 12],
    ["turbo", 12],
    ["preview", -25],
    ["developer", -25],
  ] as [AtlasVariant, number][]
).map(([variant, bonus]) => ({
  variant,
  bonus,
  // Word-bounded so "minimax" doesn't read as "mini" or "fastest" as "fast".
  re: new RegExp(`(?:^|[^a-z])${variant}(?![a-z])`),
}));

function variantBonus(variant: AtlasVariant): number {
  if (variant === "") return 30; // no token → base tier
  return VARIANT_TOKENS.find((v) => v.variant === variant)?.bonus ?? 30;
}

function detectVariant(name: string): AtlasVariant {
  let best: AtlasVariant = "";
  let bestBonus = -Infinity;
  for (const { variant, bonus, re } of VARIANT_TOKENS) {
    if (bonus > bestBonus && re.test(name)) {
      best = variant;
      bestBonus = bonus;
    }
  }
  return best;
}

// ── parseModel ──────────────────────────────────────────────────────────────

export function parseModel(id: string): ParsedModel {
  const s = id.toLowerCase();
  const family = detectFamily(s);

  // Strip the org prefix ("bytedance/seedance-2.6/image-to-video" →
  // "seedance-2.6/image-to-video") so version/variant parsing looks at the
  // model name, not the org.
  const slash = s.indexOf("/");
  const name = slash >= 0 ? s.slice(slash + 1) : s;

  let version: number[] = [];
  const m = VERSION_RE.exec(name);
  if (m) {
    version = m[1].split(".").map((part) => Number.parseInt(part, 10));
  }
  if (family === "minimax" && H3_RE.test(name)) {
    // "hailuo-2.3" already parses naturally; "h3" needs the explicit map.
    version = [3, 0];
  }

  return { family, version, variant: detectVariant(name) };
}

/** Lexicographic tuple compare, missing elements count as 0 ([4,5] > [4]). */
function compareVersions(a: number[], b: number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x - y;
  }
  return 0;
}

/** Mode bonus, preserved verbatim from the old client.ts tables (spec §H). */
export function modeBoost(id: string): number {
  const s = id.toLowerCase();
  if (s.endsWith("/image-to-video")) return 30;
  if (s.endsWith("/text-to-video")) return 20;
  if (s.endsWith("/reference-to-video")) return 15;
  if (s.includes("developer")) return -25;
  return 0;
}

/**
 * Comparator implementing the spec §H rank: family band → version desc →
 * variant bonus → modeBoost. Returns 0 on full ties; Array#sort is stable,
 * so ties keep the catalog's input order (no regression for unparseable ids).
 */
export function compareModels(a: string, b: string): number {
  const pa = parseModel(a);
  const pb = parseModel(b);
  const fa = familyRank(pa.family);
  const fb = familyRank(pb.family);
  if (fa !== fb) return fa - fb;
  const v = compareVersions(pa.version, pb.version);
  if (v !== 0) return -v; // newest first
  const va = variantBonus(pa.variant);
  const vb = variantBonus(pb.variant);
  if (va !== vb) return vb - va;
  const ma = modeBoost(a);
  const mb = modeBoost(b);
  if (ma !== mb) return mb - ma;
  return 0;
}
