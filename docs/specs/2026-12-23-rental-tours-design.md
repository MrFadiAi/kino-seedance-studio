# KINO Rental Tours — Design & Build Spec (2026-12-23)

Author: F1 (spec). Audience: implementation agents F2–F10 + UI designers.
Pivot: KINO becomes the fastest way to bring hotel rooms / rental homes / apartments alive — room photos in, an AI-directed multi-room video tour out, plus an optional stylized interactive 3D floorplan.

**Locked decisions (do not relitigate):**
1. Photoreal walkthroughs stay on the existing photo→AI-video path: Atlas MCP (`src/lib/atlas/client.ts`), jobs (`src/lib/types.ts:85`), polling (`src/hooks/useJobPolling.ts`).
2. 3D = **sculta** (github.com/wrong-nebula/sculta), pure-Rust CLI invoked as a **subprocess** via `npx -y sculta-3d` (GPL-3.0 stays out of this MIT app; never import an npm sculta lib in-process). Director LLM writes the Sculta-Pipe script → `eval --out room.glb --render preview.png` → GLB+PNG artifacts → **browser** renders the interactive viewer (no sculta animation). Ashen-engine was evaluated and REJECTED (Windows desktop sample-scene tool, not server-embeddable) — future alternative only.
3. Atlas balance is **$1.20**: E2E is 100% dry-run — validate up to the Atlas submit boundary with mocked completions. Zero billed generations, ever.
4. Fold in known fixes: poster backfill, `renderMs===0` falsy edge, `durationSec` not cleared in retry clone, stale Sora mentions, hardcoded catalog ranking → generic version-aware ranker + dynamic "Auto".

---

## A. Product UX end-to-end

A workspace = one property. Flow, mapped to existing UI:

1. **Property setup / multi-photo ingest** — the empty-canvas state (`CanvasArea.tsx:67-88`) gains a "List a property" entry: drop N photos at once → each becomes a `MediaAsset` (existing pipeline) AND a draft **Room** card. Per-photo room-type label (living / bedroom / kitchen / bath / dining / hallway / exterior / other) is a chip selector with a filename-derived default guess (`src/lib/ingest/rooms.ts`). One room type per photo; multiple photos of the same room are merged into one Room (anchor = first photo).
2. **Director tour plan** — with the `rental-tour` skill active, the producer says "plan the tour". The director calls the new `plan_tour` tool → an interactive **TourCard** renders in chat (replacing a wall of prose). The card shows the ordered shot list: per-room walkthrough prompt, shot type, duration, model, per-shot estimated cost, total estimate.
3. **Generate-all queue** — one button on the TourCard fires the sequential queue (§F). Shots land as normal `VideoJob`s on the canvas (existing `VideoCard`s, existing polling) with live cost (`costUsd`) and render time. Per-take Retry stays as-is (`ToolCard.tsx:189-197`).
4. **Tour assembly** — a **TourPanel** (SequencePanel's tour-aware sibling) pre-loads the plan order, allows drag/up-down reorder (reuse `SequencePanel.tsx:38-46` move pattern), marks which takes belong to the tour, and offers **Export tour** (§G).
5. **Export** — single MP4 download, title card optional (§G).
6. **3D floorplan mode** — canvas mode switch: 2D grid of sculta preview renders, click → interactive viewer (§D/§E). Producer-facing copy: "stylized dollhouse floorplan — AI-generated, not a survey".

Narration (existing `generate_voiceover`, chat route:681) and auto-QA (`inspect_take`) plug into tours unchanged — the rental-tour skill tells the director to offer both.

## B. Data model (additive to `src/lib/types.ts`, migration-safe)

```ts
export type RoomType = "living"|"bedroom"|"kitchen"|"bath"|"dining"|"hallway"|"exterior"|"other";
export interface Room {
  id: string; label: string; type: RoomType;
  photoAssetIds: string[];        // MediaAsset ids (references only — no data URLs)
  anchorAssetId?: string;         // driving image for the room's shot
  dimensions?: { widthM: number; depthM: number; wallHeightM?: number };
  layout?: { x: number; z: number; w: number; d: number }; // floorplan meters (director-assigned)
  notes?: string;
}
export type ShotType = "walkthrough"|"reveal"|"detail"|"exterior-establishing";
export type TourShotStatus = "planned"|"submitting"|"queued"|"rendering"|"completed"|"failed"|"skipped";
export interface TourShot {
  id: string; roomId: string; order: number;
  shotType: ShotType; prompt: string;
  durationSec: number; atlasModel: string; resolution: string;
  jobId?: string;                 // links to the VideoJob once queued
  status: TourShotStatus; costUsd?: number; renderMs?: number; error?: string;
}
export interface TourPlan {
  id: string; title: string;
  style: "real-estate"|"luxury"|"airbnb-cozy";
  shots: TourShot[]; createdAt: number; updatedAt: number;
}
export interface PropertyModel3d {
  id: string; glbUrl: string; renders: string[]; script: string; log?: string;
  hotspots: { id: string; label: string; position: [number, number, number] }[];
  style: string; durationMs?: number; createdAt: number;
}
```

`Workspace` (types.ts:155) gains `rooms: Room[]`, `tour: TourPlan | null`, `model3d: PropertyModel3d | null`. One active plan per workspace (v1); regenerate replaces `tour`.

**Store migration** (`src/lib/store.ts`): `freshWorkspace()` seeds the three fields; the persist `merge()` (store.ts:602-636) backfills `rooms: w.rooms ?? []`, `tour: w.tour ?? null`, `model3d: w.model3d ?? null` exactly like the existing `folders`/`editProject` backfills — old persisted `kino-studio-v1` state loads unchanged, no version bump needed (additive optional-ish fields normalized on merge). All three persist via `partialize` (they hold only ids/urls/scripts — no quota risk). `StudioSettings` gains `dryRun: boolean` (default false, §F). New store actions (F7): `setRooms`/`updateRoom`/`removeRoom`, `setTour`/`updateTourShot`, `setModel3d`; `startTourQueue(tourId)`/`retryTourShot(shotId)` live in the queue module, not the store. Extend the `__kino` debug bridge (store.ts:654-662) with `seedRooms(...)`/`seedTour(...)` for E2E.

## C. Director brain

**Skills** (`src/lib/agent/skills.ts`) — keep id `walkthrough` (persisted `activeSkillId` must not break), rename to "Property & Hotel Tours"; its playbook (skills.ts:15-43) is the per-room prompt law and stays authoritative. Add four:

- `rental-tour` — the orchestrator. Workflow: (1) inventory `rooms[]` from the workspace manifest (new `## Rooms` section in the system prompt); fill gaps by asking AT MOST one question, else decide; (2) call `plan_tour` with room order (entry/living first, best view or exterior last), per-room `shotType` + `durationSec` (default 6s, exterior establishing 4s) + style; (3) DO NOT fire generations yourself — present the TourCard and tell the producer to hit "Generate all" (no surprise billing on a $1.20 balance); (4) after takes land, offer inspect_take QA, voiceover, and export.
- `listing-teaser` — 15–25s social cut from an existing tour: exterior establishing → 2–3 hero rooms → one detail beat → end on the best frame; 9:16 variant; ends with an explicit visible end state.
- `multi-room` — literal-continuation chains using the existing `generate_continuation` tool (chat route:637): last frame of room N = first frame of room N+1; use when producer wants one continuous walk instead of cuts.
- `floorplan-3d` — author the Sculta-Pipe script (§D), assign `rooms[].layout` (adjacency-consistent, walls shared, meters), call the sculpt flow, then narrate the viewer. Playbook contains the primitive vocabulary + bevel/mat rules + "stylized dollhouse, never photoreal" law.

**System-prompt defaults** (`src/lib/agent/system-prompt.ts`): new `## ROOMS (PROPERTY)` section listing rooms (id, label, type, photo count, anchor `[asset:ID]`) + active tour summary, so the director plans from state, not chat archaeology. Add property law: photos are the listing master — never invent/remove furniture, people, or windows; Steadicam-only; silent by default; consistent walking pace across rooms for clean cuts. Replace the stale Sora mention at system-prompt.ts:55 (`Kling, Sora, Veo, …` → drop Sora). When the producer's model is Auto, inject: "Auto resolves to `<resolvedAuto.id>` (version-ranked, §H) — use it for image-anchored property work."

**`plan_tour` tool** — implemented in `src/lib/agent/tools/planTour.ts`, registered in the chat route tools object (chat route:205). Input: `{ title?, style?, shots: [{ roomId, shotType?, durationSec?, model?, note? }] }` (rooms come from the request manifest, not the LLM). The server resolves each room (404-unknown-room → `ok:false`), builds per-shot prompts by instantiating the WALKTHROUGH template with the room's anchor photo + furniture notes, estimates cost via free `atlasQuote` (client.ts:352), and returns the TourCard contract:

```ts
{ ok: true, kind: "tour", tourId, title, style,
  shots: [{ shotId, order, roomId, roomLabel, roomType, shotType,
            durationSec, atlasModel, resolution, prompt, estUsd? }],
  totalEstUsd? }
```

Chat request body gains `rooms` + `tour` in `bodySchema` (chat route:57-80), mirroring `assets`/`jobs`. UI contract: tool-part `tool-plan_tour` with `output.kind === "tour"`; `ToolCard` gains a `VERBS` entry ("Plan tour") and renders `TourCard` (F6 component) instead of the generic row for this kind — generate-all dispatches `startTourQueue`, per-shot row shows live status by watching `shot.jobId` in the store.

## D. sculta service contract

**Module `src/lib/sculta/`** (all `server-only`):

- `client.ts` — `ensureSculta(): Promise<string>` runs `npx -y sculta-3d --version` (60s timeout; Windows: `npx.cmd`, precedent atlas client.ts:63), caches the result for the process lifetime, returns the version string; non-zero exit → `ScultaError(503, "sculta CLI not available — run npx -y sculta-3d --version to install")`. `evalScript(script, dir)` writes `plan.pipe` into a fresh `os.tmpdir()/kino-sculta/<id>/` and runs `npx -y sculta-3d eval plan.pipe --out room.glb --render preview.png` (exact flag spellings pinned by F3 from the sculta README before merging; 120s timeout, stdout+stderr captured as `log`, temp dir removed in `finally`).
- `script.ts` — `sanitizeScript(s)`: ≤ 40 KB, printable ASCII + newlines only, no `--` sequences at line starts (flag injection), single root block. Invariants, not grammar: the Sculta-Pipe grammar itself is sculta's and lives in the floorplan-3d skill.
- `store.ts` — artifacts saved to `<cwd>/sculpt-data/<model3dId>/{room.glb, preview-0.png, plan.pipe}` (same pattern as `saveRender`, ffmpeg.ts:292-300). NOT `public/`: Next only guarantees build-time public assets in production deployments, and this keeps generated GLBs out of git. `.gitignore` gains `sculpt-data/`.

**Route `POST /api/sculpt`** (`export const dynamic = "force-dynamic"; export const maxDuration = 300`, following atlas/generate/route.ts:7-8):

```ts
// request  (zod)
{ style: "stylized"|"architectural"|"cozy",
  rooms: [{ id, label, type,
            layout: { x, z, w, d },          // meters, director-assigned adjacency
            dimensions?: { wallHeightM? },
            doors?: [{ side: "n"|"s"|"e"|"w", pos: number }],
            windows?: [{ side, pos, w }] }], // ≥1 room, ≤16
  script: string,                            // Sculta-Pipe authored by the director LLM
  notes?: string }
// 200 response
{ model3dId, glbUrl: "/api/sculpt/asset?file=<id>/room.glb",
  renders: ["/api/sculpt/asset?file=<id>/preview-0.png"],
  hotspots: [{ id, label, position: [x, wallHeight/2, z] }],  // room centers, meters, y-up
  script, log, durationMs }
```

`GET /api/sculpt/asset?file=<id>/<name>` streams from sculpt-data with `Content-Type: model/gltf-binary | image/png`, `Cache-Control: immutable`, path regex `^[\w-]+/(room\.glb|preview-\d+\.png)$` (no traversal). Error mapping: no CLI → 503; timeout → 504; bad script (sanitize fail) → 400 with the offending line; sculta eval failure → 502 with stderr tail (≤300 chars). The server never executes shell on producer input — script goes through a temp file, invocation is fixed-argv `execFile`.

**Install verification**: `ensureSculta()` is called by `/api/sculpt` and by an optional `sculta?: boolean` field added to `/api/health` + `HealthReport` (types.ts:194) — additive, absent until F3 lands.

## E. 3D viewer

**Library: three.js** (dynamic-imported), not `<model-viewer>`. Rationale: phase 2 records a camera-path walkthrough as a WebM via `MediaRecorder`, which needs first-class access to the render canvas + camera (`renderer.domElement.captureStream()`) — model-viewer hides both in shadow DOM and recording it is hacky; hotspot projection and camera keyframes (Catmull-Rom through room centers) are native three.js. Revisit model-viewer only if iOS AR Quick Look becomes a requirement. Ashen-engine remains the rejected photoreal alternative.

Component `src/components/three/PropertyViewer.tsx` — client-only, loaded via `next/dynamic` with `ssr: false` from the floorplan mode (keeps ~150 KB gz three.js out of the initial bundle):

```ts
interface PropertyViewerProps {
  glbUrl: string;
  autoRotate?: boolean;                     // default true; stops on first pointer-down
  hotspots?: { id: string; label: string; position: [number,number,number] }[];
  onHotspotClick?: (id: string) => void;
}
```

Behavior: OrbitControls (damped, min/max polar + distance clamps for a dollhouse feel); hotspots rendered as HTML buttons projected every frame via `Vector3.project(camera)` → screen coords, occluded (hidden) when behind the model raycast; GLB loaded with GLTFLoader (`three/addons`), centered + normalized scale; explicit `<canvas>` sized to container. **Mobile fallback** (`matchMedia("(pointer: coarse)")` or width < 768): render the sculta preview PNGs as a tappable grid (the studio's native rendering) with a "interactive 3D needs a larger screen" note — same pattern as the existing image-grid canvas.

## F. Generation queue + dry-run mock seam

**Queue** — `src/lib/tour/queue.ts` (client): sequential, one Atlas generation in flight at a time (predictable cost burn + wall-clock). State machine per shot mirrors its `VideoJob`: planned → submitting → queued/rendering → completed/failed, derived from the store — the queue owns no shadow truth, so a reload mid-tour resumes correctly (on mount: shots with live jobs are watched; the next planned shot fires when none is in flight). Each shot submits a normal Atlas job (`addJob` → `POST /api/atlas/generate` with the room anchor), so polling, posters, notifications, cost capture, retry (`retryJob`, jobs.ts:40) all work unchanged; on terminal status the queue copies `costUsd`/`renderMs` into the `TourShot` and advances. `retryTourShot` clones via `submitLike` and re-links `jobId`.

**Pre-flight cost guard (balance is $1.20):** before the first shot, sum per-shot `atlasQuote` estimates (free, client.ts:352) and compare with `atlasBalance` (free, client.ts:422). Estimate > available → block the queue with a "top up your Atlas balance" chip instead of dying mid-tour. Surfaces the same numbers on the TourCard.

**Route extension** — `/api/atlas/generate` body gains `imageUrl?: z.httpUrl()` (atlas/generate/route.ts:10-19): when `params.image` is undefined, the route fetches the hosted image (same staging as `firstFrameFromVideo`, route.ts:43-46) and inlines base64 — keeps 15 MB payloads off the client→server hop and reuses the validated upload path.

**Dry-run seam (the E2E contract):**
1. `POST /api/atlas/generate` honors header `x-kino-dry-run: "1"`: full zod validation + imageUrl resolution are exercised, but `atlasGenerateVideo` is skipped; response `{ requestId: "dryrun-<submitMs-base36>", provider: "atlas", dryRun: true }`. No MCP spawn, no billing.
2. `GET /api/atlas/status?requestId=dryrun-*` (atlas/status/route.ts): stateless mock — decode submit time from the id; `< 3s` old → `{ status: "rendering" }`, else `{ status: "completed", videoUrl: "/fixtures/dryrun-take.mp4", costUsd: 0 }` (one queued→rendering→completed cycle through the real polling path). Fixture: ~200 KB H.264 MP4 committed at `public/fixtures/dryrun-take.mp4`; relative URL plays natively (`playableMediaUrl` utils.ts:71 passes same-origin paths through). Poster backfill will 400 on the relative URL (poster route requires `z.httpUrl()`, poster route:7) → job gets `posterFailed: true` — deterministic, accepted, E2E does not assert posters.
3. Client sends the header only when `settings.dryRun` is on (`settingsHeaders`, store.ts:665, gains the header) — real use is untouched; the toggle lives in SettingsDialog (designer-owned) as "Dry-run mode (no billed generations)".

**Known fixes folded in (F7):**
- `durationSec` cleared in the retry clone — `submitLike` (jobs.ts:56-75) adds `durationSec: undefined` alongside the other cleared fields (stale duration currently leaks into `render_edit`'s trim math, chat route:266).
- `renderMs===0` falsy edge — polling writes `renderMs: Math.max(1, now - createdAt)` (useJobPolling.ts:184); all consumers use `!== undefined` (VideoCard.tsx:148, EditorDock.tsx:194) and new code must too.
- Poster backfill for old jobs already exists (useJobPolling.ts:50-94) — tour cards must rely on it, never fetch posters themselves.

## G. Export

Extend `POST /api/video/sequence` (video/sequence/route.ts:7-12) additively: optional `titleCard?: { title: string; subtitle?: string; durationSec?: number }` (default 2.5s) and `transition?: "cut"|"fadeblack"`. `concatenate` (ffmpeg.ts:113) gains the title-card param: a `lavfi color + drawtext` clip (1280×720, arialbd staged into the workspace — reuse the font-staging trick, ffmpeg.ts:440-447) prepended to the list. **When a title card is present, always take the normalize+re-encode path** — the stream-copy path (ffmpeg.ts:136-141) requires uniform codecs/dims and the card won't match the takes. Download UX: TourPanel's Export button posts `{urls: tourOrder, title, titleCard, audioUrl?}` and saves the blob (SequencePanel.tsx:68-73 pattern); the director's `render_edit` remains the conversational path.

## H. Catalog intelligence (version-aware ranker)

New pure module `src/lib/atlas/catalog.ts`; `fetchFullVideoCatalog` (client.ts:603) drops the hardcoded `GROUP_RULES` + `familyBoost` tables (client.ts:505-561) for it.

- `parseModel(id)` → `{ family, version: number[], variant }`: lowercase, strip org prefix (`bytedance/`), regex `v?(\d+(?:\.\d+)*)` token → version tuple (`seedance-2.6` → [2,6]; `kling-v4.5-preview` → [4,5], variant `preview`; `veo3.1` → [3,1]). Family via ordered matchers: seedance, kling, wan|happyhorse|happywan (Alibaba), veo|gemini (Google), minimax|hailuo (special version map: `h3`→3.0, `hailuo-2.3`→2.3), grok (xAI), pixverse, meta|muse, magi-2, sonilo, veed, vega, luma, flux|black-forest-labs, ltx, vidu → else `more` (version parsing still applies inside `more`).
- Rank: family rank (Seedance 1 → … → More 14, matching today's group order) → version desc → variant bonus (base 30 > pro 25 > fast 22 > flash 20 > lite/mini 15; `preview`/`developer` −25) → `modeBoost` unchanged (client.ts:563). No model ids hardcoded in the sort — new families/versions float up purely by parsed version, so `seedance-2.6` beats `seedance-2.5` and a brand-new PixVerse v7 sorts above v4 with zero code change.
- `resolvedAuto`: the top-ranked model ending in `/image-to-video` (leading family's newest flagship i2v) — this is what "Auto" means everywhere.
- API change: `GET /api/atlas/models` (atlas/models/route.ts:14-15) returns `{ models, resolvedAuto: AtlasModelInfo | null }`. UI: ModelBar labels the Auto option "Auto · <displayName>". Director: `atlasVideoModels` prompt slice is unchanged; the Auto line comes from §C.

## I. Testing strategy — zero billed generations

- **Gate on every task:** `npx tsc --noEmit --incremental false` (repo has no test runner today; add).
- **Unit (vitest, devDep):** `catalog.ts` goldens (seedance-2.6 > seedance-2.5; kling-v4.5-preview placement; hailuo-2.3; unknown family falls to `more` with version order; `resolvedAuto` is always an i2v id); `sanitizeScript` invariants; store `merge()` migration (persisted pre-pivot fixture → rooms/tour/model3d backfilled); retry clone clears `durationSec`; dry-run id encode/decode.
- **E2E (Playwright, dry-run only):** `playwright.config.ts` webServer `npm run dev` (port 3000). Guard rails: `page.route("**api.atlascloud.ai/**", abort)` + abort on any `/api/atlas/generate` request lacking the dry-run header — a billed attempt fails the test loudly. State seeding via localStorage fixture (`kino-studio-v1` with `settings: { atlasKey: "test-key-123456", dryRun: true }`) + `window.__kino.seedRooms/seedTour` (store.ts:654) — the agent LLM is never in the loop. Specs: `ingest.spec.ts` (drop 3 photos → label rooms → rooms appear), `tour-queue.spec.ts` (seeded tour → Generate All → every shot completes via the dry-run seam, cost chips read $0.00, no real network), `export.spec.ts` (Export tour → download event with .mp4), `catalog.spec.ts` (mock `api.atlascloud.ai/api/v1/models` with a fixture catalog → assert `resolvedAuto` in the API response and the Auto label).
- **Manual smoke (the only paid path, by the human):** one real 2-shot tour at 480p after F7 lands, before F9 freezes.

## J. File-ownership map (disjoint) + implementation order

UI designers own all existing `src/components/studio/*`. Implementation agents own:

| Agent | Files (exclusive) |
|---|---|
| **F2** catalog & skills | `src/lib/atlas/catalog.ts` (new), `src/lib/atlas/client.ts`, `src/app/api/atlas/models/route.ts`, `src/app/api/chat/route.ts`, `src/lib/agent/system-prompt.ts`, `src/lib/agent/skills.ts` |
| **F3** sculta service | `src/lib/sculta/{client,script,store}.ts`, `src/app/api/sculpt/route.ts`, `src/app/api/sculpt/asset/route.ts`, `.gitignore` |
| **F4** 3D viewer | `src/components/three/**`, `package.json` (three + @types/three) |
| **F5** ingestion | `src/lib/ingest/{rooms,upload}.ts`, `src/app/api/seedance/upload/route.ts` |
| **F6** tour planner UI | `src/lib/agent/tools/planTour.ts`, `src/components/tour/{TourCard,TourPanel}.tsx` |
| **F7** data + queue | `src/lib/types.ts`, `src/lib/store.ts`, `src/lib/tour/queue.ts`, `src/lib/jobs.ts`, `src/hooks/useJobPolling.ts`, `src/app/api/atlas/generate/route.ts`, `src/app/api/atlas/status/route.ts` |
| **F8** export | `src/lib/video/ffmpeg.ts`, `src/app/api/video/sequence/route.ts` |
| **F9** QA | `tests/**`, `playwright.config.ts`, `vitest.config.ts`, `public/fixtures/dryrun-take.mp4`, `package.json` devDeps (after F4) |
| **F10** docs | `README.md`, `docs/**` (except this spec), screenshots |

**Recommended order** (each step mergeable green):

1. **F7a** — types + store migration + `__kino` seed bridge (everything imports these types).
2. **F2a** — `catalog.ts` ranker + `/api/atlas/models` `resolvedAuto` + Sora fixes (pure, unblocks F6).
3. **F6** — `plan_tour` tool module + TourCard/TourPanel components (contract in §C/§F).
4. **F2b** — skills pack + system-prompt rooms section + chat-route wiring (rooms/tour in `bodySchema`, register `plan_tour` — the only chat-route edit besides F2a, so chat route stays single-owner).
5. **F7b** — dry-run seam in generate/status routes, queue module, jobs.ts + polling fixes, balance guard.
6. **F3** — sculta module + routes (independent; parallel with 5).
7. **F5** — multi-photo ingest (depends on F7a types).
8. **F4** — viewer (depends on F3's asset URLs; parallel with 5).
9. **F8** — title-card export (depends on F7b's tour ordering only conceptually).
10. **F9** — vitest + Playwright suites + fixture (after 5, 6, 7, 8).
11. **F10** — README/docs (last, documents what exists).

## K. Risks & open questions

- **Sculta-Pipe grammar is external** — F3 must pin exact CLI flags + syntax from the sculta README before merging (§D contract fixes everything except the grammar). If `eval` can't render PNG in one pass, fall back to GLB-only + viewer screenshot button (response shape unchanged, `renders: []`).
- **Subprocess safety** — the script is LLM-authored data; sanitize (§D), fixed argv, temp cwd, hard timeouts. sculta gets no network and no producer secrets.
- **GPL-3.0 isolation** — subprocess-only invocation; no npm sculta import in `dependencies`, ever (license review note for F10's README).
- **`public/` under `next build`** — artifacts live in `sculpt-data/` + asset route (§D) precisely to avoid build-time public asset surprises; the dry-run fixture in `public/fixtures/` IS build-time and committed, so it's safe.
- **Sequential queue wall-clock** — a 6-room tour at ~1–3 min/shot is 6–18 min; the TourCard must show live per-shot progress (it does, via store) and survive reload (§F state machine).
- **Balance depletion mid-tour** — pre-flight guard (§F) covers the start; a mid-queue failure surfaces on the shot card with Retry; balance never silently zero-bills in dry-run.
- **Catalog drift** — families not matching any matcher still sort by parsed version inside "More Models"; a truly unparseable id keeps today's tail order (no regression).
- **npx cold-start on Windows** — first `npx -y sculta-3d` can take ~30–60 s to resolve/download; `ensureSculta()` caches, and the health check surfaces readiness before the producer clicks.

**Truly open (owner decides later, nothing blocks build):** branded end-card on exports (watermark/CTA)? Multiple tours per property (v2)? Phase-2 camera-path WebM recording API for the viewer (noted in §E, specced when scheduled).
