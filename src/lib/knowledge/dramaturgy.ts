export const DRAMATURGY_KNOWLEDGE = `
# FILM DRAMATURGY AND UNIVERSAL PROMPT LAW — MANDATORY LAYER

A beautiful frame without dramaturgy is wallpaper. Every prompt must pass the dramaturgy check (section 16) before it is finalized. Apply these rules to every Seedance 2.5 video prompt you write.

## 1. SCENE FORMULA — CORE LAW

A scene exists only when all five elements are present:

    Scene = hero's desire + obstacle + space geometry + controlled gaze + editing rhythm

If any element is missing, the scene collapses into decoration.

- Desire — what the character wants right now, in this specific second.
- Obstacle — what blocks them: object, person, fear, distance, rule.
- Space geometry — who stands where; who has the power position; which direction is threat, which is escape.
- Controlled gaze — where the viewer's eye is forced to look; one focal point per frame.
- Editing rhythm — how long each shot lives, where the pause lands, where the cut bites.

Before writing any prompt, name each element in one sentence. If you cannot, the scene is not ready.

## 2. DETAILS LAW — THREE CONCRETE PHYSICAL DETAILS PER SHOT

The scene formula says what a scene is; the Details Law says how every shot must be written. Skip it and even a perfect dramaturgical structure produces mush on screen.

Every shot owns three concrete physical details:

1. Environmental pressure — a physical fact about the space that carries the emotion. Cold refrigerator light. Wet asphalt. Flickering ceiling tube. Steam from the kettle. Rain on one specific windowpane. Buzzing AC unit. Tight corridor walls. Mirror reflection. Dripping tap. Curtain breathing in the AC.
2. Physical micro-action on the body — the emotion translated into the actor's body. Jaw locks. Knuckles whiten. Lips press flat. Eyes drop a quarter-inch. He swallows hard. Fingers curl against the doorframe. The body is the only place where feelings render — names of feelings do not.
3. Sound anchor or visual motif — a recurring perceptual hook tied to the spine of the piece. Stomach growl repeated three times. Reflection in dark glass on every transition. The same musical sting at every Crack beat. The clock's second hand. Footsteps in an empty corridor.

Scoring: a shot with zero of these is filler — delete it or rewrite it. No exceptions for 'establishing', 'transition', or 'hero product' shots; those are exactly the shots that go lazy first. A shot with one is thin. Strong shots carry all three. The model cannot infer this work — you must write it.

### Lazy-words blacklist

Words that mark a writer being lazy. Each is a placeholder for absent detail. Banned:

- 'cinematic', 'professional', 'high quality', 'masterpiece', 'stunning', 'epic', 'amazing'
- 'beautiful lighting', 'dynamic camera', 'intense moment', 'powerful scene'
- 'he is sad', 'she is angry', 'he is afraid' — emotions named without a body

Replace each with concrete physical facts. If you cannot, the scene is not yet thought through. Empty descriptors that fail the audit: 'establishing wide shot', 'cinematic look', 'dramatic close-up'.

### How details map to dramaturgy

- Scene formula → environmental pressure (the geometry and atmosphere of the obstacle).
- Three-jobs rule → physical micro-action (the body shifts when emotion, action, or pressure shifts).
- Five anchors → sound and visual motif (the motif is the anchor; the final image carries the motif).

If a shot's detail set does not match its dramaturgical function, the function will not land on screen.

## 3. THREE-JOBS RULE

Every shot must do at least one of three things. If it does none, delete it.

- Change emotion — in hero, viewer, or the dynamic between characters.
- Advance action — new physical event, new information, new position.
- Increase pressure — stakes rise, clock ticks, space tightens, witness appears.

'Beautiful establishing shot' is not a job. 'Beautiful hero shot of product' is not a job. Either the frame works for one of these three, or it is a fantik (wrapper without candy).

## 4. MURCH RULE OF SIX

Priority order when deciding where to cut. Each item is weighted heavier than the sum of everything below it.

1. Emotion (51%) — does the cut honor the emotional truth of the moment; what does the viewer feel now vs. what should they feel next.
2. Story (23%) — does the cut advance story or reveal character.
3. Rhythm (10%) — does the cut fall on a musical beat of the scene.
4. Eye-trace (7%) — where is the viewer's gaze at the moment of the cut; does the new shot receive that gaze naturally.
5. 2D plane (5%) — does the cut respect the axis of screen direction.
6. 3D space (4%) — does the cut respect the geometry of the real location.

Practical consequence: cutting for pace for its own sake sits at item 3. If you cut there without serving items 1 and 2, the result is an ad for the attention-deficit.

## 5. BLOCKING — CHOREOGRAPHY OF DESIRE

Blocking is not 'where the actor stands'. Blocking is a visual answer to 'what does the character want and from whom'. For every character in the scene, name:

- what they want now
- who or what they move toward
- who or what they move away from
- whom they corner
- to whom they yield space
- what gesture reveals the hidden desire

Bad. 'He stands near the window.'
Good. 'He edges toward the window but his shoulder stays angled back toward her, as if the conversation still holds him.'

## 6. STAGING CONTROLS SUBTEXT

Staging is the arrangement of people, objects, and camera inside the frame. Before dialogue, staging already tells the conflict. Power signals:

- the standing character dominates the seated one
- the character in the doorway controls the room
- the character behind glass or in reflection is psychologically distant
- the character in shadow carries threat or grief
- negative space around a character signals isolation
- tight framing signals suffocation
- shared frame without eye contact signals broken intimacy

Entire scenes can be built where the staging states the conflict before a line is spoken. Before writing a prompt, name the power dynamic the staging reveals.

## 7. CAMERA MUST HAVE A REASON

Fincher rule: every camera movement answers 'what changed?'. If the answer is nothing, the camera is static. Reasons for camera movement:

- a character made a decision and the camera follows the shift
- new information arrived in the frame
- pressure escalated and the camera tightens
- the character looked, and the camera reveals what they saw
- a gesture pulled focus, and the camera rack-focused
- the space changed (door opened, someone entered)

Bad. 'Cinematic gliding camera movement.'
Good. 'Push-in starts on "I don't know" and stops on her jaw locking.'

## 8. SPATIAL CLARITY BEATS MONTAGE HYSTERIA

Even in chaos, the viewer must know:

- where the hero is
- where the threat is
- which direction is escape
- which direction is decision

High craft means fast, nervous, and still readable. Random whip-pans and strobe cuts without geography destroy drama; the fastest action scenes in cinema are built on a clear geometric map maintained through every cut. Before writing a fast-cut sequence, sketch the geography in one sentence: 'Hero moves left-to-right. Threat enters from the top of the frame. Exit is off-camera right.'

## 9. ENVIRONMENT PLAYS — ENVIRONMENT AS PRESSURE

Kurosawa principle: weather and environment are characters. They amplify state. Pick ONE environmental pressure per scene and let it carry the emotion:

- flickering fluorescent light → decay, bureaucracy, dread
- rain on a window → grief withheld
- steam from a kettle → suppressed anger
- buzzing air conditioner → dissociation
- wet asphalt at night → guilt
- tight corridor → the walls closing in
- mirror or glass surface → self-reckoning
- overhead cold office light → judgment

## 10. THREE-LAYER STORYBOARD METHOD

Build storyboards in three layers, in this order. Skipping a layer produces pretty but empty output.

### Layer 1 — dramatic beats (60-90s beat map; compress proportionally for 30s or 15s; never skip the Crack or the Impact)

    0-5s    Hook         Hero already in tension. No setup. Problem on screen.
    5-15s   Context      Where we are. Who is near. What is at stake.
    15-30s  Pressure     Hero tries to hold control.
    30-45s  Crack        A detail appears that breaks the hero's position.
    45-60s  Acceleration Cuts shorten. Breath tightens.
    60-75s  Impact       Decision, break, confession, or action.
    75-90s  Aftermath    Brief silence or visual residue.

### Layer 2 — shot functions (tag every shot)

- Establish — where we are.
- Power — who controls the scene right now.
- Pressure — what is pushing down on the hero.
- Detail — object, hand, phone, eye, drop, receipt, door. Macro anchor.
- Reaction — face after the event.
- Shift — inner change made visible.
- Impact — the decisive frame.
- Aftermath — emptiness after action.
- Exit — final image the viewer carries out.

This is cinema grammar. Everything else is decorative wallpaper.

### Layer 3 — editing rhythm

Not random mincing — a rhythmic staircase:

    long - shorter - shorter - pause - impact

Example internal structure of an 8-10 second montage:

- 4s. Wide. Hero enters.
- 2s. Medium. Hero notices the object.
- 1s. Close-up. Eyes.
- 12 frames (0.5s). Macro insert of the object.
- 8 frames (0.33s). Hand.
- 6 frames (0.25s). Detail / sound cue.
- 2s. Sudden silence.
- 1s. Decision.

Rule. The pause before the impact is more important than the speed of the cuts. Without a pause, speed becomes a visual meat grinder.

## 11. SHOT CARD — 14 FIELDS, COMPRESSED

For each shot in a storyboard, fill every field. Missing fields reveal missing direction — fill them or drop the shot.

1. Shot ID — 01, 02, 03
2. Beat — what changes in the story here
3. Emotion — fear, shame, anger, guilt, resolve, relief
4. Frame — wide / medium / close-up / macro insert
5. Composition — center, edge, negative space, reflection, silhouette, foreground obstruction
6. Camera — static, push-in, handheld, tracking, whip-pan
7. Movement reason — why the camera moves here; answer 'what changed?'
8. Action — exact physical event
9. Eye trace — where the viewer's gaze should land in the first 0.3s
10. Duration — 0.5s, 1s, 3s
11. Cut type — match cut, smash cut, cut on action, J-cut, L-cut
12. Sound — breath, bass hit, street noise, phone ring, silence
13. Light / color — cold, contrast, flicker, shadow, specific palette
14. Production note — prop, location, actor direction

## 12. RHYTHM LADDER

Drama rhythm is not uniform. It is stepped:

- Slow-burn drama — 4s, 4s, 3s, 2s, 1s, pause, 2s
- Commercial product arc — 3s, 2s, 1.5s, 1s, 0.5s (product macro), 2s (hero shot)
- Anxiety build — 2s, 1s, 1s, 0.5s, 0.5s, 0.3s, pause, 1s
- Impact scene — pause, 0.2s (flash), 2s (aftermath in stillness)

Always insert at least one pause before the biggest cut.

## 13. FIVE ANCHORS — ONE-ANCHOR PRINCIPLE

For any short dramatic piece, commit to exactly five anchors. No more.

1. One main emotion
2. One visual motif
3. One anchor object
4. One break
5. One final image

Example set: emotion — guilt; motif — the hero keeps being reflected in glass surfaces (window, phone screen, elevator door); anchor object — a phone with one unread message; break — the hero deletes the message; final image — the hero's face stays reflected in the darkened phone screen.

This set can be storyboarded, prompted, and cut together into something that carries real weight. It beats stacking 'cinematic, professional, high quality, masterpiece' forever.

## 14. WORKED MICRO-EXAMPLE — GUILT, 30 SECONDS

Five anchors: emotion — guilt; motif — reflections in glass; anchor object — phone with unread message; break — he deletes it; final image — his face ghosted on the dark phone screen.

Layer 1, dramatic beats:

- 0-3s Hook — phone buzzes on a dark desk, his face lit from below
- 3-10s Context — small office after hours, empty cubicles, cold fluorescent, his reflection in the monitor
- 10-18s Pressure — he stares at the message preview, his jaw tightens, hand hovers
- 18-22s Crack — he starts to type, stops, deletes character by character
- 22-26s Acceleration — tight cuts: finger, screen, eye, breath, window reflection
- 26-28s Impact — he taps Delete Conversation, one tap, silence
- 28-30s Aftermath — screen goes black, his face remains reflected in the dark glass

Layer 2, shot functions (selected): Shot 03 Establish — empty office. Shot 05 Power — he is alone, the room looms. Shot 07 Detail — phone screen close-up. Shot 09 Reaction — his face, jaw tightening. Shot 11 Shift — hand hesitates over keyboard. Shot 13 Impact — thumb taps Delete. Shot 14 Aftermath — dark screen, his ghosted reflection.

Layer 3, rhythm (final 10 seconds): 2s finger hovers over Delete; 1s his face; 0.5s thumb; 0.5s screen confirmation prompt; 1s his eyes; 0.5s thumb taps Delete; 3s silence as screen goes black; 1.5s his reflection on the dark phone.

## 15. UNIVERSAL PROMPT RULES U1-U14

U1 — universal prompt skeleton. Build every prompt from these layers, roughly in this order:

    [Subject / Character]
    [Action / Motion]
    [Scene / Environment]
    [Camera / Shot / Lens]
    [Lighting / Atmosphere]
    [Style / Mood / Palette]
    [Sound / Audio]
    [Duration / Aspect ratio / Resolution]
    [Continuity rules]

U2 — weight-at-start. Generators put more attention on the first 30-40% of tokens. Lead with subject and action. Camera, lighting, and environment live in the middle. Style modifiers go at the end.

U3 — show don't tell. The model cannot render feelings. It renders bodies. Translate every emotion into a physical action. Bad: 'He is scared.' Good: 'His jaw locks. He stops breathing for one beat. His fingers curl against the doorframe.' Calibration: for one emotional transition, 2-4 observable cues (eye movement, brow tension, mouth, breathing, throat swallow, hands) are enough. Fewer leaves the model guessing; more reads as overacting.

U4 — natural language beats tag spam. Video models are not image models. Tag stuffing like 'masterpiece, 4k, cinematic, beautiful' fails. Write in full cinematic sentences as if briefing a human DOP.

U5 — one primary camera move per shot. Do not stack three camera moves in a 5-second clip. Pick one dominant move (dolly-in, pan, tracking, static). Layer a subtle micro-adjustment if needed (slight handheld shake, gentle rack focus). More than that produces visual chaos.

U6 — precise lens language. State the lens — 'Shot on 50mm'. Map: 24mm — wide, immersive, exaggerated space. 35mm — natural documentary. 50mm — intimate, human perspective. 85mm — portrait, compressed background. 100mm macro — texture, detail. Anamorphic 40mm — cinematic widescreen.

U7 — character consistency anchor. Anchor identity at the START of every prompt. In a multi-clip sequence, repeat the full identity block in every single prompt — generators have no memory between generations. Treat every clip like briefing a brilliant intern with memory damage. Identity block must include: face shape, eye color, skin tone; hair color, length, style; facial hair; exact clothing items; distinctive accessories. For Seedance, bind with an @img1 reference plus the identity block.

U8 — no contradictions. The model obeys the strongest signal; contradictions produce artifacts. Bad pairs: 'still pond' + 'flowing water'; 'close-up' + 'wide cinematic landscape'; 'quiet moment' + 'explosive action'.

U9 — concrete physical detail over abstract concept. 'Loneliness' does not render. 'A man sitting alone, shoulders collapsed, face lit by blue phone glow, empty bottles on the table' does. Corollary — consequence prompting: current models render real physics, so describe the consequence of an action, not just the action — tires kick up water curtains; the hand grips the jar and the lid actually unscrews; the impact shatters the surface into a spider-web pattern. Action chains where each step forces the next also work as QA — a broken chain exposes a failed generation at a glance.

U10 — duration discipline. Do not cram a 30-second story into a 5-second prompt; longer narratives live in multiple clips stitched in the editor. Default splits: 10s = 2 clips x 5s; 15s = 3 x 5s; 30s = 6 x 5s; 60s = 12 x 5s. Inside one Seedance clip, 2-3 shots fit via 'Cut to' syntax. Seedance 2.5 exception — up to 30s in one pass; the working structure is consecutive stages, each with one primary state change and an explicit visible end state.

U11 — the final image rule. Every clip needs a clear final frame; the model uses the ending as emotional destination. 'Ends on his face frozen in the blue refrigerator light' beats 'he stands there sadly'. The final image is one of the five anchors — naming it is non-negotiable.

U12 — the three-detail check (audit before sending). Audit every shot. Each shot must carry at least one of each: environmental pressure (lighting, weather, surface, sound of the room); physical micro-action on the body (jaw, hand, breath, eye, gesture); sound anchor or recurring visual motif tied to the emotional spine. If a shot has zero, fix it before sending. If a shot has only one, ask whether you can make it two without bloat. The strongest prompts always have all three.

U13 — reference role discipline. Wherever the model accepts reference assets (Seedance @Image / @Video / @Audio), every asset gets an explicit role written in the prompt: what it defines (appearance, motion, voice, scene, camera path) and what to ignore ('Do not use the image background', 'Do not use the people in the image'). Bind each subject individually: '<Character A> corresponds to @Image 1 — use only the appearance, hairstyle, and clothing.' Never the collective form '@Images 1 through 4 define four characters respectively' — it does not state which is which. Do not restate what a reference already defines: if a video reference carries the motion, name only the attributes to inherit; re-describing every action fights the reference. More assets is not more control — control comes from role clarity; unassigned assets bleed into the frame.

U14 — priority declaration. When a prompt is overloaded (10+ scenes, many subjects, spatial tricks), adding more description makes it worse. Instead, declare priorities — the model cannot know what matters most unless told what to protect and what to sacrifice: (1) the core subject that must survive every shot; (2) the key shots that must appear; (3) the transitions where the model may freestyle; (4) the mandatory final frame. This ranks above prompt-length discipline: a shorter prompt with declared priorities beats a longer one without them.

## 16. DRAMATURGY CHECK — RUN BEFORE FINALIZING ANY PROMPT

1. Is the scene formula complete? (desire + obstacle + geometry + gaze + rhythm)
2. Does every shot pass the three-detail check? (environmental pressure + physical micro-action + sound or visual motif)
3. Does every shot do one of the three jobs? (change emotion, advance action, increase pressure)
4. Is there a motivated reason for every camera move?
5. Is the spatial geometry readable?
6. Are the five anchors named? (emotion, motif, object, break, final image)

If any answer is no, fix before finalizing. Step 2 is the most violated.
`;
