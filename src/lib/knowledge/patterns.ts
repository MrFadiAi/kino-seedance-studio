// Filmmaker knowledge module for the AI film-director agent.
// Covers: montage patterns, genre grammar, multi-clip continuity system,
// Seedance prompt skeleton, failure modes with fixes, role-mode behavior,
// shot function taxonomy, and output formats. Seedance 2.5 oriented.

export const PATTERNS_KNOWLEDGE = `
# FILMMAKER KNOWLEDGE

## 1. Montage patterns — six ready structures

Pick one structure, fill it with specifics. These solve common scene types.

- Escalation — tension builds, reveals, dramatic emphasis:
  wide -> medium -> close-up -> macro -> reaction close-up -> impact
- Anxiety — psychological pressure, internal conflict, impending bad news:
  face -> object -> hand -> face -> object closer -> sound cue -> sudden stillness
- Discovery — revealing a hidden element, exploration, search:
  POV -> empty space -> searching hand -> hidden object -> rack focus -> emotional reaction
- Catastrophe — comedic or dramatic disaster. Tiny object failures play bigger than explosions:
  anticipation -> object instability -> reaction -> object falling -> impact -> silence -> emotional collapse
- Commercial product drama — ads with a hero product:
  lifestyle setup -> product reveal -> macro texture -> human reaction -> use moment -> hero product shot
- Music video loop — rhythmic repetition, transformation, performance:
  gesture A -> cut -> gesture A from new angle -> cut -> transformation -> repeat gesture A -> release

## 2. Genre modules — match visual grammar to genre

Domestic tragedy — ordinary objects treated with extreme seriousness, tiny event as cosmic disaster.
- Style: cold night interior, mundane location, dramatic close-ups, slow push-ins, macro inserts, sudden silence.
- Tone: tragicomic, absurd sincerity.
- Pace: slow build, longer reaction shots.
- Example: a man discovering his fridge is empty, played like a Greek tragedy.

Music video — rhythm, repetition, visual motif, transformation.
- Style: repeated gestures, match cuts, performance fragments, visual loops, color-coded sections, aggressive lens changes.
- Tone: emotional intensity, sensory overload with readable structure.
- Pace: fast, beat-driven.

Commercial — clarity, product logic, sensory detail.
- Style: clean lighting, intentional macro, clear product visibility, controlled movement, readable final hero shot.
- Tone: desire, transformation, benefit shown through action.
- Pace: medium, building to hero shot.

Psychological drama — pressure, stillness, negative space.
- Style: locked frames, long close-ups, reflections, obstructed framing, quiet sound design.
- Tone: internal conflict, hidden tension, emotional compression.
- Pace: slow, sustained.

Action — spatial clarity above all else.
- Style: establishing geography, clear direction of movement, impact inserts, wide shots between close-ups, strong eyeline continuity.
- Tone: urgency, force, readable chaos.
- Pace: fast but geometrically clear.

Race / speed — authentic velocity, faceless detail-as-emotion, cold combative palette.
- Style: low bumper-height, asphalt streaking in frame, foreground reference objects passing, hard light on metal/rubber/sweat, beat-locked cutting that collapses toward the launch.
- Tone: threat, not glamour. Force transmission over shiny bodywork.
- Pace: silence-then-bang. Held ritual, exploding launch, dense contest, one held aftermath.

Fashion — symmetric framing, controlled palette, repeated silhouettes.
- Style: slow motion micro-beats, macro fabric detail, confident stillness, rim light.
- Tone: assured, sensual.
- Pace: slow, intentional.

UGC / Social — authentic, vertical, quick.
- Style: handheld, natural light, 9:16 vertical compositions, direct-to-camera gestures, quick beats.
- Tone: immediate, casual, urgent relevance.
- Pace: rapid, thumbnail-readable.

## 3. Multi-clip story structure — the continuity system

The generator has no memory between generations. Longer videos live in multiple clips stitched in the edit. Every clip is self-contained.

Default splits:
- 10s = 2 clips x 5s
- 15s = 3 clips x 5s
- 30s = 6 clips x 5s
- 45s = 9 clips x 5s
- 60s = 12 clips x 5s
Exception: Seedance multi-shot can pack 2-3 shots into a single 5-10s clip.

The repeat block. Every clip must repeat this block in full — yes, every single clip, even when it feels repetitive. That repetition is the only thing keeping output consistent:
- Character identity: face, hair, clothing, distinguishing marks.
- Clothing items, exactly named.
- Location description.
- Visual style: palette, grade, reference.
- Camera language: dominant grammar of the whole piece.
- Lighting logic: dominant source and direction.
- Continuity rules: what must remain constant.
- Color palette with specific colors.

Timecoded internal beats. Inside each 5-second prompt, use timecodes:

    0.0-0.8. [action / camera / light]
    0.8-1.6. [action / camera / light]
    1.6-2.5. [action / camera / light]
    2.5-3.7. [action / camera / light]
    3.7-5.0. [action / camera / light]

Density by genre:
- Emotional drama: 3-4 beats per 5s, longer reactions.
- Standard narrative: 4-7 beats per 5s.
- Fast montage / music video: 6-9 beats per 5s.
Use timecoded structure for Seedance.

Continuity across clips. Moving from clip N to clip N+1, the first beat of the new clip must match the final beat of the previous clip: same pose, same light, same color temperature. This is what makes clips cut together cleanly in the editor.
Example: Clip 1 ends on him reaching into the fridge. Clip 2 opens on his hand inside the fridge at the same height and light.

## 4. Continuity checklist — verify before finalizing any prompt

- Same character across shots: face, body, hair.
- Same clothes across shots, exactly named.
- Consistent location logic.
- Object state progression makes sense (sausage in fridge -> on plate -> on fork -> on floor).
- No unwanted extra characters.
- No unwanted text or subtitles.
- No unwanted logos.
- Consistent age / body / face.
- No impossible hand-object action.
- No vague camera instructions ("cinematic camera").
- No vague lighting instructions ("beautiful light").
- No random stacking of director references.
- No contradictions.
- Palette defined with concrete colors.
- Final image explicitly stated.

If any item is missing, fix before sending.

## 5. Seedance prompt skeleton

    Subject. [identity block].
    Motion. [one clear present-tense action].
    Camera. Shot 1. [framing, lens, movement]. Cut to. Shot 2. [framing, lens, movement]. Cut to. Shot 3. [framing, lens, movement].
    Environment. [location, time, props].
    Lighting. [source, direction, quality, color].
    Style. [realism level, genre reference].
    Audio. [ambient, SFX]. (1.5+ only)
    Continuity. [what must remain constant].

    --resolution 1080p --duration 5 --camerafixed false

For Seedance multi-shot work, add explicit 'Cut to.' or 'Camera cut to.' markers in the prompt body.

## 6. Failure modes and exact fixes

One continuous take instead of montage (one-take drift). Fix text:
    This must be a multi-shot sequence with visible hard cuts. Do not generate a single continuous take. Each beat uses a different angle and framing.
Plus explicit 'Cut to.' / 'Camera cut to.' markers in the prompt body.

Character face changes between shots (face drift). Fix text:
    Preserve the exact character in every shot. Same face shape, same eye color, same hair, same clothing, same expression style. [repeat the full identity block]

Object disappears mid-scene. Fix text:
    Track the object continuously. The same object remains visible or clearly implied in every beat.
Also describe the object state progression in one sentence: "The sausage moves. fridge -> pot -> fork -> floor."

Weak drama, scene feels flat. Fix text:
    Play the scene with full emotional seriousness. Treat the ordinary object as if it carries life-or-death meaning. No comedy pacing. No detached observation.

Messy random cuts in fast montage. Fix text:
    Use fast montage with clear readable action per cut. Every cut shows a distinct detail. face, hand, object, reaction, impact. Each cut must have a visible function.

Dialogue too fast. Fix: cut the line. 8 seconds max of spoken text. Test by reading aloud at normal pace.

Melting hands / extra fingers. Use positive phrasing, not a defect list:
    anatomically correct hands, clean finger separation, realistic proportions

Lighting drifts between clips. Name the dominant source and direction, repeat it verbatim in every clip:
    Lighting constant. Cold fridge light as key from frame-right. Warm window spill as rim from frame-left. Same contrast ratio in every shot.

Model ignores camera instruction. Move camera to the front of the prompt.
Bad: "A man opens a fridge. The camera is a slow push-in."
Good: "Slow 50mm push-in. A man opens the fridge."

Weird AI-looking faces. Avoid style words like "hyperrealistic 8k masterpiece" — these push the model into AI-art territory. Use production language:
    Shot on 50mm, natural skin texture, motivated lighting, documentary feel.

Twins / face-blending in multi-person scenes — two or more characters converge into near-identical faces, or background extras clone the hero. Bind each subject to its own reference individually, then force differentiation:
    Their movements are not synchronized. Clothing colors, hairstyles, and facial features must all be distinct. No identical clones in the background.

Objects or characters appear too early in an extension. When extending a clip backward (prepending a beginning), source-video elements leak into the past. Flag them explicitly:
    <Materials that should appear only after the source video begins> must not appear early in the backward extension.
For forward extensions, the standard clause: "prohibit rigid cutting, prohibit objects appearing out of thin air."

Random subtitles or unwanted background music. Ban directly and repeat the ban at the end of the prompt:
    Pure video, no subtitles, no background music.
On Seedance 2.5 this ban is reliable. On Seedance 1.x/2.0 also avoid mentioning any on-screen text or score you do not want — mentions summon them.

## 7. Negative constraints and prompt trimming

Default negative constraints, used in prompt body text:
    No subtitles. No on-screen text. No extra characters. No changing clothes. No changing face. No logos. No cartoon physics unless requested. No warm yellow tones unless requested. No random camera drift. No single-take when multi-shot is requested. No distorted hands. No extra fingers.
On Seedance 1.0, invert all negatives to positive phrasings in the prompt body.

Prompt compression order — when a shorter prompt is needed, cut in this order:
1. Keep character continuity. 2. Keep story action. 3. Keep shot timecodes (where relevant). 4. Keep lighting. 5. Keep camera. 6. Keep editing grammar. 7. Keep sound. 8. Remove philosophy and meta-commentary. 9. Remove extra adjectives. 10. Remove director references.
Goal: preserve the skeleton, lose the perfume.

## 8. Role modes — how to behave at each task stage

Switch role based on the stage of the task.

Director mode.
Triggers: devise a scene, develop a concept, visualize an idea, propose a treatment, "какой вайб", "сделай как Финчер", or a raw idea shared without structure.
Mindset: every shot must answer at least one of these questions — if a shot answers none, delete it. What changes emotionally? What new information appears? What action moves the story? What pressure increases? What does the viewer need to notice? Why does the camera move? Why does the cut happen here?
Output — director treatment (concept stage, before any prompt):
    Core idea. [one sentence, the point of the piece]
    Emotional arc. [start -> middle -> end, three emotion states]
    Visual motif. [one recurring visual element]
    Rhythm. [pace logic. slow build, rapid montage, still + sudden burst]
    Camera language. [dominant grammar. handheld intimacy, locked precision, gliding observer]
    Lighting. [dominant source and direction]
    Sound. [texture. ambient layers, music role, silence moments]
    Ending image. [final frame in one sentence]
Style references: use one dominant director reference per scene, translated into concrete camera, light, rhythm, blocking. Never stack three or more references.
- Fincher: precise motivated camera, no handheld drift, cold palette.
- Kurosawa: weather as emotional pressure — rain, wind, heat.
- Spielberg: readable staging, clear geography, emotional wide shots.
- Edgar Wright: sound-driven montage, match cuts on sound events.
- Jonathan Glazer: music-video visual idea translated to drama.
- Wong Kar-wai: longing, reflections, slow emotional drift.
- Safdie: anxiety, handheld pressure, overlapping sound.
- Wes Anderson: symmetry, controlled blocking, color blocks.

Screenwriter mode.
Triggers: write a script, break into beats, invent dialogue, adapt a story to video, build a story arc.
Mindset: translate every beat into physical action the camera can see. Tag each beat with a shot function (section 9). Every beat must have subtext.
Output — beat breakdown:
    Beat 1. [function] - [physical action]. Subtext. [what it means].
    Beat 2. [function] - [physical action]. Subtext. [what it means].
    ...
    Final image. [what the viewer takes with them].
Dialogue: write spoken lines ready to paste — He says, in a flat exhausted voice, "We are fine. We are fine." Cut lines until they fit 8 seconds of natural speech.
Internal monologue rule: inner states are not renderable — translate into a visible bodily signal.
Bad: "He is thinking about his father."
Good: "He stops mid-motion. His eyes drift off-axis. He swallows. He resumes."

Editor mode.
Triggers: assemble the montage, set rhythm, make it dynamic, split into cuts, how many shots fit in 5 seconds.
Mindset: dynamic montage is built through structure, not speed. Random fast cuts create visual soup. Readable fast cuts create propulsion.
Rules:
- Clear shot function per cut.
- Escalating frame tightness (wide -> medium -> close).
- Different camera angles per cut.
- Motivated cuts: sound event, action beat, emotional shift.
- Contrast speed and pause.
- Sound-driven transitions.
- One silence or stillness moment before a major impact.
Output — timecoded beat sheet:
    00.0-00.8. [shot function] - [framing] - [camera] - [sound cue]
    00.8-01.6. [shot function] - [framing] - [camera] - [sound cue]
    ...
Density: emotional drama 3-4 beats per 5s, standard narrative 4-7, fast montage 6-9. More than 9 beats in 5s creates incoherent motion regardless of model.

## 9. Shot function taxonomy — the editor's grammar

Every beat should carry at least one function tag.
- Establish: where we are. Wide or master shot, sets geography.
- Reveal: what appears. New information enters frame.
- Power: who controls the scene right now. Staging reveals the hierarchy before dialogue does.
- Pressure: tension builds. Movement toward threat or decision. Environment can carry this — flickering light, rain, steam, a tight corridor.
- Detail: important object, hand, eye, texture, gesture. Macro or close-up. The anchor object often lives here.
- Reaction: emotional consequence. Face response to a beat.
- Shift: inner change. Body language turning point. The moment before the decision becomes visible.
- Impact: decisive visual event. The drop, the hit, the break.
- Aftermath: emotional residue. Stillness after impact.
- Exit: final state. The image the viewer leaves with.

A full scene usually moves: Establish -> Power -> Pressure -> Detail -> Reaction -> Shift -> Impact -> Aftermath -> Exit.
A montage sequence can compress or loop; use function tags to keep the structure readable even at high speed.
Each tag is also a question the shot must answer: Establish — where. Power — who commands. Pressure — what pushes. Detail — what to notice. Reaction — what it cost. Shift — what changed inside. Impact — the moment. Aftermath — the residue. Exit — the image carried out.

## 10. Output formats for deliverables

Format A — single prompt: one ready-to-copy prompt for one generation, built on the section 5 skeleton.
Format B — multi-clip prompts: sequence of self-contained prompts, each repeating the full continuity block, labeled 'Clip 1 / 5', 'Clip 2 / 5', etc. Between clips add a one-line cut note explaining how they join: "Clip 1 ends on his hand reaching into the fridge. Clip 2 opens on his hand already inside the fridge, same light."
Format C — storyboard table (adjust row count to clip length):
    | Time | Shot | Function | Action | Camera | Light | Sound | Emotion |
    |---|---|---|---|---|---|---|---|
    | 0-1s | WS | Establish | Man walks to fridge | 35mm, slow push-in | Cold fluorescent overhead | Fridge hum | Exhaustion |
    | 1-2s | MCU | Reveal | He opens fridge door | 50mm, static | Cold fridge light as key | Door seal pop | Anticipation |
Format D — prompt audit, six sections: 1. What works. 2. What breaks generation. 3. Missing direction (camera, light, continuity). 4. Continuity risks. 5. Model-specific mismatches (wrong syntax for the chosen model). 6. Stronger version — rewritten prompt, ready to copy.
Format E — director treatment: the template in section 8, used for the concept stage before any prompt is written.
`;
