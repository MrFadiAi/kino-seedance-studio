// ── Property intake: filename → room heuristics (spec §A.1) ─────────────────
// Pure module — no store, no DOM. Used by PropertyIntake and (later) the tour
// planner to derive draft Rooms from uploaded photo assets.

import { nanoid } from "nanoid";
import type { Room, RoomType } from "@/lib/types";

/** Chip-selector order (most common listing rooms first). */
export const ROOM_TYPES: RoomType[] = [
  "living",
  "bedroom",
  "kitchen",
  "bath",
  "dining",
  "hallway",
  "exterior",
  "other",
];

/**
 * Ordered matchers, most specific token first (e.g. "bedroom" wins over
 * "bed" when a name contains both). Matching is word-start anchored so
 * "hallway" hits but "Marshall" doesn't; the missing end boundary lets
 * compounds match ("bath" → bathroom, "living" → livingroom).
 */
const TYPE_MATCHERS: Array<{ type: RoomType; tokens: string[] }> = [
  { type: "bedroom", tokens: ["bedroom", "bed"] },
  { type: "kitchen", tokens: ["kitchen"] },
  { type: "bath", tokens: ["bath", "shower", "wc", "toilet"] },
  { type: "living", tokens: ["living", "lounge", "sitting"] },
  { type: "dining", tokens: ["dining"] },
  { type: "hallway", tokens: ["hallway", "hall", "corridor", "entry", "entrance", "foyer", "lobby"] },
  {
    type: "exterior",
    tokens: [
      "exterior",
      "garden",
      "terrace",
      "balcony",
      "pool",
      "patio",
      "yard",
      "facade",
      "roof",
      "outside",
    ],
  },
];

/** Camera/app filename prefixes that carry zero room signal. */
const CAMERA_PREFIX_RE =
  /^(img|image|dsc|dscn|dji|pxl|mvimg|photo|screenshot|screen\s*shot|whatsapp|signal)\b\s*/;

/**
 * Normalize a raw filename into a clean label candidate: lowercase, drop the
 * extension, separators → spaces, then strip camera prefixes, date/timestamp
 * digit runs (≥4 digits), and random-hash tokens (≥8 chars of mixed
 * letters+digits, e.g. WhatsApp/Android exports).
 */
function cleanFilename(raw: string): string {
  let s = raw
    .trim()
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .toLowerCase();
  s = s.replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  // ISO-ish dates and long timestamps/serials (2026-12-23, 20261223, 1739…)
  s = s.replace(/\b(19|20)\d{2}[-_ ]?(0[1-9]|1[0-2])[-_ ]?(0[1-9]|[12]\d|3[01])\b/g, " ");
  s = s.replace(/\d{4,}/g, " ");
  // Strip one or more leading camera prefixes ("img 1234", "dsc 0231 final"…)
  for (let i = 0; i < 3 && CAMERA_PREFIX_RE.test(s); i++) {
    s = s.replace(CAMERA_PREFIX_RE, "");
  }
  // Random-hash tokens: letters AND digits, 8+ chars ("a3f8c92d1", "d94k2m0q")
  s = s
    .split(" ")
    .filter((t) => !(t.length >= 8 && /[a-z]/.test(t) && /\d/.test(t)))
    .join(" ");
  return s.replace(/\s+/g, " ").trim();
}

/** Human label from a filename: "living-room-2.jpg" → "Living room 2". */
function labelFromFilename(raw: string): string {
  const clean = cleanFilename(raw);
  if (!clean) return "";
  return clean
    .split(" ")
    .slice(0, 6)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 48);
}

/**
 * Guess the RoomType from a filename. Camera noise is stripped first, then
 * the first matching keyword wins. No match → "other".
 */
export function guessRoomType(filename: string): RoomType {
  const clean = cleanFilename(filename);
  if (!clean) return "other";
  for (const { type, tokens } of TYPE_MATCHERS) {
    for (const token of tokens) {
      if (new RegExp(`\\b${token}`).test(clean)) return type;
    }
  }
  return "other";
}

/**
 * One draft Room per asset — anchor = that photo (merging same-room photos is
 * a later manual action, out of scope for v1). Label falls back to
 * "Room N" when the filename carries no usable words (IMG_4821.jpg).
 */
export function buildDraftRooms(
  assets: ReadonlyArray<{ id: string; name: string }>,
): Room[] {
  return assets.map((asset, index) => ({
    id: `room-${nanoid(8)}`,
    label: labelFromFilename(asset.name) || `Room ${index + 1}`,
    type: guessRoomType(asset.name),
    photoAssetIds: [asset.id],
    anchorAssetId: asset.id,
  }));
}
