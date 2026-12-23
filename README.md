# KINO — Seedance Studio

**Bring rental listings and hotel rooms alive.** KINO is an open-source, self-hosted AI director: drop in room photos, and it plans a costed multi-room video tour, fires the takes through Atlas Cloud video models, stitches a finished MP4 — and can sculpt a stylized, interactive 3D floorplan of the same property.

![Studio — empty canvas with the List-a-property entry](docs/screenshots/studio-home.png)
![3D floorplan — sculta-sculpted dollhouse with room hotspots](docs/screenshots/floorplan-3d.png)

## How a property becomes a tour

A workspace is one property, and the flow runs top to bottom:

1. **Ingest.** "List a property" on the empty canvas takes N photos at once. Each photo becomes a room card with a chip-selector type (living / bedroom / kitchen / bath / dining / hallway / exterior / other), pre-guessed from the filename. One draft room per photo — re-uploads dedupe against existing rooms, and same-room shots can be merged later.
2. **Plan.** With the Rental Tour skill active, the director calls `plan_tour` and an interactive TourCard renders in chat: the ordered shot list (walkthrough / reveal / detail / exterior-establishing), duration and model per shot, and a per-shot cost estimate with a total.
3. **Approve.** The director never fires tour generations itself. You read the quote, then press **Generate all**. A pre-flight guard compares the estimate against your live Atlas balance and blocks an unaffordable tour up front instead of dying mid-queue.
4. **Render.** Shots queue sequentially — one Atlas generation in flight at a time — and land as normal takes with live cost and render time. Reload the page mid-tour and the queue resumes where it left off.
5. **Assemble & export.** The tour assembly panel, opened from the canvas, keeps the plan order, lets you reorder takes, and exports one MP4 — optionally with a branded title card.
6. **Add the 3D floorplan.** The director authors a Sculta-Pipe script and assigns every room a layout in meters. The server sanitizes the script and runs the sculta CLI as a subprocess; the browser renders the dollhouse GLB with orbit, zoom, and per-room hotspots. On phones, a tappable grid of the sculpted renders replaces the 3D view.

Narration (TTS voiceover) and auto-QA plug into tours unchanged — the skills tell the director to offer both once the takes land.

## Director skills

Each skill injects a full director's playbook into the system prompt:

| Skill | What it does |
|---|---|
| Property & Hotel Tours | the per-room prompt law — photoreal first-person Steadicam walkthroughs that stay faithful to the real listing photos |
| Rental Tour | orchestrator — inventories the rooms, plans and costs the tour, hands you the card to fire |
| Listing Teaser | 15–25s social cut of a finished tour: hook → hero rooms → best frame (9:16 variant) |
| Multi-Room Continuous Walk | one continuous camera walk across rooms via literal frame chaining |
| Floorplan 3D | authors the sculta script, places rooms in meters, narrates the viewer |

Product Spot, Food Reel, and Character Intro round out the pack for non-property work.

## A catalog that ranks itself

The searchable model picker covers the entire live Atlas Cloud catalog — Seedance, Kling, Wan, Veo, Hailuo, PixVerse, and more, with per-request pricing on every row. A version-aware ranker parses each model id into family → version → variant and sorts on that, with no hardcoded model ids: when a provider ships a new flagship, it floats to the top with zero code changes. **Auto** resolves at runtime to the newest flagship image-to-video model of the leading family.

![Model picker — searchable, version-ranked, live prices](docs/screenshots/model-picker.png)

## The rest of the studio

- **Editor tab** — a real timeline: drag clip edges to trim, ten xfade transitions plus hard cuts, burned captions, voiceover/music mix, MP4 export.
- **Auto-QA** — toggle it on and every completed take is vision-inspected; the director reports verdicts and proposes (never auto-fires) corrected reshoots.
- **Agent tools** — `render_edit` (the agent assembles finished edits itself), `inspect_take`, `reshoot_matching`, `generate_continuation`, `generate_voiceover`, `plan_tour`, Atlas balance.
- Workspace knowledge docs, multi-workspace reels, take-ready notifications, live credits display, resizable everything.

![Editor — timeline with clip, inspector, export](docs/screenshots/editor-timeline.png)

## Quick start

```bash
git clone https://github.com/MrFadiAi/kino-seedance-studio.git
cd kino-seedance-studio
npm install
cp .env.example .env.local   # add your keys
npm run dev                  # http://localhost:3000
```

**Prerequisites:** Node.js 20.9+ (Next.js 16 requirement), `ffmpeg` + `ffprobe` on PATH (tour export, posters, frame extraction, title cards).

### Keys

| Variable | Purpose |
|---|---|
| `ATLASCLOUD_API_KEY` | [Atlas Cloud](https://atlascloud.ai) — video generation, the live model catalog, quotes and balance. Not yet in `.env.example` — add the line. |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | Agent LLM — any Anthropic-compatible endpoint |
| `ANTHROPIC_BASE_URL` | Optional gateway (e.g. `https://api.z.ai/api/anthropic`; a `/v1` suffix is auto-normalized) |
| `AGENT_MODEL` | Defaults to `glm-5.3` on gateways, else `claude-sonnet-5` |
| `MUAPI_API_KEY` | Optional [MuAPI](https://muapi.ai) — Seedance 2.5 direct fallback route |

Keys can also be set in the in-app Settings dialog (stored in your browser, sent per request; server env always wins).

### Evaluate with zero credits: Dry-run mode

Settings → **Dry-run mode**. Generation requests go through full validation, but nothing spawns and nothing bills: takes complete locally from a committed fixture MP4 at $0.00 each, and the client marks every request with an `x-kino-dry-run` header. Flip it off when you're ready to spend real credits.

## Testing

The test suite can never move your balance — it is built on the dry-run seam.

```bash
npm run typecheck         # tsc --noEmit
npx vitest run            # unit tests
npx playwright test       # E2E against the dev server on :3000
```

- **Unit (vitest):** catalog-ranker goldens, sculta script sanitizer invariants, retry-clone field clearing, dry-run id codec, filename→room heuristics.
- **E2E (Playwright):** photo ingest → room labeling; seeded tour → Generate all → every shot completes; tour MP4 export; live catalog with resolved Auto. Specs seed `localStorage` directly, so the agent LLM is never in the loop.
- **The no-billing guarantee:** the suite enables dry-run at the store level and installs two guard rails — one aborts any browser request to `api.atlascloud.ai`, the other aborts any `/api/atlas/generate` POST without the dry-run header. A billed attempt fails the test loudly.

## Architecture

```
src/
├── app/
│   ├── page.tsx                     StudioShell (Studio | Editor tabs)
│   └── api/
│       ├── chat/                    director agent: streamText + tools
│       │                            (plan_tour, render_edit, inspect_take,
│       │                            reshoot_matching, generate_continuation, …)
│       ├── atlas/{generate,status,models,quote,balance}/   Atlas Cloud client,
│       │                            priced catalog, dry-run seam
│       ├── seedance/{generate,status,upload,download}/     MuAPI fallback route
│       ├── sculpt/{,asset}/         sculta subprocess: sanitize → eval → artifacts
│       ├── video/{sequence,edit,last-frame,poster,crop,stream,download}/
│       │                            ffmpeg render engine + artifact store
│       └── health/                  readiness incl. sculta CLI check
├── lib/
│   ├── agent/{system-prompt,skills}.ts + agent/tools/planTour.ts
│   │                                director brain, skill playbooks, tour planner
│   ├── atlas/catalog.ts             version-aware ranker (no hardcoded model ids)
│   ├── ingest/rooms.ts              filename → room heuristics
│   ├── tour/queue.ts                sequential, reload-resume generation queue
│   ├── sculta/{client,script,store}.ts   subprocess client · sanitizer · artifacts
│   ├── knowledge/                   filmmaker knowledge base (see THIRD_PARTY_NOTICES.md)
│   ├── video/ffmpeg.ts              trim / xfade / drawtext / audio mix / title cards
│   └── store.ts jobs.ts notify.ts   zustand+persist · submit/retry/finish · chime+toasts
├── components/
│   ├── studio/                      chat, canvas, property intake, editor bay, dialogs
│   ├── tour/                        TourCard (costed plan) · TourPanel (assembly + export)
│   └── three/PropertyViewer.tsx     three.js floorplan viewer (lazy-loaded)
└── tests/{unit,e2e}/                vitest + Playwright (dry-run only)
```

### The ranker has no model ids in it

`src/lib/atlas/catalog.ts` parses ids (`bytedance/seedance-2.6/image-to-video` → family *seedance*, version *2.6*, i2v mode) and ranks family band → version descending → variant tier → mode. Unknown families fall into a catch-all band and still sort by parsed version, so catalog drift can't break the picker or "Auto".

### sculta is an external GPL process, never a dependency

The 3D builder shells out to [sculta](https://github.com/wrong-nebula/sculta) (`npx -y sculta-3d`) with fixed argv and a sanitized temp-file script. No GPL code is imported, vendored, or added to `package.json` — it is invoked like any build tool. Generated GLB/PNG artifacts land in the gitignored `sculpt-data/` directory and stream from `/api/sculpt/asset`.

### The tour queue owns no shadow truth

Shot status derives from the store's `VideoJob`s, so polling, posters, notifications, per-take cost capture, and retry all work unchanged. On load, any tour with an in-flight job re-registers its run; the pump fires the next planned shot only when nothing else is in flight — that's the whole resume story.

### Design system

A warm film-lab darkroom: CSS variables in `globals.css` (ink blacks anchored on `#0a0908`, safelight-amber accents) drive both Tailwind utilities and semantic component classes, so the whole surface restyles from one palette.

### State

Client-side only (localStorage via zustand persist): workspaces, rooms, tour plans, 3D models (ids/urls/scripts only), chat threads, jobs, library, edit projects, settings. Single-user by design — add auth before any public deployment.

## Honest limitations

- **Sequential queue wall-clock.** One generation in flight keeps spend predictable, but a 6-room tour at 1–3 min/shot runs 6–18 minutes. The TourCard shows live per-shot progress throughout.
- **The 3D floorplan is stylized, not photoreal.** sculta builds a dollhouse model from director-estimated layouts in meters — an illustrative floorplan, not a survey.
- **One tour plan per workspace** (v1). Regenerating replaces the current plan.
- **Single-user, no auth.** A local studio tool — don't deploy it publicly as-is.
- **Known sharp edges, documented:** Atlas MCP answers arrive as markdown (parsers handle both shapes); anchor images inline as base64 server-side; signed Atlas CDN URLs expire, so downloads re-poll predictions for fresh links automatically.

## Contributing

Issues and PRs welcome. The codebase is TypeScript strict; `npm run typecheck`, `npm run build`, and the vitest + Playwright suites must pass.

## License

[MIT](LICENSE) — free for any use. Third-party material carries its own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):
- Filmmaker knowledge distilled from [smixs/visual-skills](https://github.com/smixs/visual-skills) (CC BY 4.0, Serge Shima)
- [beautifului.dev](https://www.beautifului.dev/) primitives (MIT, © 2026 Shane Levine)
- REST reference: [SamurAIGPT/Seedance-2.5-API](https://github.com/SamurAIGPT/Seedance-2.5-API) (MIT)
- [three.js](https://github.com/mrdoob/three.js) + `@types/three` (MIT) — the 3D floorplan viewer
- [sculta](https://github.com/wrong-nebula/sculta) (GPL-3.0) — invoked as an external CLI at runtime, never distributed or linked
