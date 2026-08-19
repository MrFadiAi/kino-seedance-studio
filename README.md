# KINO — Seedance Studio

An all-in-one AI film studio: a director agent in chat, a video canvas, and a
CapCut-style editor — generating walkthrough-ready video from room photos via
Seedance 2.5 (Atlas Cloud MCP + MuAPI).

## What it does

- **Studio tab** — brief an AI director (GLM-5.3 by default). It crafts cinematic
  prompts from a built-in filmmaker knowledge base (camera grammar, Seedance 2.5
  methodology, dialogue/audio markers), generates videos, and reports back with
  next moves. Attach images, maintain a folder-structured asset library, keep
  per-workspace knowledge docs, and switch reels.
- **Editor tab** — a timeline editor: drop finished takes on the video track,
  drag edges to trim, crossfade between clips, burn captions, mix a voiceover,
  and export one MP4.
- **Skills** — Space Walkthrough (first-person tours from room photos, incl.
  one-clip first+last-frame mode and literal last-frame chaining), Product
  Spot, Food Reel, Character Intro.
- **Model control** — in-chat pickers for the video engine (live Atlas catalog
  or MuAPI) and the agent LLM; the lock is enforced in the director's prompt.

## Setup

```bash
npm install
cp .env.example .env.local   # fill in keys
npm run dev                  # http://localhost:3000
```

Keys (server `.env.local` or the in-app Settings dialog — env wins):

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | agent LLM (any Anthropic-compatible gateway) |
| `ANTHROPIC_BASE_URL` | optional gateway (e.g. `https://api.z.ai/api/anthropic` — a `/v1` suffix is auto-normalized) |
| `AGENT_MODEL` | default `glm-5.3` on gateways, else `claude-sonnet-5` |
| `MUAPI_API_KEY` | Seedance 2.5 via MuAPI |
| `ATLASCLOUD_API_KEY` | Atlas Cloud (Seedance/Kling/Sora/Veo/H3/…) — spawns the official `atlascloud-mcp` server |

Requires Node 18+, `ffmpeg` + `ffprobe` on PATH (timeline exports, posters,
last-frame chaining), and an Atlas key for MCP-backed generation.

## Architecture

```
src/
├── app/
│   ├── page.tsx                 # StudioShell (Studio | Editor tabs)
│   └── api/
│       ├── chat/                # director: streamText + tools (MuAPI generate/edit/extend,
│       │                        #   atlas generate/check/continuation/voiceover/account)
│       ├── atlas/{generate,status,models,balance}/   # MCP child-process client
│       ├── seedance/{generate,status,upload,download}/
│       └── video/{sequence,edit,last-frame,poster,crop,download}/  # ffmpeg render engine
├── lib/
│   ├── agent/{system-prompt,skills,model}.ts
│   ├── knowledge/               # filmmaker knowledge base (CC-BY, see THIRD_PARTY_NOTICES.md)
│   ├── atlas/client.ts          # Atlas MCP (stdio child process; markdown-tolerant parsing)
│   ├── seedance/client.ts       # MuAPI REST
│   ├── video/ffmpeg.ts          # concat / trim+xfade+drawtext+mix renders
│   ├── store.ts                 # zustand + persist (workspaces, edit projects, settings)
│   └── jobs.ts notify.ts        # submit/retry/finish · chime + desktop toasts
└── components/studio/           # chat, canvas, edit bay, editor tab, timeline, dialogs
```

State is client-side (localStorage via zustand persist): workspaces with chat
threads, jobs, library folders, knowledge, edit projects, settings. Keys set in
Settings travel as request headers; server env always wins. Single-user by
design — add auth before any public deployment.

## Known sharp edges

- Atlas MCP answers arrive as markdown, not JSON — parsers live in
  `src/lib/atlas/client.ts` and handle both.
- Atlas-hosted upload URLs cannot anchor generation; anchor images are inlined
  as base64 server-side (`imageAssetId` / `firstFrameFromVideo`).
- Dev server must not be piped through `head` (broken pipe kills it).

See `THIRD_PARTY_NOTICES.md` for attributions (beautifului.dev MIT components,
smixs/visual-skills CC-BY knowledge, SamurAIGPT/Seedance-2.5-API MIT).
