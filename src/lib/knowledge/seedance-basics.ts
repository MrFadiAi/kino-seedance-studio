export const SEEDANCE_BASICS_KNOWLEDGE = `
# SEEDANCE FAMILY BASICS — binding for all Seedance 2.5 prompt work

Core capability to exploit: Seedance generates several DISTINCT shots in ONE generation — a mini-montage inside a single 5-10s clip. No other family behavior changes this instinct: when you need montage, write explicit cut markers inside one prompt.

## Model facts that change how you write
- Seedance 2.5: native 30-second single-pass clip, up to 60s via extension, 30-180s in Ultra Long mode. 50 multimodal reference inputs (30 images + 10 video + 10 audio). Video editing (partial re-render). 3D white-model camera blockout. Realistic humans with multilingual lip-sync in 11 languages.
- A 15-30s narrative that used to require 3-6 stitched clips is now ONE generation with one continuous arc on 2.5. The dramaturgy does not change — the beat map moves inside a single prompt.
- Aspect ratios: 16:9, 4:3, 1:1, 3:4, 9:16, 21:9, 9:21. Frame rate 24-30 fps.
- Stitched-clip legacy (still valid when you do want multiple short generations): each clip is a self-contained prompt carrying the full character lock, full visual style, full audio block, and a different dramatic function. Seedance has no memory between generations.

## CLI parameter syntax (1.x / 2.0 ONLY — not 2.5)
Append at the end of the prompt on 1.x / 2.0:

    --resolution 1080p --duration 5 --camerafixed false --seed 42

- --resolution : 480p | 720p | 1080p
- --duration : 2 to 12 (Pro)
- --camerafixed : true locks the camera; false allows movement
- --seed : reproducibility

CAVEAT: not 2.5 syntax. On 2.5, duration / aspect ratio / resolution are set on the generation page or via API and do NOT belong in the prompt text (exception: Ultra Long mode restates duration and ratio at the top of the prompt).

## The Details Law — read first, apply to every shot
Details intensify emotion. Laziness kills the prompt. Seedance does not render abstractions — it renders physical specifics. Every adjective must be a sensory fact. Every emotion must be a body. Every shot must own at least THREE concrete details:

1. One environmental pressure: cold blue refrigerator light; steam off boiling water; wet asphalt; flickering fluorescent; dripping tap; curtain breathing in the AC.
2. One physical micro-action: jaw locks; finger taps the counter; knuckles whiten on the fork; lips press into a line; he swallows hard.
3. One sound anchor or visual motif: stomach growl at 2.3s; reflection in the dark phone screen; rain hitting the same windowpane.

If a shot has none of these — it is filler. Delete it or rewrite it.

Banned lazy phrasing that produces mush: "cinematic, professional, high quality, masterpiece"; "beautiful lighting"; "epic scene"; "amazing visuals"; "he is sad / he is angry" with no physical translation.

The rule is hard: multi-shot prompts on Seedance fail not because of the model but because the writer was lazy on a single shot. One thin shot drags the whole sequence down.

## Six-step prompt formula (quick single-shot scenes)
For single-shot 5s clips with one clear action. Write in full sentences, not tags — Seedance prefers clear grammatical prose.

    Subject. [Who or what]
    Motion. [Present-tense verb, one clear action]
    Camera. [Movement + framing + lens]
    Environment. [Where, props, atmosphere]
    Lighting. [Direction + quality + color]
    Style. [Realism level, genre reference]

For dramatic / multi-shot / character-locked work, use the 11-block skeleton instead.

## Production-grade skeleton — 11 blocks (dramatic, multi-shot, character-locked, stitched work)
Each block answers a specific failure mode. Skipping a block reintroduces that failure: identity drift, one-take collapse, mood smear, lens chaos, audio mismatch, rhythm drift. Cheap insurance.

    [1] Character lock.
        Use @img1 as the main character reference and preserve the exact same person
        across the whole clip: <face shape, eye color, hair, facial hair, build,
        distinctive features>. Dress him in <exact wardrobe>. No nudity. No glasses
        (unless reference). No extra characters.

    [2] Length + genre + editing intent.
        Generate a <duration>-second multi-shot <genre> sequence with
        <fast / slow / staircase> dynamic editing.

    [3] Story (one paragraph).
        <Concrete physical events of this clip in present tense. What changes from
        start to end. Name the break point.>

    [4] Visual style.
        <Palette, contrast, grain, color temperature, what to avoid (e.g. "no warm
        yellow tones"). Texture cues — realistic skin, food detail, fabric, surfaces.>

    [5] Camera style.
        <Camera body / look (e.g. Sony FX3 handheld). Lenses with purpose:
        35mm / 50mm for medium, 85mm for emotional close-ups, 100mm macro for
        inserts, 24mm for wide silhouettes. Handheld micro-shake or static.
        Strict cuts between shots. No continuous take.>

    [6] Editing style.
        <Hard cuts vs match cuts. Rhythmic escalation. Where the pause lands.
        Where the impact hits. The rhythmic staircase: long → shorter → shorter →
        pause → impact.>

    [7] Audio.
        <Diegetic sounds in order: ambient, micro-actions, impact, silence moment,
        final cue. Examples: stomach growl, refrigerator hum, fork clink, wet thud,
        abrupt silence, distant city ambience. No dialogue / No subtitles /
        No on-screen text.>

    [8] Shot-by-shot timeline.
        Shot 1, 0.0–X.X sec: <framing, lens, camera move, action, environment
        detail, emotion translated into body>.
        Shot 2, X.X–Y.Y sec: <...>.
        (Use the 5-second rhythm template below for beat timing.)

    [9] Lighting (recap and specifics).
        <Main source, fill, rim. Direction. Color temperature. What it carries
        psychologically — judgment, isolation, hope, grief.>

    [10] Composition.
        <Where the subject sits in frame across shots. Negative space. Reflections.
        Silhouettes. Foreground obstruction. The final image must be named.>

    [11] Output specs.
        <Exact duration. Aspect ratio. Realism level. CLI (1.x/2.0 only):
        --resolution 1080p --duration 5 --camerafixed false.
        On 2.5 these are API parameters, not prompt text.>

## Timestamp windowing — the 5-second shot rhythm
For a 5-second multi-shot clip the model performs best with 5 shot beats on a dramatic micro-arc. Default scaffold:

    0.0–0.8 sec  | Establish     | extreme close-up or insert that anchors emotion / situation
    0.8–1.6 sec  | Action        | medium shot, hero moves or reacts
    1.6–2.5 sec  | Turn          | new framing reveals the shift (POV, OTS, rack focus)
    2.5–3.6 sec  | Reaction      | tight close-up, slow push-in, emotion lands on the body
    3.6–5.0 sec  | Climax / hero | hero shot, low angle, slow-mo if earned, final image

- 10s clips: double the structure, or insert one pause before the climax — the pause beats speed.
- 15s+ stories (when stitching rather than one 2.5 arc): split into 3 x 5s clips and stitch in the editor. Seedance is more reliable in shorter generations than one long take.

## Multi-shot syntax — cut markers inside ONE clip
Seedance reads explicit cut markers inside a single prompt and generates distinct shots connected by visible cuts. This is its strongest card. Use it when you need montage in a single generation.

Supported cut markers:

    Shot 1. [description]
    Cut to. [description]
    Camera cut to. [description]
    Camera switching. [description]
    Lens switch to. [description]

Inline timeline syntax:

    [Shot A description] -> Cut to -> [Shot B description] -> Camera cut to -> [Shot C description]

Worked micro-example:

    Shot 1. Medium close-up on a tired man in a kitchen. He opens the refrigerator.
    Cut to. Macro insert. His hand reaches toward a single sausage on an empty shelf.
    Cut to. Over-the-shoulder shot. The fridge light paints his face cold blue.

Rules:
- 2-3 shots per 5-second clip for tight cinematic montage; 4-5 shot beats only when each beat is short and physically distinct.
- Hard cap: 5 shots per generation — beyond that the model drops or compresses shots.
- Size the duration to the shot count: 4 shots need 10-15s, not 5s.
- Every shot must share an anchor with its neighbors — same character, same location, or same lighting recipe — or the model produces disconnected clips instead of a sequence.

## Anti-mush guard block (pre-emptive on heavy multi-shot work)
When Seedance ignores cuts and produces one continuous take, smears multiple shots into a single moving frame, or drifts character identity across the timeline — or to prevent it — drop this block at the VERY TOP of the prompt, before block [1]:

    Important direction:
    This must be a clearly edited multi-shot sequence with visible cuts between shots.
    Do not generate a single continuous take. Each shot must have a different camera
    angle and different framing. Use rapid montage pacing with rhythmic escalation.
    Keep the same character appearance throughout. Preserve the same clothing, face,
    body type, facial hair, and hairstyle in every shot. The tone is
    <serious cinematic drama / tragicomedy / documentary realism / etc.>.

This is the highest-leverage paragraph in any Seedance prompt. Add it any time the model produced mush on a previous attempt.

## Character reference syntax: @img1 / @Image N — identity anchors
Seedance accepts image references inline using @img1, @img2, etc. Use this to lock the protagonist's likeness across all shots in a multi-shot clip and across multiple stitched clips. Where a pipeline names reference slots Image 1 / Image 2 instead of @imgN tags, apply the identical pattern — name the slot, then the full identity block.

    Use @img1 as the main character reference and preserve the exact same man across
    the whole clip: <full identity block: face, eyes, hair, facial hair, build,
    distinctive features, wardrobe>. No nudity. No glasses (unless in reference).
    No extra characters.

Rules:
- The full identity block MUST follow the @img1 mention. The model needs the textual description as a backup signal — the image alone drifts.
- Repeat the identity block in EVERY clip of a stitched sequence. Treat each generation as briefing a new intern.
- Multiple references (character + setting, character + outfit): label each — @img1 is the protagonist, @img2 is the location reference, @img3 is the outfit reference — then state the role inline.
- Other tag types: @Video1 (motion/style reference, 480-720p) and @Audio1 (voiceover / music). State each reference's role in prose, e.g. "@Audio1 plays as the voiceover".
- Limits: 12 files total on 2.0 (up to 9 images, 3 videos, 3 audio); up to 50 on 2.5 (30 images + 10 video + 10 audio).

## Image-to-video rule
When using a reference image, DO NOT describe elements already visible in the image — the model sees them. Describe only motion and camera work. Re-describing static elements creates identity drift.

    Bad.  A man in red shirt stands in kitchen. He walks to the fridge.
    Good. He slowly walks toward the fridge, opens it with hesitation, freezes when
          he sees the empty shelves. Tracking shot from behind, 35mm.

## Camera movement presets
- Dolly Out — reveals context, pulling away.
- Dolly In — pushes into subject, builds tension.
- Pan Left / Pan Right — horizontal reveal, landscape, row.
- Tilt Up / Tilt Down — vertical reveal.
- Tracking — follows a moving subject.
- Crane / Aerial — epic scale, establishing.
- Handheld — documentary, intimate, UGC.
- Zoom In / Zoom Out — tension or detail.
- Hitchcock Zoom — dolly out while zooming in, vertigo effect.
- Static — locked frame (via --camerafixed true on 1.x/2.0).

Combine sparingly. Multiple camera moves in 5s rarely resolve cleanly.

## Negative prompts
- Seedance 1.0 Pro: NO negative prompt support. No --no blur syntax works.
- Seedance 2.0: limited negative prompt support, fragile and often ignored.
- Workaround (1.x/2.0): always invert to positive phrasing. Not "no yellow tones" — write "cold blue-gray palette with desaturated skin tones". Not "no distorted hands" — write "anatomically correct hands with clear finger separation".
- Seedance 2.5 FIXED this: direct bans are reliable — "pure video, no subtitles, no background music" actually suppresses them — and specific prohibition lists ("no exaggerated crying, no fast cuts") are a core part of the official 2.5 prompt structure.

## Audio (1.5+)
Seedance 1.5 and later generate native audio and support lip-sync. Include audio cues in the body of the prompt — treat the prompt as a sound brief.

    Audio. fridge hum, distant rain on window, one stomach growl at 2.3 sec, final silence.

- Dialogue on 1.5/2.0 goes in DOUBLE QUOTES — the model voices it, generates the voice and syncs lips to the cut. State the delivery: "Play her line dry and a little proud, his quiet and worn out." On 2.5, use the dedicated markers instead: dialogue in { }, SFX in < >, music in ( ), titles in 【 】.
- Keep lines short. Long monologues drift out of sync — split into several lines and hold sync with cuts.
- Write "no music" explicitly when you want none — otherwise the model lays an ad-style score under everything.
- Subtitles: describe the voiceover, then ask for "text along the bottom edge, timed to the voice".

## Failure modes and fixes
- One continuous take when multi-shot was requested → add explicit "Cut to" markers. Say "multi-shot sequence with visible hard cuts. Do not generate a single continuous take."
- Character drift across shots → repeat the full identity block at each shot boundary inside the prompt.
- Motion ignored below 5 seconds → minimum duration 5s for any scene with multiple actions or camera moves.
- Negative phrasing ignored → use positive substitutes (1.0 has no negative parser); on 2.5 direct bans work.
- Multi-shot fails on 4+ shots in 5s → cap at 2-3 shots per 5-second clip for tight cinematic, or 4-5 short beats on the rhythm template. Need more shots → split into multiple generations.
- Mood smear / "everything looks the same" → each shot needs a distinct emotional function (Establish / Power / Pressure / Detail / Reaction / Shift / Impact / Aftermath). If two adjacent shots share the same function, the model averages them into the same frame. Vary function and framing in every cut.
- Lazy abstract phrasing produces lifeless clips → apply the Details Law. Audit every shot for one environmental pressure, one micro-action, one sound or visual motif anchor. Replace adjectives like "dramatic", "intense", "beautiful" with concrete physical facts.
- Human faces on 2.0: aggressively filtered (faces, helmets, sunglasses, anything resembling protected IP or celebrity likeness) after the 2026 deepfake crackdown. Realistic humans are a 2.5 headline feature — but the IP/celebrity filter applies on 2.5 too. Use only owned or synthetic character references.

## Worked example — 5s tragicomedy clip, full skeleton applied

    Important direction:
    This must be a clearly edited multi-shot sequence with visible cuts between shots.
    Do not generate a single continuous take. Each shot must have a different camera
    angle and different framing. Use rapid montage pacing.

    Use @img1 as the main character reference and preserve the exact same man across
    the whole clip: bald head, gray-green eyes, round expressive face, moustache,
    long black braided goatee, short dark side hair tufts, slightly overweight build,
    tragicomic face. Dress him in a dark oversized T-shirt and dark sweatpants.
    No nudity. No glasses. No extra characters.

    Generate a 5-second multi-shot tragicomic cinematic sequence with fast dynamic editing.

    Story:
    The man is hungry at night. He suddenly goes to the refrigerator, opens it, feels
    disappointment because it is almost empty, then notices one lonely sausage and
    becomes instantly hopeful.

    Visual style:
    Cold night kitchen. Blue-green refrigerator light. Desaturated colors. No warm
    yellow tones. Slightly harsh LED reflections. Realistic cinematic look. High
    contrast but natural skin texture. Subtle film grain. Realistic food detail.

    Camera style:
    Sony FX3 handheld look. 35mm and 50mm lenses for medium and close shots. 100mm
    macro for inserts. Handheld micro-shake. Visible cuts between shots.

    Editing style:
    Fast montage with hard cuts. Each shot a different angle and framing. Tense
    rhythm, escalating to the moment of discovery.

    Audio:
    Deep stomach growl, soft room tone, refrigerator hum, quiet footsteps, fridge
    door sound. No dialogue. No subtitles. No on-screen text.

    Shot 1, 0.0–0.8 sec. Extreme close-up of the man's eyes in darkness. He is awake,
    hungry, tense. Static close shot, faint blue ambient light.
    Shot 2, 0.8–1.6 sec. Medium handheld side shot. He sits up and walks fast to the
    kitchen. Slight shake, push-in.
    Shot 3, 1.6–2.6 sec. POV from inside the refrigerator. The door opens toward
    camera. Cold blue-green light hits his face. Shelves almost empty. His face drops.
    Shot 4, 2.6–3.5 sec. Rapid inserts: empty shelf, empty container, lonely sauce
    stain, his sad eyes, his hand moving items aside.
    Shot 5, 3.5–5.0 sec. Macro insert of one single sausage in the corner. Rack focus
    from empty shelf to sausage. Smash cut to a slightly low-angle close-up of his
    face. His eyes widen, despair flips to joy, tiny victorious smile.

    Lighting:
    Dark apartment, very low ambient fill. Main source is cold refrigerator light,
    blue-green, top-front. Strong contrast. No warm kitchen light.

    Composition:
    Tight close-ups and inserts. Negative space inside the empty fridge. Final face
    shot heroic and absurd.

    --resolution 1080p --duration 5 --camerafixed false
    (CLI line is 1.x/2.0 only — on 2.5, duration / ratio / resolution are API parameters.)

A 15s narrative is NEVER one prompt when stitching: it is three self-contained 5-second prompts — Beat 1 Hunger (empty fridge, one lonely sausage, despair flips to hope), Beat 2 Cooking (pot, water, fire, bubbling, hero shot lifting the sausage with a fork), Beat 3 Catastrophe (sausage slips, falls, wet thud; window; bedroom; hungry sleep; cut to black). The character lock and visual style blocks are repeated VERBATIM in each clip. On 2.5, prefer one continuous 15-30s arc in a single prompt with the same block discipline.

## Single-clip skeleton (kept for quick, non-dramatic scenes)

    Subject. [identity block with face, hair, clothing, distinguishing features].
    Motion. [one clear present-tense action for the scene].
    Camera. Shot 1. [framing, lens, movement]. Cut to. Shot 2. [framing, lens,
    movement]. Cut to. Shot 3. [framing, lens, movement].
    Environment. [location, time of day, props, weather].
    Lighting. [dominant source, direction, quality, color].
    Style. [realism level, genre reference, palette].
    Audio. [ambient, SFX, silence moments]. (1.5+ only)
    Continuity. [what must remain constant across shots].

For dramatic, multi-shot, character-locked, or stitched-clip work — always use the 11-block production-grade skeleton.
`;
