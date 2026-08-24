# KINO — Seedance Studio

**An open-source, all-in-one AI film studio.** Brief a director agent in chat, generate cinematic video from your photos with Seedance 2.5 (via Atlas Cloud MCP or MuAPI), then cut, caption, narrate, and export finished MP4s on a CapCut-style timeline — all in one self-hosted app.

![Studio tab](docs/studio-tab.png)
![Editor tab](docs/editor-tab.png)

## What it does

- **Studio tab — an AI director, not a chatbot.** GLM-5.3 (or any Anthropic-compatible model) runs on a filmmaker knowledge base: Seedance 2.5 prompt methodology, camera grammar, dialogue/audio markers, failure-mode fixes. It plans shots, writes production-grade prompts, fires generations, and reports back.
- **Editor tab — a real timeline.** Drop finished takes on the video track, drag clip edges to trim, pick from 11 transitions (crossfade, wipes, slides, circle-open…), burn captions, mix a voiceover, and export one MP4 (ffmpeg render engine: trim → xfade → drawtext → audio mix).
- **Skills.** Space Walkthrough (first-person tours from room photos — including one-clip first+last-frame mode and literal last-frame chaining), Product Spot, Food Reel, Character Intro. Each skill injects a full director's playbook.
- **Agent tools.** Beyond generation: `render_edit` (the agent assembles finished edits itself), `inspect_take` (frame-sampled vision QA with verdicts), `reshoot_matching` (style-locked reshoots via reference frames), `generate_continuation`, `generate_voiceover` (TTS), `atlas_account` (balance).
- **Auto-QA.** Toggle it on and every completed take is automatically vision-inspected; the director reports verdicts and proposes (never auto-fires) corrected reshoots.
- **Full control bar.** Video engine picker with live per-model Atlas pricing, default duration (4–30s), resolution (480p → 4K-ESR), and the agent LLM — every choice enforced in the director's instructions.
- **The rest of the studio.** Folder-structured asset library the agent reads by name/path, workspace knowledge docs, multi-workspace reels, take-ready notifications, live credits display, resizable everything.

## Quick start

```bash
git clone https://github.com/MrFadiAi/kino-seedance-studio.git
cd kino-seedance-studio
npm install
cp .env.example .env.local   # add your keys
npm run dev                  # http://localhost:3000
```

**Prerequisites:** Node 18+, `ffmpeg` + `ffprobe` on PATH (timeline exports, posters, frame extraction).

### Keys

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | Agent LLM — any Anthropic-compatible endpoint |
| `ANTHROPIC_BASE_URL` | Optional gateway (e.g. `https://api.z.ai/api/anthropic`; a `/v1` suffix is auto-normalized) |
| `AGENT_MODEL` | Defaults to `glm-5.3` on gateways, else `claude-sonnet-5` |
| `ATLASCLOUD_API_KEY` | [Atlas Cloud](https://atlascloud.ai) — Seedance/Kling/Sora/Veo/H3/… via the official `atlascloud-mcp` server |
| `MUAPI_API_KEY` | [MuAPI](https://muapi.ai) — Seedance 2.5 direct |

Keys can also be set in the in-app Settings dialog (stored in your browser, sent per request; server env always wins).

## How it works

```
src/
├── app/
│   ├── page.tsx                 StudioShell (Studio | Editor tabs)
│   └── api/
│       ├── chat/                Director: streamText + tools (MuAPI generate/edit/extend,
│       │                        Atlas generate/check/continuation/voiceover/account,
│       │                        render_edit, inspect_take, reshoot_matching)
│       ├── atlas/{generate,status,models,balance}/    MCP client (stdio child process)
│       ├── seedance/{generate,status,upload,download}/
│       └── video/{sequence,edit,last-frame,poster,crop,download,renders}/
│                                ffmpeg render engine + artifact store
├── lib/
│   ├── agent/{system-prompt,skills,model}.ts
│   ├── knowledge/               Filmmaker knowledge base (see THIRD_PARTY_NOTICES.md)
│   ├── atlas/client.ts          Markdown-tolerant MCP parsing, priced catalog
│   ├── seedance/client.ts       MuAPI REST
│   ├── video/ffmpeg.ts          concat / trim+xfade+drawtext+mix / frames / posters
│   └── store.ts jobs.ts notify.ts   zustand+persist · submit/retry/finish · chime+toasts
└── components/studio/           Chat, canvas, edit bay, editor timeline, dialogs
```

State is client-side (localStorage via zustand persist): workspaces, chat threads, jobs, library folders, knowledge, edit projects, settings. Single-user by design — add auth before any public deployment.

### Sharp edges (documented, not hidden)

- Atlas MCP answers arrive as **markdown, not JSON** — parsers in `src/lib/atlas/client.ts` handle both.
- Atlas-hosted upload URLs can't anchor generation; anchor images are **inlined as base64** server-side.
- Signed Atlas CDN URLs expire (~24–48h); downloads/edits **re-poll predictions** for fresh links automatically.
- The dev server must not be piped through `head` (broken pipe kills it).

## Contributing

Issues and PRs welcome. The codebase is TypeScript strict; `npm run typecheck` and `npm run build` must pass.

## License

[MIT](LICENSE) — free for any use. Knowledge modules and vendored components carry their own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):
- Filmmaker knowledge distilled from [smixs/visual-skills](https://github.com/smixs/visual-skills) (CC BY 4.0, Serge Shima)
- [beautifului.dev](https://www.beautifului.dev/) primitives (MIT, © 2026 Shane Levine)
- REST reference: [SamurAIGPT/Seedance-2.5-API](https://github.com/SamurAIGPT/Seedance-2.5-API) (MIT)
