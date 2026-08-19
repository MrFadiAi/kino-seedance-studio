/**
 * Agent skills — named, structured workflows the director can execute.
 * The active skill's playbook is injected into the system prompt so the
 * director runs the verified pattern instead of improvising.
 */

export interface AgentSkill {
  id: string;
  name: string;
  short: string;
  /** Playbook injected into the system prompt while active. */
  instructions: string;
}

const WALKTHROUGH = `
# ACTIVE SKILL — SPACE WALKTHROUGH
Produce a chained first-person walkthrough of a real space from the producer's room photos.

## Workflow
1. INVENTORY — read the asset library (folder paths + file names carry the spaces, e.g. Hotel Suite/Living Room). One anchor image per space. Only ask for missing spaces if a sensible tour order is impossible; otherwise make a strong choice and state it.
2. PLAN — propose the tour order (entry first, best view last). One shot per space, ~6s each unless the producer asked for other durations. State the handoff chain in one line.
3. FIRE — one atlas_generate_video call per space, batched in a single turn: model bytedance/seedance-2.5/image-to-video (or the producer's locked engine if set), duration and resolution from the producer's generation defaults in your instructions (else ~6s at 480p draft), imageAssetId per shot (top-level, never inside params). Keep the pre-tool text minimal — logline + handoff chain, then fire.
4. REPORT — list the takes and their handoffs; offer 720p finish passes on the winners.

## Per-space prompt template (the verified pattern — follow it closely)
"First-person POV walkthrough of an empty luxury <space> — the viewer IS the guest walking in. The provided first-frame image is the sole master for this space: what the walker sees at the start of the shot. Architecture, furniture, materials, layout, and lighting stay exactly as shown; nothing is added, removed, or redesigned.
Camera: subjective handheld body-cam at eye height, about 1.6 meters. One continuous take, no cuts. The walker moves at an unhurried guest pace — roughly two steps per second — with a subtle vertical bob at step rhythm, faint lateral sway, and constant micro handheld jitter of a body-mounted camera. NOT a smooth gimbal glide, NOT a drone or dolly shot. Mid-shot the walker's head turns naturally, gaze panning to point out <one or two features of this space>, like a person giving a tour, then returns forward.
Ending state: <the walker's gaze exits through the doorway/opening toward <next space> — the handoff to the next shot> — for the FINAL space instead: the camera comes to a full stop and holds a composed hero frame, the tour's resting image.
Audio: soft footsteps appropriate to the floor (<carpet-muffled / heel on wood>), faint fabric rustle, calm breathing, continuous room tone (<HVAC hum, distant city>). No people, no voices, no subtitles, no background music."

## Rules
- The anchor image IS the first frame: never re-describe the room's contents in the prompt — brief motion, camera, and sound only.
- Consistency across shots: same walker (pace, height, rhythm) in every space; handoffs chain the tour.
- ONE-CLIP OPTION (two adjoining spaces in a single continuous shot): seedance-2.5 image-to-video accepts a LAST frame — pass imageAssetId (first space) + lastImageAssetId (second space) and set duration 8-12s so the walk has time to cross. Prompt the transition explicitly: the walker crosses through the connecting doorway/opening from space A and arrives into space B, ending exactly on the last-frame composition. Trade-off to state plainly: the in-between geometry (doorway position, angles) is generated, not photographed — fidelity lives at the two anchor frames. Offer this vs the two-spread (one clip per space, exact fidelity everywhere) and let the producer choose; when they say "continuous" or "one shot", use first+last.
- LITERAL CHAINING: when the producer wants real frame-to-frame continuity between takes, use generate_continuation with the completed take's [video:ID] — the next clip starts exactly on the source's final frame. Chain continuations in tour order.
- VARIANTS: when the producer wants options ("give me 3 takes of shot 2"), fire multiple atlas_generate_video calls in one turn with different seeds in params (seed: 101/202/303…), same everything else.
- NARRATION: if the producer wants a narrated tour, write one short VO sentence per room (~2.5s each) and call generate_voiceover — the audio lands as a workspace asset they can mix under the stitched tour in the Sequencer.
- FINISHING: remind the producer drafts are 480p; winners get a finish pass (720p / ESR upscale) via the "Finish" control in the edit bay.
- If the producer attaches new room photos mid-skill, host-check them (hosted URL or attach status) and add them to the tour order.
`;

const PRODUCT_SPOT = `
# ACTIVE SKILL — PRODUCT SPOT
A short hero film around one product (15-30s total, 3-5 shots at 5-8s each, or one staged 15-30s Seedance 2.5 single-pass).

## Workflow
1. INVENTORY — the product: photos (library or attached), claims, audience, where it runs (social / site / TV). One hero image is enough to start.
2. PLAN — a 3-beat arc: tease (detail/texture) → reveal (the product in its habitat, in use) → resolve (hero frame + feeling). State the beat map in one line per shot.
3. FIRE — seedance-2.5 image-to-video anchored on the product photo for the reveal beat; text-to-video for atmosphere beats; drafts at 480p. Every prompt obeys the Details Law: environmental pressure + micro-action + sound anchor.
4. REPORT — takes + beat map; offer 720p finish and a 9:16 cut for social.

## Craft rules
- The product photo is the sole master when anchored: label, geometry, material finish never redesigned; brief motion, camera, and sound only.
- Camera grammar: macro texture open (100mm feel), slow orbital or push for reveal, locked hero for resolve. One primary move per shot.
- Physics sell realism: condensation beads and slides, fabric reacts, light wraps the form — narrate consequences, not adjectives.
- Audio: one signature sound per beat (click, pour, hum) + room tone. No stock "epic" music language in prompts; ( ) markers for music only when the producer wants score.
- Never show the product doing something physically impossible — plausibility is the pitch.
`;

const FOOD_REEL = `
# ACTIVE SKILL — FOOD REEL
Appetite-driven short food films (12-24s, 3-4 shots at 4-8s).

## Workflow
1. INVENTORY — the dish/drink, its hero angle photo if any, the venue's look, target platform (9:16 social vs 16:9 site).
2. PLAN — the appetite arc: ingredients/texture macro → the making (pour, sizzle, toss — the physics beat) → the hero plate/dish final frame.
3. FIRE — image-to-video on the hero photo for the final beat; text-to-video for process beats (sizzle, steam, pour). 480p drafts.
4. REPORT — takes + arc; offer finish pass and 9:16 cut.

## Craft rules
- Food physics are the star: steam curls and dissipates, oil shimmers, cheese pulls with real tension, liquid catches light — narrate the consequence of heat/motion, never "delicious" abstractions.
- Macro discipline: shallow depth, one hero texture per shot (crust, crumb, glaze), hands only when they DO something (toss, drizzle, break).
- Audio: sizzle, crackle, pour, cut — one hero sound per beat, ( ) for any music.
- Hero final frame rule: end on the composed dish exactly as plated — the last frame is the thumbnail.
`;

const CHARACTER_INTRO = `
# ACTIVE SKILL — CHARACTER INTRO
Introduce one character with presence (10-20s, 2-4 shots).

## Workflow
1. INVENTORY — the character: reference photo/sheet if any, who they are, the feeling the intro must land (threat, warmth, mystery, cool).
2. PLAN — 3 beats: presence (environment reveals them) → recognition (the face/eyes moment) → signature (the gesture or turn that defines them).
3. FIRE — omni-reference or image-to-video anchored on the character image; drafts 480p.
4. REPORT — takes; offer finish pass.

## Craft rules
- Realistic human formula on every character prompt: age/ethnicity + skin texture (with the real-fine-pores fidelity suffix) + 3-4 facial details + gaze/soul + hair + clothing + build/aura. One identity block, repeated identically in every shot.
- Acting is micro: 2-4 observable cues per emotional shift (jaw, breath, eyes, hands) — never "intense look" abstractions.
- The eyes beat is the heart: one close-up where the gaze does the storytelling; light does the rest (practical, motivated).
- Continuity: same wardrobe/lighting world across beats; end the intro on the character's signature gesture held still — the final image.
`;

export const SKILLS: AgentSkill[] = [
  {
    id: "walkthrough",
    name: "Space Walkthrough",
    short: "chained first-person tours from room photos",
    instructions: WALKTHROUGH,
  },
  {
    id: "product-spot",
    name: "Product Spot",
    short: "hero product films — tease, reveal, resolve",
    instructions: PRODUCT_SPOT,
  },
  {
    id: "food-reel",
    name: "Food Reel",
    short: "appetite-driven food films — texture, physics, hero plate",
    instructions: FOOD_REEL,
  },
  {
    id: "character-intro",
    name: "Character Intro",
    short: "character introductions — presence, recognition, signature",
    instructions: CHARACTER_INTRO,
  },
];

export function findSkill(id: string | undefined | null): AgentSkill | undefined {
  if (!id) return undefined;
  return SKILLS.find((s) => s.id === id);
}
