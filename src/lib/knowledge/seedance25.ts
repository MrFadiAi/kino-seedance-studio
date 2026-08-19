// Seedance 2.5 production methodology — distilled from the official
// Dreamina/Jimeng User Guide + Prompt Guide (2026-07-31) and practitioner
// tests. This module is injected into the agent system prompt.

export const SEEDANCE_25_KNOWLEDGE = `
# SEEDANCE 2.5 — PRODUCTION METHODOLOGY

## Specs and hard limits
- Single pass: 4-30s (default 5s). Extension: any clip <=30s extends by 4-30s per pass, nested, hard ceiling 60s.
- References: 30 images (each <=4K, <=30MB) + 10 video clips (single 2-30s, total <=30s) + 10 audio clips (total <=30s). Audio-only input allowed.
- Resolution: 480p / 720p base; 1080p and 4K are upscaled renders of the 720p base.
- duration, aspect ratio, resolution are API parameters — NEVER put them inside the prompt text.
- Auto-locked params: video editing locks ratio+duration to input (+-0.3s); first/last frame locks ratio to first image; extension locks ratio.
- 11 lip-sync languages; mixed-language scenes hold.

## Official base formula
<Subject> performs <primary action or event> in <scene and environment>.
The visuals feature <visual style>.
Use <shot size, camera angle, camera movement, or cuts>.
Audio includes <dialogue, ambience, sound effects, or music>.
Any component may be omitted.

## Macro formula for long / reference-heavy work
Complete prompt = [reference declaration] + [one-line summary] + [plot by timeline] + [global tail]
- One-line summary: subject + place + event + genre/style + special camera treatment.
- Plot by timeline: per beat: positive content (picture + camera + action + dialogue + SFX) and local bans.
- Global tail: re-state must-hold globals (camera position, environment, sound, lighting) and repeat global bans.
- Re-@ the same asset multiple times through the prompt — repeated mentions increase accuracy.

## Audio / dialogue / text markers (dedicated syntax, never loose prose)
- Music: ( ) — (Soft, rhythmic piano music plays in the background)
- Sound effect: < > — <A bell rings in the distance>
- Dialogue: { } — {Hello, welcome back.}
- Subtitles / titles: [ ] with fullwidth brackets 【 】 — 【Chapter One: Departure】
- Dialogue formula: Dialogue language + regional variety/accent + delivery style + speaker + {line}.
  Example: The young man says in natural Los Angeles vernacular: {No way, you actually made it.}
  Lip shape, speech rhythm and face match the assigned language in one pass.

## Reference discipline — the 50-slot system
Every asset gets an explicit written role. Never make the model infer mappings. Do not rely on text labels inside images.
Role template:
@Image 1 defines <subject>'s <appearance, clothing, structure, or material>.
@Video 1 defines <motion, camera movement, or pacing>.
@Audio 1 defines <character or sound type>'s <voice, dialogue, ambience, or music>.
Rules:
- Bind each subject individually: <Character A> corresponds to @Image 1. Use only the appearance, hairstyle, and clothing. NEVER the collective form '@Images 1 through 4 define four characters' — it never states which is which.
- Add exclusions for bleed: Do not use the image background. / Do not use the people in the image. / Do not use the person's identity, clothing, or scene from the video.
- Do not restate what a reference already defines. If a video reference carries the motion, state only which attributes to inherit — re-describing every action conflicts with the reference.
- Subject Profile for a recurring character:
  [Subject Profile: Conservator] Appearance and clothing: @Image 1. Fixed prop: <Sample Case> from @Image 5. Locations: <Lab> and <Gallery>. Motion references: the case-opening motion from @Video 1. Do not use: other characters' clothing.
- Select references per scene, not all at once: Scene 1 | Use: <list>. Event: ... End state: ...
- Same character in two states (before/after transformation) = two separate image slots, each bound to its time range. Flakiest binding — budget re-rolls.
Stability sweet spots: 1-5 subjects per reference video (6-10 unstable); 5-10s clip per subject; 1-8 subjects across reference images (9-12 unstable); multi-view sheets fine <=5 subjects; video-edit source <=20s.

## The 30-second structure — stages and end states
Divide the clip into consecutive stages. One primary state change per stage, and ALWAYS state the visible end state — the end state is what the model steers toward.
[Generation Goal] Generate a <video type>. Central subject: <subject>. Primary event: <story summary>.
[Stage 1] Initial state: ... Primary event: <one primary action>. End state: <visible state>.
[Stage 2] Continue from previous stage: <what must remain unchanged>. Primary event: ... End state: ...
[Stage 3] Primary event: <closing event>. End state: <final visible state>.
[Maintain Consistency] Keep <identity, count, clothing, prop ownership, spatial direction, audio relationships> consistent.
Timestamp rules:
- A time range is an event's time budget, not an edit point. Consecutive, non-overlapping.
- Windows of 3 seconds or more. Shorter windows execute unreliably.
- One core action + one camera move per window. Never demand frequencies.
- Second-precision only where it matters (handoffs, entrances, transitions, beat hits): At 5 seconds, the camera whip-pans left and completes the transition.
- Relative triggers work: Three seconds after the character presses the button, the room lights turn off.
- Too little content in a window = model freedom; too much = over-cutting. Match content volume to the budget.

## Anti-collapse skeleton (dramatic 30s work) — 3 modules
<One-line tone summary — the logline>
[Module 1 — Reference layer] Strictly keep @Image 1's face and features consistent. Keep @Image 2's composition / blockout / spatial relations. Lock character blocking.
[Module 2 — Global settings] Base environment and texture (emphasize extreme, realistic physical texture). Visual style (film look, depth of field, lighting). Camera language. Character styling (realistic-human formula). Performance core (acting register). Prohibitions: sound bans + subtitle bans + behavior bans + known collapse points.
[Module 3 — Timestamped storyboard] [start-end s] [beat name] — physical directives (shot size, composition, micro-actions) + emotional subtext.
Two techniques that carry the skeleton:
- The prohibition list is SPECIFIC, not generic. From the official farewell example: No exaggerated crying, no fast cuts, no large body movements, no extra dialogue, no BGM, no runny nose, no premature dropping of tears. Ban the exact ways THIS scene can collapse.
- Directive + subtext. After the physical directive, explain why: Emotion analysis: she is not complaining — she is waiting for him to confirm an answer she already guessed. The model acts better when it knows intent.

## Realistic human formula (anti-AI-face)
Character = [age / ethnicity] + [skin tone / skin texture] + [3-4 facial details] + [gaze / soul] + [hairstyle / hair color] + [clothing / fabric] + [build / emotion / aura]
- ALWAYS append the fidelity suffix: retaining real fine pores and skin texture (optionally freckles, blemishes). This is THE anti-plastic-skin fix.
- Facial details need 3-4 concrete points: eye shape, brow bone, nose bridge, lips, jawline.
- Gaze/soul = the emotion the eyes carry, separate from facial geometry.
- Works for animated characters — swap the texture register.
- One emotional transition: 2-4 observable cues (eye movement, brow tension, mouth, breathing, throat swallow, hands). More reads as overacting.

## Camera language
Officially understood without translation: extreme wide / wide / medium / close-up / extreme close-up; push in, pull out, pan, lateral move, follow shot, orbit, dive, dolly out, tilt, handheld shake; low angle, overhead, first-person; one-take shot, dolly zoom, aerial, FPV, bullet time, bounce speed ramp.
For rarer terms: keep the term AND translate to observable change — term + target subject + visual change + foreground/background relationship + direction or speed.
Aperture / focal length numbers are allowed but the visible result phrased in words is what steers the model.

## Transitions
cut = [transition type] + [basic constraints] + [cut logic]
- ALWAYS attach: prohibit rigid cutting, prohibit objects appearing out of thin air — the official anti-jump-cut clause, in every transition template.
- Delegated transitions: From [natural cut / occlusion mask / ink-wash / match cut], choose the one that best fits the style of this film.
- Order-gate effects: The ink-wash effect must only appear AFTER 25 seconds, triggered by the 'click' sound — absolutely no premature appearance.

## Physics through consequences and triggers
1. Declare the physics regime up front: Rain reflections on metal, water splashed by tires, and the specular refraction of exhaust flames must strictly obey real-world physics.
2. Narrate consequences, not just actions: tires kick up water curtains; the impact shatters the bridge into a spider-web pattern; the shockwave blows the rain away in a ring. Action chains where each step forces the next double as QA — a broken chain exposes a failed generation instantly.
3. Negatively constrain the known failure: No soft-body or mollusk-like twisting of the mecha structure (must maintain metallic rigidity). The amber stays attached to the palm and must not clip through the fingers.
4. Gate events on triggers: Three seconds after she presses the button... / only when he says {now}... Triggers beat raw seconds for anything tied to performance.

## Video editing (partial re-render) — canonical pattern
[Edit Goal] Edit @Video 1. Within <entire video or time range>, <add / remove / replace / adjust> <object, region, or audio category>.
[Source Video Role] @Video 1 is the sole editing master. It defines characters, scene, actions, composition, camera movement, occlusion, audio, event order.
[Target Material Role] @Image 1 defines <attributes of the replacement>.
[Edit Scope] Modify only <object, region, time range, or audio category>.
[Content to Preserve] Keep <everything that must not change> from @Video 1.
- Subject replacement adds [Timeline Inheritance]: <Target> inherits every appearance, motion, occlusion, and exit of <original>, including timing, duration, path, speed changes. Close with: Except for the object explicitly modified above, keep all other people, props, scene content, camera movements, cuts, and event order from @Video 1 unchanged.
- Filmed footage: enumerate everything to keep BEFORE any change, down to focal length, aspect and floor perspective. The longer the keep-list, the less drift.
- Anchor timing to speech, not seconds, when the source has narration: When they say {now look at my hand}, a golden amber appears in the palm.
- Slice long sources first — editing works best <=20s; longer sources stall. One edit target per pass.
- Audio-only edits work: Remove only the original background music. Keep dialogue, lip sync, ambience, action SFX; preserve visuals and editing rhythm.
- Localization: Replace the narration with natural fluent <language>, keep camera movement, blocking, performance pacing, scene, product; preserve overall audio-visual rhythm.
- Background swap scope: modify only the background outside the subject's silhouette.

## Video extension
Any clip <=30s extends by 4-30s per pass. New prompt applies ONLY to the appended segment; original frames untouched.
Forward: Extend @Video 1 forward. The first frame of the extended segment directly continues from the last frame of @Video 1. Maintain continuity in <pose, prop position, background, camera position, lighting, motion direction>. Then, <new content>. Keep each subject the same continuous instance: do not duplicate or split it, keep appearance stable.
Backward (prepend): describe preceding events, then define @Video 1's first frame as the extension's explicit end state. Flag source-only materials: <X> must not appear early in the backward extension — or later characters leak into the past.
Boundary frames connect visually, not pixel-identically. Extensions hold character look, art style AND voice timbre without re-supplied references.
Minimal proven extension prompt: Extend the video. Keep character identity, facial structure, body proportions, lighting, art style, and the space fully unchanged. Only change camera movement; do not redesign character or action.

## Failure modes and fixes
- Twins / face blending (multi-person): per-subject binding + Their movements are not synchronized. Clothing colors, hairstyles, facial features must all be distinct. No identical clones in the background.
- Same character in two states at wrong time: bind each state to its time range explicitly; budget re-rolls.
- Random subtitles / unwanted BGM: Pure video, no subtitles, no background music — reliable in 2.5. Repeat in the global tail.
- Plastic AI skin: retaining real fine pores and skin texture + production language instead of hyperrealistic 8k.
- Long-context plausibility slips (over 30s): state the world's hard constraints in the global tail; verify the full timeline — errors hide in the back half.
- One-take that cuts anyway: One continuous shot, no cuts of any kind + a camera path that never motivates a cut; if montage leaks, drop to 10-15s where one-takes are stable.
- Edit mode stalls: source <=20s (slice first); name @Video 1 as the sole editing master; one edit target per pass.

## Economics
Draft at 480p, finish at 720p. 1080p/4K are upscales of the 720p base. Assume re-rolls; prefer edit/extend over full regeneration.
`;
