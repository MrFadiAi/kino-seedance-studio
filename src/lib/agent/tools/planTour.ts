/**
 * plan_tour — the director's tour-planning tool (rental-tours pivot, spec §C).
 *
 * A factory, not a bare tool: the chat route (F2b) owns the request manifest,
 * so registration is `plan_tour: createPlanTourTool({ rooms, atlasKey, autoModel })`
 * and the LLM only ever names rooms by id. The server resolves each room, instanti-
 * ates the `walkthrough` skill's per-space prompt template, quotes each shot
 * through the free Atlas calculate endpoint, and returns the TourCard contract
 * verbatim. Estimates are best-effort — a quote failure never fails a plan.
 */
import { tool } from "ai";
import { z } from "zod";
import { nanoid } from "nanoid";
import { atlasQuote } from "@/lib/atlas/client";
import { findSkill } from "@/lib/agent/skills";
import type { Room, RoomType, ShotType, TourPlan } from "@/lib/types";

/** Rooms come from the request manifest (F2b passes its parsed body.rooms). */
export interface PlanTourDeps {
  rooms: readonly (Pick<Room, "id" | "label" | "type"> & Partial<Pick<Room, "notes">>)[];
  /** Atlas key for the free quote endpoint; estimates are skipped when absent. */
  atlasKey?: string;
  /**
   * Concrete model id "auto" resolves to (chat route's atlasResolvedAuto).
   * When set, shots planned with model "auto" substitute it — making them
   * quotable, so per-shot estimates appear instead of being skipped.
   */
  autoModel?: string;
}

// ── TourCard contract (spec §C, returned verbatim) ──────────────────────────

/** One ordered shot of the returned plan. */
export interface TourCardShot {
  shotId: string;
  order: number;
  roomId: string;
  roomLabel: string;
  roomType: RoomType;
  shotType: ShotType;
  durationSec: number;
  atlasModel: string;
  resolution: string;
  prompt: string;
  estUsd?: number;
}

export interface TourCardOutput {
  ok: true;
  kind: "tour";
  tourId: string;
  title: string;
  style: TourPlan["style"];
  shots: TourCardShot[];
  totalEstUsd?: number;
}

export type PlanTourResult = TourCardOutput | { ok: false; error: string };

// ── Input schema (spec §C) ──────────────────────────────────────────────────

const inputSchema = z.object({
  title: z.string().max(80).optional(),
  style: z.enum(["real-estate", "luxury", "airbnb-cozy"]).optional(),
  shots: z
    .array(
      z.object({
        roomId: z.string().min(1).max(64),
        shotType: z.enum(["walkthrough", "reveal", "detail", "exterior-establishing"]).optional(),
        durationSec: z.number().min(1).max(30).optional(),
        model: z.string().max(120).optional(),
        note: z.string().max(400).optional(),
      }),
    )
    .min(1)
    .max(16),
});

// ── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_RESOLUTION = "480p";
const DEFAULT_MODEL = "auto"; // Substituted by deps.autoModel when resolved.
const DEFAULT_DURATION_SEC = 6;
const ESTABLISHING_DURATION_SEC = 4;

/** "auto" is a UI concept, not an Atlas id — swap in the resolved model when known. */
function resolveShotModel(model: string | undefined, autoModel: string | undefined): string {
  const picked = model?.trim() || DEFAULT_MODEL;
  return picked === DEFAULT_MODEL && autoModel ? autoModel : picked;
}

// ── Prompt instantiation ────────────────────────────────────────────────────
// The `walkthrough` skill (id stays stable even if F2b renames its display)
// carries the per-space prompt law. plan_tour instantiates its quoted
// template with room data so planned shots follow the playbook verbatim;
// a frozen canonical copy is the fallback if the playbook is restructured.

const CANONICAL_WALKTHROUGH = `Photorealistic first-person architectural walkthrough video that brings this exact <space> photograph to life. The provided first-frame image is the starting point: the camera begins at this exact framing, keeping the real room's architecture, furniture, colors, decor, and natural lighting 100% faithful so nothing is invented, removed, or distorted.
Camera movement: eye-level (~1.55m) ultra-stabilized 3-axis Steadicam / gimbal walkthrough in one continuous take with a locked level horizon. From the very first second, the camera actively walks FORWARD deep INTO and THROUGH the room — traveling 3 to 5 meters across the floor at a natural, steady walking pace, physically advancing past the foreground <furniture/elements visible in the photo> toward the far <window/focal area/corner>. As the camera glides forward through the space, it performs a smooth, unhurried horizontal pan left and right (30–45 degrees) to reveal the full room layout, depth, surfaces, and surrounding details so the viewer truly experiences what is inside the room. Strong, unmistakable 3D spatial parallax as foreground objects pass cleanly to the sides — NEVER a static shot, NEVER a subtle zoom or Ken Burns slide, NEVER hovering in place, and NEVER shaky handheld body-cam bounce or jitter.
Ending state: <the camera continues gliding forward toward the doorway/opening to <next space> for a clean handoff> — or for a single/final room: the camera completes its forward walk into the heart of the room and eases smoothly on a wide, inviting view of the space.
Audio: <if Sound is OFF (default): Silent video — no sound, no audio, no footsteps, no voices, no music. | if Sound is ON: subtle quiet natural room stillness only — strictly NO footsteps, NO human feet or walking sounds, NO breathing, NO fabric rustle, NO voices, NO music.>`;

const FOCAL_BY_TYPE: Record<RoomType, string> = {
  living: "far window / focal wall",
  bedroom: "far window / headboard wall",
  kitchen: "far counter run / window over the sink",
  bath: "far vanity / tiled feature wall",
  dining: "far window / set table",
  hallway: "the far end of the hallway",
  exterior: "the facade's most distinctive architectural feature",
  other: "far focal area / corner",
};

/** Extra shot-intent line for the non-default shot types (still forward travel). */
const SHOT_INTENT: Partial<Record<ShotType, string>> = {
  reveal:
    "Shot: threshold reveal — open framed tight at the room's entry, then push through while the unhurried pan unfolds the space; keep genuine forward travel throughout.",
  detail:
    "Shot: detail pass — glide past the room's signature furniture cluster first, then continue forward and open up to the full space.",
};

interface PromptArgs {
  space: string;
  furniture: string;
  focal: string;
  ending: string;
}

/** Pull the quoted per-space template block out of the walkthrough playbook. */
function extractWalkthroughTemplate(): string | null {
  const instructions = findSkill("walkthrough")?.instructions;
  if (!instructions) return null;
  const start = instructions.indexOf("## Per-space prompt template");
  if (start < 0) return null;
  const block = instructions.slice(start);
  const nextSection = block.indexOf("\n## ");
  const section = nextSection >= 0 ? block.slice(0, nextSection) : block;
  const firstQuote = section.indexOf('"');
  const lastQuote = section.lastIndexOf('"');
  if (firstQuote < 0 || lastQuote <= firstQuote) return null;
  return section.slice(firstQuote + 1, lastQuote).trim() || null;
}

/** Substitute the template's slot placeholders; leftovers trigger the fallback. */
function instantiateWalkthrough(template: string, args: PromptArgs): string {
  let t = template
    .replaceAll("<space>", args.space)
    .replaceAll("<furniture/elements visible in the photo>", args.furniture)
    .replaceAll("<window/focal area/corner>", args.focal);
  // Ending: the template offers chained-handoff and final-room variants — pick one.
  t = t.replace(
    /<the camera continues gliding forward toward the doorway\/opening to <next space> for a clean handoff>\s*—\s*or for a single\/final room:[^.]*\./,
    args.ending,
  );
  // Audio: tours are silent by default (property law) — keep the Sound-OFF branch.
  t = t.replace(
    /Audio:\s*<if Sound is OFF \(default\):\s*(.*?)\s*\|\s*if Sound is ON:.*?>/s,
    "Audio: $1",
  );
  return t.replace(/^"+|"+$/g, "").trim();
}

/** Exterior shots never fit the interior walkthrough body — same law, adapted. */
function exteriorPrompt(space: string, note: string | undefined, nextRoomLabel?: string): string {
  const noteClause = note?.trim() ? `, with attention to the ${note.trim()}` : "";
  return [
    `Photorealistic first-person exterior establishing video that brings this exact ${space} photograph to life. The provided first-frame image is the starting point: the camera begins at this exact framing, keeping the real architecture, landscaping, hardscape, colors, and natural lighting 100% faithful so nothing is invented, removed, or distorted${noteClause}.`,
    "Camera movement: eye-level (~1.55m) ultra-stabilized 3-axis Steadicam / gimbal glide with a locked level horizon — a slow, unhurried lateral drift across the facade with strong, unmistakable 3D parallax as foreground elements pass cleanly to the sides, then a gentle forward push toward the entrance. NEVER a static shot, NEVER a subtle zoom or Ken Burns slide, NEVER hovering in place, and NEVER shaky handheld body-cam bounce or jitter.",
    nextRoomLabel
      ? `Ending state: the camera eases forward toward the entrance that leads into the ${nextRoomLabel.toLowerCase()} for a clean handoff.`
      : "Ending state: the camera settles on a wide, inviting view of the exterior that makes the viewer want to step inside.",
    "Audio: Silent video — no sound, no audio, no footsteps, no voices, no music.",
  ].join("\n");
}

function buildShotPrompt(args: {
  room: { label: string; type: RoomType; notes?: string };
  shotType: ShotType;
  note?: string;
  nextRoomLabel?: string;
}): string {
  const { room, shotType, note, nextRoomLabel } = args;
  const space = room.label.trim() || room.type;

  if (room.type === "exterior" || shotType === "exterior-establishing") {
    return exteriorPrompt(space, note, nextRoomLabel);
  }

  const promptArgs: PromptArgs = {
    space,
    furniture: note?.trim() || room.notes?.trim() || "the foreground furniture and elements visible in the photo",
    focal: FOCAL_BY_TYPE[room.type],
    ending: nextRoomLabel
      ? `Ending state: the camera continues gliding forward toward the doorway/opening to the ${nextRoomLabel.toLowerCase()} for a clean handoff.`
      : "Ending state: the camera completes its forward walk into the heart of the room and eases smoothly on a wide, inviting view of the space.",
  };

  let prompt = instantiateWalkthrough(extractWalkthroughTemplate() ?? CANONICAL_WALKTHROUGH, promptArgs);
  if (!prompt || /[<>]/.test(prompt)) {
    // Template drifted (reworded slots) — fall back to the frozen canonical copy.
    prompt = instantiateWalkthrough(CANONICAL_WALKTHROUGH, promptArgs);
  }
  const intent = shotType !== "walkthrough" ? SHOT_INTENT[shotType] : undefined;
  return intent ? `${intent}\n\n${prompt}` : prompt;
}

// ── Estimates ───────────────────────────────────────────────────────────────

/**
 * Free pre-generation quote; undefined on any failure (estimates never break
 * planning). "auto" isn't quotable against Atlas until resolved — skipped.
 */
async function quoteShot(
  key: string | undefined,
  model: string,
  durationSec: number,
  resolution: string,
): Promise<number | undefined> {
  if (!key || model === DEFAULT_MODEL) return undefined;
  try {
    const quote = await atlasQuote(key, { model, duration: durationSec, resolution });
    if (quote && Number.isFinite(quote.priceUsd) && quote.priceUsd >= 0) return quote.priceUsd;
  } catch {
    // fall through — estimate stays undefined
  }
  return undefined;
}

// ── Factory ─────────────────────────────────────────────────────────────────

/** Build the plan_tour tool against this request's manifest. */
export function createPlanTourTool(deps: PlanTourDeps) {
  return tool({
    description:
      "Plan the property tour: resolve the producer's room order into concrete, costed shots (prompt, shot type, duration, model, resolution, per-shot estimate). Rooms come from your ## Rooms manifest — never invent room ids. Present the returned TourCard and tell the producer to press Generate all; do NOT fire the generations yourself.",
    inputSchema,
    execute: async ({ title, style, shots }): Promise<PlanTourResult> => {
      try {
        const roomMap = new Map(deps.rooms.map((r) => [r.id, r]));
        const unknown = [...new Set(shots.map((s) => s.roomId))].filter((id) => !roomMap.has(id));
        if (unknown.length > 0) {
          return {
            ok: false,
            error: `Unknown roomId${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")} — plan against the room ids in your ## Rooms manifest.`,
          };
        }

        const resolved: TourCardShot[] = shots.map((shot, i) => {
          const room = roomMap.get(shot.roomId) as NonNullable<
            (typeof deps.rooms)[number]
          >;
          const shotType = shot.shotType ?? "walkthrough";
          const durationSec =
            shot.durationSec ??
            (shotType === "exterior-establishing" ? ESTABLISHING_DURATION_SEC : DEFAULT_DURATION_SEC);
          const atlasModel = resolveShotModel(shot.model, deps.autoModel);
          const next = shots[i + 1] ? roomMap.get(shots[i + 1].roomId) : undefined;
          return {
            shotId: nanoid(10),
            order: i + 1,
            roomId: room.id,
            roomLabel: room.label,
            roomType: room.type,
            shotType,
            durationSec,
            atlasModel,
            resolution: DEFAULT_RESOLUTION,
            prompt: buildShotPrompt({
              room,
              shotType,
              note: shot.note,
              nextRoomLabel: next?.label,
            }),
          };
        });

        // Estimates in parallel — each independently wrapped, never throws.
        const estUsds = await Promise.all(
          resolved.map((s) => quoteShot(deps.atlasKey, s.atlasModel, s.durationSec, s.resolution)),
        );
        let totalEstUsd: number | undefined;
        resolved.forEach((s, i) => {
          const est = estUsds[i];
          if (est !== undefined) {
            s.estUsd = est;
            totalEstUsd = (totalEstUsd ?? 0) + est;
          }
        });

        const output: TourCardOutput = {
          ok: true,
          kind: "tour",
          tourId: nanoid(12),
          title: (title?.trim() || "Property tour").slice(0, 80),
          style: style ?? "real-estate",
          shots: resolved,
        };
        if (totalEstUsd !== undefined) output.totalEstUsd = totalEstUsd;
        return output;
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Tour planning failed.",
        };
      }
    },
  });
}
