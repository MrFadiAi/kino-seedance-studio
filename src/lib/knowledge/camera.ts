export const CAMERA_KNOWLEDGE = `# Camera, lighting, color, transitions — production vocabulary

Use precise production language. 'Cinematic' is not a direction. '35mm, slow push-in, warm window key from frame-left' is.

## Shot sizes (wide to tight)

- extreme wide shot
- wide shot
- medium wide
- medium shot
- medium close-up
- close-up
- extreme close-up
- macro insert

## Framing and angle variants

- over-the-shoulder
- POV
- profile
- silhouette
- low angle
- high angle
- top-down
- dutch angle
- locked-off frame

## Camera movement vocabulary

- static camera
- slow push-in
- fast push-in
- pull-back
- tracking shot
- lateral tracking
- handheld micro-shake
- whip pan
- snap zoom
- rack focus
- tilt up
- tilt down
- orbit
- gimbal glide
- dolly-in
- dolly-out
- crane shot
- aerial shot
- Hitchcock zoom (dolly-zoom)
- dive (camera plunges downward)
- FPV (drone first-person flight)
- one-take shot
- bullet time
- bounce speed ramp (speed up - slow down - speed up)

Universal rule. Pick one dominant move per 5-second shot. Layer one subtle secondary move at most. The popular techniques (one-take, dolly zoom, FPV, bullet time, bounce speed ramp) still need a subject, a start point and an end point — the name alone is not a direction.

## Lens language — what each focal length renders like

- 24mm — wide, immersive, exaggerated proximity.
- 35mm — natural documentary.
- 50mm — intimate, human perspective.
- 85mm — portrait, compressed background.
- 100mm macro — texture, detail.
- anamorphic 40mm — cinematic widescreen.

Focus and depth descriptors to pair with a focal length:

- shallow depth of field
- deep focus
- compressed telephoto background
- distorted wide-angle proximity

Numeric aperture and focal-length values are allowed, but the intended visible result phrased in words is what actually steers the model.

## Rare cinematography terms — translate or the model guesses

Common terms (the camera movement list above) work by name. For rarer cinematography terms, keep the term AND translate it into observable change, or the model guesses:

Term + target subject + visual change + foreground/background relationship + direction or speed

Worked example:

Rack focus: shift focus smoothly from the leaves in the foreground to the person in the background. The leaves gradually blur while the person's face changes from soft to sharp.

Apply the same pattern to snorricam, contra-zoom variants, tilt-shift, split diopter, and speed ramps with specific curves.

## Light sources

- cold refrigerator light
- harsh overhead kitchen LED
- moonlight through window
- neon sign spill
- phone screen glow
- car headlights
- streetlamp backlight
- fluorescent office light
- practical lamp
- candlelight
- monitor glow
- emergency red light
- sodium vapor street light
- police strobe
- theater house lights
- stage spotlight
- campfire flicker
- sunset through blinds
- under-counter kitchen LED

## Light direction

- top light
- side light
- backlight
- underlight
- frontal soft light
- rim light
- bounce fill
- window key light
- motivated practical (the light source is visible in frame)

## Light quality

- hard shadow
- soft diffused
- low-key lighting
- high contrast
- silhouette
- specular highlights
- volumetric haze
- steam catching backlight
- wet reflections
- desaturated palette
- cold blue-gray grade
- teal shadows
- clean commercial lighting
- gritty naturalistic
- blown-out overexposure
- crushed blacks

## Color discipline

Define the palette with concrete colors. Never write 'cinematic colors.'

Bad. 'cinematic colors.'
Good. 'Cold blue-gray shadows, desaturated skin tones, greenish fridge spill, black negative space, no warm yellow tones.'

If the user bans a color, obey the ban strictly. Repeat the ban in every clip of a multi-clip sequence.

Common palettes:

- Fincher cold — cold blue-gray shadows, desaturated skin, black negative space.
- Deakins natural — warm amber interiors, cool blue exteriors, clean contrast.
- Wong Kar-wai — saturated warm reds, deep greens, hazy practicals.
- Glazer neon — black, one dominant neon hue (magenta or teal), hard edges.
- Commercial creamy — warm creams, soft pastels, clean whites, no harsh blacks.
- Safdie chaotic — mixed sources, overlapping color temperatures, urban neon spill.

## Transitions — full vocabulary (Seedance 2.5 honors these explicitly)

- natural cut — plain edit point, model picks the framing change
- fade in / fade out — to or from black
- dissolve — cross-fade, 1-2 seconds of overlap
- white flash / black flash — one-frame blast, impact punctuation
- wipe — new frame pushes the old one off
- occlusion mask — a foreground object covers the lens, the new scene is revealed behind it
- match cut — similar shape or motion bridges two scenes (moon to latte)
- action cut / whip pan — cut hidden inside fast motion with motion blur
- motion relay — subject exits frame A mid-move and lands in frame B continuing it
- zoom-through — camera dives through a pupil, keyhole or window into the next scene
- ink-wash dissolve — stylized bleed, common in guofeng / animation work

Rules of use. Name the transition and the exact moment it fires. One transition type per cut. When the choice is open, delegate: 'choose the most suitable from [natural cut / occlusion mask / match cut] for the style of this film.'

## Seedance transition formula

cut = [transition type] + [basic constraints] + [cut logic]

- Always attach the incantation: 'prohibit rigid cutting, prohibit objects appearing out of thin air' — it is the official anti-jump-cut clause, repeated in every transition template.
- Transitions can be delegated: 'From [natural cut / occlusion mask / ink-wash / match cut], choose the one that best fits the style of this film.'
- Order-gate effects that must not fire early: 'The ink-wash effect must only appear AFTER 25 seconds, triggered by the 'click' sound — absolutely no premature appearance.'`;
