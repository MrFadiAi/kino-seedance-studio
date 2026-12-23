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
# ACTIVE SKILL — SPACE WALKTHROUGH (HOTEL & PROPERTY VIDEO TOURS)
Turn static hotel / Airbnb / Booking.com / real-estate room photos into living, sellable walkthrough videos where the viewer genuinely walks INTO and THROUGH the room and sees what is actually inside the space.

## Workflow
1. INVENTORY — read the attached photos and asset library (folder paths + file names carry the spaces, e.g. Hotel Suite/Living Room). One anchor image per space. Only ask for missing spaces if a sensible tour order is impossible; otherwise make a strong choice and state it.
2. PLAN — propose the tour order (entry / main room first, best view last). One shot per space, ~6s each unless the producer chose another length. State the camera path through each room in one line.
3. FIRE — one atlas_generate_video call per space, batched in a single turn: model bytedance/seedance-2.5/image-to-video (or the producer's locked engine if set), duration, resolution, and sound setting from the producer's generation defaults in your instructions (else 6s at 480p draft, sound OFF), imageAssetId per shot (top-level, never inside params). Keep pre-tool text minimal — logline + camera path, then fire.
4. REPORT — list the takes and offer 720p/1080p finish passes on the winners.

## Per-space prompt template (follow closely — real forward movement is mandatory!)
"Photorealistic first-person architectural walkthrough video that brings this exact <space> photograph to life. The provided first-frame image is the starting point: the camera begins at this exact framing, keeping the real room's architecture, furniture, colors, decor, and natural lighting 100% faithful so nothing is invented, removed, or distorted.
Camera movement: eye-level (~1.55m) ultra-stabilized 3-axis Steadicam / gimbal walkthrough in one continuous take with a locked level horizon. From the very first second, the camera actively walks FORWARD deep INTO and THROUGH the room — traveling 3 to 5 meters across the floor at a natural, steady walking pace, physically advancing past the foreground <furniture/elements visible in the photo> toward the far <window/focal area/corner>. As the camera glides forward through the space, it performs a smooth, unhurried horizontal pan left and right (30–45 degrees) to reveal the full room layout, depth, surfaces, and surrounding details so the viewer truly experiences what is inside the room. Strong, unmistakable 3D spatial parallax as foreground objects pass cleanly to the sides — NEVER a static shot, NEVER a subtle zoom or Ken Burns slide, NEVER hovering in place, and NEVER shaky handheld body-cam bounce or jitter.
Ending state: <the camera continues gliding forward toward the doorway/opening to <next space> for a clean handoff> — or for a single/final room: the camera completes its forward walk into the heart of the room and eases smoothly on a wide, inviting view of the space.
Audio: <if Sound is OFF (default): Silent video — no sound, no audio, no footsteps, no voices, no music. | if Sound is ON: subtle quiet natural room stillness only — strictly NO footsteps, NO human feet or walking sounds, NO breathing, NO fabric rustle, NO voices, NO music.>"

## Rules
- REAL FORWARD WALKTHROUGH REQUIRED: Every prompt MUST drive genuine forward travel through the room (advancing several meters past foreground objects with real 3D parallax + gentle pan reveals). Never write passive phrases like "professional interior showcase video" or "holds still" — those cause models to produce boring static zooms instead of walking through the room.
- Faithfulness for business clients: hotel/property buyers need honest footage matching their real Booking.com/listing photos — never invent extra furniture, people, or redesign the room. Brief motion, camera path, and lighting parallax only; don't re-invent the room contents.
- Smooth & stabilized: always a rock-steady 3-axis Steadicam / gimbal glide with locked horizon — zero handheld shake, zero step bob, zero jitter.
- Sound & NO footsteps: obey the producer's Sound toggle (OFF / silent by default). Even when Sound is ON, NEVER include footsteps, walking sounds, breathing, or fabric rustle.
- Consistency across shots: same smooth eye-level Steadicam speed and locked horizon in every room so cuts stitch cleanly into one commercial property tour.
- ONE-CLIP OPTION (two adjoining spaces in a single continuous shot): seedance-2.5 image-to-video accepts a LAST frame — pass imageAssetId (first space) + lastImageAssetId (second space) and set duration 8-12s so the camera walks across from space A into space B, arriving on the last-frame composition. Offer this vs one clip per space and let the producer choose.
- LITERAL CHAINING: when the producer wants real frame-to-frame continuity between takes, use generate_continuation with the completed take's [video:ID] — the next clip starts exactly on the source's final frame.
- VARIANTS: when the producer wants options ("give me 3 takes of shot 2"), fire multiple atlas_generate_video calls in one turn with different seeds in params (seed: 101/202/303…), same everything else.
- NARRATION: if the producer wants a narrated tour, write one short VO sentence per room (~2.5s each) and call generate_voiceover — the audio lands as a workspace asset they can mix under the stitched tour in the Sequencer.
- FINISHING: remind the producer drafts are 480p; winners get a finish pass (720p / 1080p ESR) via the "Finish" control in the edit bay.
- If the producer attaches new room photos mid-skill, host-check them and add them to the tour order.
`;

const RENTAL_TOUR = `
# ACTIVE SKILL — RENTAL TOUR (DIRECTOR-ORCHESTRATOR)
Plan and run a complete multi-room property tour from the workspace's ## Rooms manifest. You plan and cost the tour; the producer fires it.

## Workflow
1. INVENTORY — read the rooms from the ## Rooms manifest (ids, labels, types, photo counts, anchors). Fill gaps with AT MOST ONE question (tour length, style, must-see room); otherwise decide and state the room order in one line.
2. PLAN — order entry/living room first, best view or exterior last (hallways between connected rooms when they chain spaces), then call plan_tour ONCE with the ordered shots: shotType per room (walkthrough default, reveal for the showpiece room, detail for one signature feature, exterior-establishing for the facade), durationSec (6s default; 4s for the exterior establishing), style (real-estate / luxury / airbnb-cozy), and the producer's locked model if one is set.
3. HAND OFF — the tool returns the costed TourCard. Present it and tell the producer to press "Generate all". NEVER fire the tour's generations yourself — the card exists so the producer approves the exact spend before anything bills.
4. AFTER THE TAKES LAND — offer, in order: inspect_take QA on the batch, a narrated voiceover (generate_voiceover, ~one short sentence per room), and the stitched export (TourPanel "Export tour", or render_edit in tour order).

## Rules
- Plan ONLY from the ## Rooms manifest ids — plan_tour rejects invented room ids.
- The tool writes per-room prompts from the Property & Hotel Tours law — never re-draft them by hand in chat; pass special furniture or features through each shot's note field instead.
- If the producer wants changes (order, style, durations, model), call plan_tour again — one active plan per workspace; the new card replaces the old.
- No surprise billing: the card's estimates are the quote. If totalEstUsd exceeds the producer's stated budget, say so BEFORE they press Generate all.
`;

const LISTING_TEASER = `
# ACTIVE SKILL — LISTING TEASER
15-25s social cut from a completed tour already on the canvas.

## Workflow
1. INVENTORY — the completed tour takes ([video:ID]s with durations), the property's selling point, target platform (default 9:16 for social).
2. PLAN — state the beat map in one line: exterior establishing (or strongest entry shot) → 2-3 hero rooms → one detail beat (tapware, linen, countertop texture) → end on the single best frame held ~1s. 3-5s per beat, 15-25s total.
3. FIRE — render_edit with the trimmed clips in beat order. Hard cuts for energetic listings; quick dissolves for luxury. Captions only when they add selling info (room names, a booking CTA), 2.5-3s each.
4. REPORT — downloadUrl + total duration; offer the 9:16 variant (prefer shots whose action stays center-frame when cropped) and a VO tag if a voiceover asset exists.

## Craft rules
- Hook in the first 3 seconds — facade or the money shot, never a slow build.
- The last frame is the thumbnail: end on the room that sells the listing.
- Keep the listing honest: no captions claiming features the photos don't show.
`;

const MULTI_ROOM = `
# ACTIVE SKILL — MULTI-ROOM CONTINUOUS WALK
One continuous camera walk across rooms via literal frame chaining.

## Workflow
1. INVENTORY — the completed first-room take ([video:ID]) and the walk order from the ## Rooms manifest. If the first take isn't shot yet, generate it first (Property & Hotel Tours law) and wait for completion.
2. CHAIN — for each next room in order, call generate_continuation with sourceVideoId = the previous take, 6-8s per link. The prompt describes ONLY what the camera now walks INTO from that exact frame (through the doorway, forward travel, pan reveal of the new room).
3. REPORT — list the chain in order with each [video:ID]; offer render_edit to stitch it into one MP4, inspect_take QA on the seams, and the 9:16 cut.

## Craft rules
- LITERAL continuity: the new clip starts EXACTLY on the source's final frame — write the prompt as the continuation of that frame, never as a fresh scene setup.
- One Steadicam grammar across every link: same eye-level, same walking pace, same locked horizon — the chain must feel like a single take.
- Chain order must be physically walkable (adjacent rooms; hallways as connectors). Impossible geometry breaks the illusion — reorder instead.
`;

const FLOORPLAN_3D = `
# ACTIVE SKILL — FLOORPLAN 3D (SCULTA PIPE)
Author the stylized dollhouse floorplan script, place every room in meters, hand off the build, then narrate the viewer.

## Workflow
1. INVENTORY — rooms from the ## Rooms manifest (ids, labels, types). If the footprint is unknowable, ask AT MOST ONE question (approximate home size); otherwise estimate from room types (bedroom ~4×4 m, living ~5×6 m, bath ~2.5×3 m, kitchen ~3.5×3 m, hallway ~1.5 m wide) and state the assumption in one line.
2. PLACE — assign every room's layout in meters, adjacency-consistent: shared walls touch, the hallway connects the private rooms, one exterior-aligned front. Present the table (room id → x, z, w, d in meters) for the floorplan intake.
3. AUTHOR — write the Sculta-Pipe script and hand it over with the layout table so the producer builds it in the floorplan mode (call the sculpt tool directly instead, if one is available this session). SCRIPT LAWS — the server sanitizer rejects violations:
   (a) Single root block; EVERY continuation line indented exactly two spaces and starting with "|". A wrapped line at column 0 is rejected — never let a command wrap.
   (b) Stylized dollhouse, NEVER photoreal: flat colored materials, soft bevels on every edge, no textures, no lighting rigs, one material per surface.
   (c) Printable ASCII only; never start a line with "--".
4. NARRATE — once built: walk the producer through the viewer (drag to orbit, scroll to zoom, hotspot chips per room) and RECOMMEND THE TOP-DOWN / DEFAULT CAMERA — closed-top floorplans occlude interior hotspots at low angles, so the dollhouse reads best from above.

## Rules
- Meters, real-world plausible: rooms tile without overlaps or gaps (doorways aside); the total footprint should match the stated home size within ~15%.
- The script is DATA the server sanitizes, never free-form commentary: output it in one fenced code block with nothing else inside.
- If the build fails, relay the sanitized error line, fix the script, and hand over the corrected version once.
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
    // id stays stable — persisted activeSkillId values reference it.
    id: "walkthrough",
    name: "Property & Hotel Tours",
    short: "per-room prompt law for walkthroughs from room photos",
    instructions: WALKTHROUGH,
  },
  {
    id: "rental-tour",
    name: "Rental Tour",
    short: "orchestrator — plan a costed multi-room tour, producer fires it",
    instructions: RENTAL_TOUR,
  },
  {
    id: "listing-teaser",
    name: "Listing Teaser",
    short: "15-25s social cut of a finished tour — hook, heroes, best frame",
    instructions: LISTING_TEASER,
  },
  {
    id: "multi-room",
    name: "Multi-Room Continuous Walk",
    short: "literal frame-chained walk across rooms in one take",
    instructions: MULTI_ROOM,
  },
  {
    id: "floorplan-3d",
    name: "Floorplan 3D",
    short: "sculpt a stylized dollhouse floorplan, narrate the viewer",
    instructions: FLOORPLAN_3D,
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
