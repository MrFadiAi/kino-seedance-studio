import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  tool,
  type UIMessage,
} from "ai";
import { createAnthropic, anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { nanoid } from "nanoid";
import { generate, MuApiError } from "@/lib/seedance/client";
import { buildSystemPrompt } from "@/lib/agent/system-prompt";
import { agentKey, agentBaseUrl, agentModelId } from "@/lib/agent/model";
import { findSkill } from "@/lib/agent/skills";
import { createPlanTourTool } from "@/lib/agent/tools/planTour";
import {
  extractLastFrame,
  extractFrameSamples,
  renderEdit,
  saveRender,
} from "@/lib/video/ffmpeg";
import { atlasKey, muapiKey } from "@/lib/keys";
import {
  atlasGenerateVideo,
  atlasGetPrediction,
  atlasVideoModels,
  atlasGenerateAudio,
  atlasBalance,
  atlasResolvedAuto,
  AtlasError,
  type AtlasModelInfo,
} from "@/lib/atlas/client";
import { ASPECT_RATIOS, RESOLUTIONS, type RouteKind } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const assetSchema = z.object({
  id: z.string().max(64),
  kind: z.enum(["image", "video", "audio"]),
  name: z.string().max(200),
  url: z.httpUrl().optional(),
  folder: z.string().max(200).optional(),
});

const jobSchema = z.object({
  id: z.string().max(64),
  prompt: z.string().max(20000),
  route: z.string().max(40),
  status: z.string().max(20),
  videoUrl: z.httpUrl().optional(),
  durationSec: z.number().min(0).max(600).optional(),
  requestId: z.string().max(128).optional(),
  provider: z.enum(["muapi", "atlas"]).optional(),
});

// Rooms of the listed property (tour-planning manifest). photoCount +
// anchorAssetId ride along so the system prompt can list them.
const roomSchema = z.object({
  id: z.string().max(64),
  label: z.string().max(200),
  type: z.enum(["living", "bedroom", "kitchen", "bath", "dining", "hallway", "exterior", "other"]),
  photoCount: z.number().int().min(0).max(200).optional(),
  anchorAssetId: z.string().max(64).optional(),
  notes: z.string().max(1000).optional(),
});

// Compact summary of the active tour plan — status visibility only.
const tourSchema = z.object({
  id: z.string().max(64),
  title: z.string().max(200),
  style: z.string().max(40),
  shots: z
    .array(
      z.object({
        id: z.string().max(64),
        roomId: z.string().max(64),
        order: z.number().int().min(0).max(200),
        shotType: z.string().max(40),
        status: z.string().max(20),
        jobId: z.string().max(64).optional(),
      }),
    )
    .max(40),
});

const bodySchema = z.object({
  messages: z
    .array(
      z.custom<UIMessage>(
        (m): m is UIMessage =>
          typeof m === "object" &&
          m !== null &&
          "role" in m &&
          typeof (m as { role?: unknown }).role === "string" &&
          "parts" in m &&
          Array.isArray((m as { parts?: unknown }).parts),
        "Expected a UIMessage with role and parts",
      ),
    )
    .min(1)
    .max(120),
  knowledge: z
    .array(z.object({ name: z.string().max(200), content: z.string().max(200000) }))
    .max(50)
    .optional(),
  assets: z.array(assetSchema).max(120).optional(),
  jobs: z.array(jobSchema).max(80).optional(),
  rooms: z.array(roomSchema).max(40).optional(),
  tour: tourSchema.optional(),
  skill: z.string().max(64).optional(),
});

type AssetMap = Map<string, z.infer<typeof assetSchema>>;

function resolveAssetUrl(assets: AssetMap, id: string, kind: "image" | "video" | "audio"): string | undefined {
  const asset = assets.get(id);
  if (!asset) return undefined;
  if (asset.kind !== kind) return undefined;
  return asset.url;
}

function toolError(err: unknown): { ok: false; error: string } {
  if (err instanceof MuApiError) return { ok: false, error: err.message };
  return {
    ok: false,
    error: err instanceof Error ? err.message : "Unknown generation error.",
  };
}

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid chat request.", detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { messages, knowledge, assets: assetList, jobs, rooms, tour, skill } = parsed.data;
  const assetMap: AssetMap = new Map((assetList ?? []).map((a) => [a.id, a]));
  const jobMap = new Map((jobs ?? []).map((j) => [j.id, j]));

  const anthropicKey = agentKey(req);
  const muapi = muapiKey(req);
  if (!anthropicKey) {
    return Response.json(
      {
        error:
          "No agent LLM key. Set ANTHROPIC_API_KEY in .env.local, or add one in the app's Settings.",
      },
      { status: 503 },
    );
  }

  const atlas = atlasKey(req);
  const videoAudio = req.headers.get("x-kino-video-audio") === "true";
  let atlasModels: AtlasModelInfo[] | undefined;
  let resolvedAuto: AtlasModelInfo | null = null;
  if (atlas) {
    try {
      atlasModels = await Promise.race([
        atlasVideoModels(atlas),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 4000)),
      ]);
    } catch (err) {
      console.warn("[chat] atlas catalog unavailable:", err instanceof Error ? err.message : err);
    }
    // Resolve once per request (cached catalog behind it): what "auto" means
    // for plan_tour shot substitution and the system-prompt Auto line.
    try {
      resolvedAuto = await atlasResolvedAuto(atlas);
    } catch (err) {
      console.warn("[chat] resolvedAuto unavailable:", err instanceof Error ? err.message : err);
    }
  }
  const autoModel = resolvedAuto?.id;

  const system = buildSystemPrompt({
    knowledge: knowledge ?? [],
    assets: (assetList ?? []).map(({ id, kind, name, folder }) => ({
      id,
      kind,
      name,
      folder,
    })),
    jobs: (jobs ?? []).map((j) => ({
      id: j.id,
      prompt: j.prompt,
      route: j.route,
      status: j.status,
      hasVideo: Boolean(j.videoUrl),
    })),
    rooms: (rooms ?? []).map((r) => ({
      id: r.id,
      label: r.label,
      type: r.type,
      photoCount: r.photoCount,
      anchorAssetId: r.anchorAssetId,
      notes: r.notes,
    })),
    tour: tour
      ? {
          id: tour.id,
          title: tour.title,
          style: tour.style,
          shots: tour.shots,
        }
      : undefined,
    atlasModels,
    resolvedAutoId: resolvedAuto?.id ?? undefined,
    videoModelLock:
      req.headers.get("x-kino-video-model")?.trim() || undefined,
    videoDuration: req.headers.get("x-kino-video-duration")?.trim() || undefined,
    videoResolution: req.headers.get("x-kino-video-resolution")?.trim() || undefined,
    videoAudio,
    agentModel: agentModelId(req),
    skillInstructions: findSkill(skill)?.instructions,
  });

  const generateVideoInput = z.object({
    prompt: z.string().min(1).max(20000),
    route: z.enum(["text-to-video", "image-to-video", "first-last-frame", "omni-reference"]),
    title: z.string().max(120).optional(),
    aspectRatio: z.enum(ASPECT_RATIOS as [string, ...string[]]).default("16:9"),
    duration: z.number().int().min(4).max(30).default(5),
    resolution: z.enum(RESOLUTIONS as [string, ...string[]]).default("480p"),
    seed: z.number().int().min(-1).max(4294967295).optional(),
    variant: z.enum(["standard", "intl"]).default("standard"),
    imageAssetId: z.string().optional(),
    firstFrameAssetId: z.string().optional(),
    lastFrameAssetId: z.string().optional(),
    referenceImageAssetIds: z.array(z.string()).max(30).optional(),
    referenceVideoAssetIds: z.array(z.string()).max(10).optional(),
    referenceAudioAssetIds: z.array(z.string()).max(10).optional(),
  });

  const baseURL = agentBaseUrl(req);
  const provider = baseURL
    ? createAnthropic({ apiKey: anthropicKey, baseURL })
    : anthropic;

  const result = streamText({
    model: provider(agentModelId(req)),
    system,
    // GLM via the Anthropic-compatible gateway is an unknown model to the
    // provider registry, which would cap output at 4096 tokens — and as a
    // thinking model its reasoning alone can consume that. Give the plan +
    // multi-shot tool calls room to breathe.
    maxOutputTokens: 16000,
    // ignoreIncompleteToolCalls: a stream aborted mid-tool-execution (stop
    // button, reload, network drop) leaves tool parts without results; sending
    // those to Anthropic would 400 every later turn in this thread.
    messages: await convertToModelMessages(messages, {
      ignoreIncompleteToolCalls: true,
    }),
    stopWhen: isStepCount(6),
    tools: {
      // ── Studio tools: assembled edits, QA, style-matched reshoots ──
      render_edit: tool({
        description:
          "Assemble completed canvas takes into ONE finished edit (trim, transitions, captions, voiceover) and save it as a downloadable MP4. Use whenever the producer asks for a cut, a version, a social edit, or 'put it together'. clips reference canvas takes by videoJobId in order; start/end are optional trim seconds inside each take (omit for full length — you know each take's durationSec). transition: 'cut' or an xfade name (fade, wipeleft, wiperight, slideup, slidedown, circleopen, dissolve, fadeblack, zoomin, smoothleft). texts are burned captions with timeline seconds. audioAssetId picks a workspace voiceover/music asset. Returns a downloadUrl the producer can click.",
        inputSchema: z.object({
          title: z.string().max(80).optional(),
          clips: z
            .array(
              z.object({
                videoJobId: z.string().min(4).max(64),
                start: z.number().min(0).max(600).optional(),
                end: z.number().min(0.2).max(600).optional(),
              }),
            )
            .min(1)
            .max(20),
          transition: z.string().max(30).default("cut"),
          transitionDuration: z.number().min(0.2).max(3).default(0.6),
          audioAssetId: z.string().max(64).optional(),
          audioVolume: z.number().min(0).max(2).default(0.9),
          texts: z
            .array(
              z.object({
                text: z.string().min(1).max(300),
                from: z.number().min(0).max(3600),
                to: z.number().min(0.1).max(3600),
              }),
            )
            .max(20)
            .default([]),
        }),
        execute: async (input) => {
          try {
            const atlas = atlasKey(req);
            const resolved: { videoUrl: string; start: number; end: number }[] = [];
            for (const c of input.clips) {
              const job = jobMap.get(c.videoJobId);
              if (!job) {
                return { ok: false, error: `Take ${c.videoJobId} is not on the canvas.` };
              }
              // Prefer a LIVE prediction re-poll: fixes mid-turn completions
              // (stale manifest) AND expired signed CDN URLs.
              let videoUrl = job.videoUrl;
              if (atlas && job.requestId && job.provider === "atlas") {
                try {
                  const live = await atlasGetPrediction(atlas, job.requestId);
                  if (live.status === "completed" && live.videoUrl) videoUrl = live.videoUrl;
                  if (live.status === "queued" || live.status === "rendering") {
                    return {
                      ok: false,
                      error: `Take ${c.videoJobId} is still rendering on Atlas — assemble again once it lands.`,
                    };
                  }
                } catch {
                  // fall back to the manifest URL
                }
              }
              if (!videoUrl) {
                return { ok: false, error: `Take ${c.videoJobId} has no rendered video yet.` };
              }
              const duration = job.durationSec ?? 6;
              resolved.push({
                videoUrl,
                start: c.start ?? 0,
                end: c.end ?? duration,
              });
            }
            const audioAsset = input.audioAssetId
              ? (assetList ?? []).find((a) => a.id === input.audioAssetId)
              : undefined;
            const { buffer } = await renderEdit({
              clips: resolved,
              transition: input.transition,
              transitionDuration: input.transitionDuration,
              audioUrl: audioAsset?.url,
              audioVolume: input.audioVolume,
              texts: input.texts,
            });
            const id = await saveRender(buffer);
            return {
              ok: true,
              kind: "edit" as const,
              id,
              bytes: buffer.byteLength,
              downloadUrl: `/api/video/renders?id=${id}`,
              title: input.title ?? "assembled edit",
            };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : "Edit render failed.",
            };
          }
        },
      }),
      inspect_take: tool({
        description:
          "QA-check a completed take: samples frames across the video and runs a vision inspection for AI-artifact defects (warped geometry, melted edges, impossible physics, flicker, text artifacts, drifting architecture vs the anchor photo). Use after renders complete — especially before a finish pass — and when the producer reports a problem. Returns a verdict with issues and a reshoot recommendation.",
        inputSchema: z.object({
          videoJobId: z.string().min(4).max(64),
          intent: z.string().max(300).optional(),
        }),
        execute: async (input) => {
          const job = jobMap.get(input.videoJobId);
          if (!job) {
            return { ok: false, error: `Take ${input.videoJobId} is not on the canvas.` };
          }
          // Live re-poll first — the manifest may predate the take's completion.
          let videoUrl = job.videoUrl;
          const atlasKeyLive = atlasKey(req);
          if (atlasKeyLive && job.requestId && job.provider === "atlas") {
            try {
              const live = await atlasGetPrediction(atlasKeyLive, job.requestId);
              if (live.videoUrl) videoUrl = live.videoUrl;
            } catch {
              // manifest fallback
            }
          }
          if (!videoUrl) {
            return { ok: false, error: `Take ${input.videoJobId} has no rendered video yet.` };
          }
          try {
            const frames = await extractFrameSamples(videoUrl, 4);
            // agentBaseUrl() already ends with /v1 (normalized) — append /messages only.
            const base = agentBaseUrl(req) ?? "https://api.anthropic.com/v1";
            const visionRes = await fetch(`${base}/messages`, {
              method: "POST",
              headers: {
                "x-api-key": anthropicKey,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
              },
              body: JSON.stringify({
                model: agentModelId(req),
                max_tokens: 700,
                messages: [
                  {
                    role: "user",
                    content: [
                      ...frames.map((f) => {
                        const [meta, data] = f.split(",");
                        const mime = meta.match(/data:(.*?);/)?.[1] ?? "image/jpeg";
                        return {
                          type: "image",
                          source: { type: "base64", media_type: mime, data },
                        };
                      }),
                      {
                        type: "text",
                        text: `You are QA-checking an AI-generated hotel walkthrough clip. Intent: ${input.intent ?? job.prompt.slice(0, 200)}. Frames are spread across the clip in order. Report: (1) VERDICT: pass | minor issues | reshoot. (2) Issues found (warped geometry, melted/blurred edges, flicker, impossible physics, artifacts, architecture drift) with which frame. (3) One-line reshoot advice if not pass. Be terse and concrete.`,
                      },
                    ],
                  },
                ],
              }),
            });
            if (!visionRes.ok) {
              return {
                ok: false,
                error: `Vision QA call failed (${visionRes.status}).`,
              };
            }
            const vision = (await visionRes.json()) as {
              content?: { type: string; text?: string }[];
            };
            const verdict =
              vision.content?.find((c) => c.type === "text")?.text ??
              vision.content?.map((c) => c.text ?? "").join(" ").slice(0, 600) ??
              "No verdict returned.";
            return { ok: true, kind: "qa" as const, verdict: verdict.slice(0, 1200) };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : "QA inspection failed.",
            };
          }
        },
      }),
      // ── Tour planning: costed plan, producer fires it (no surprise billing) ──
      plan_tour: createPlanTourTool({
        rooms: rooms ?? [],
        atlasKey: atlas,
        autoModel,
      }),
      generate_video: tool({
        description:
          "Generate a new video with Seedance 2.5. prompt = the final complete cinematic prompt (English). Route: text-to-video (no anchors) | image-to-video (one driving image) | first-last-frame (two anchor images) | omni-reference (multi-reference kit). Reference attached assets by their asset ID.",
        inputSchema: generateVideoInput,
        execute: async (input) => {
          const jobId = nanoid(12);
          const imagesList: string[] = [];
          if (input.firstFrameAssetId) {
            const url = resolveAssetUrl(assetMap, input.firstFrameAssetId, "image");
            if (!url) return { ok: false, error: `First-frame asset ${input.firstFrameAssetId} has no hosted URL (upload may have failed).` };
            imagesList.push(url);
          }
          if (input.lastFrameAssetId) {
            const url = resolveAssetUrl(assetMap, input.lastFrameAssetId, "image");
            if (!url) return { ok: false, error: `Last-frame asset ${input.lastFrameAssetId} has no hosted URL (upload may have failed).` };
            imagesList.push(url);
          }
          if (input.referenceImageAssetIds?.length) {
            for (const id of input.referenceImageAssetIds) {
              const url = resolveAssetUrl(assetMap, id, "image");
              if (!url) return { ok: false, error: `Image asset ${id} has no hosted URL (upload may have failed).` };
              imagesList.push(url);
            }
          }
          const videosList: string[] = [];
          for (const id of input.referenceVideoAssetIds ?? []) {
            const url = resolveAssetUrl(assetMap, id, "video");
            if (!url) return { ok: false, error: `Video asset ${id} has no hosted URL.` };
            videosList.push(url);
          }
          const audiosList: string[] = [];
          for (const id of input.referenceAudioAssetIds ?? []) {
            const url = resolveAssetUrl(assetMap, id, "audio");
            if (!url) return { ok: false, error: `Audio asset ${id} has no hosted URL.` };
            audiosList.push(url);
          }
          const imageUrl = input.imageAssetId
            ? resolveAssetUrl(assetMap, input.imageAssetId, "image")
            : undefined;
          if (input.imageAssetId && !imageUrl) {
            return { ok: false, error: `Image asset ${input.imageAssetId} has no hosted URL (upload may have failed).` };
          }

          try {
            const requestId = await generate({
              route: input.route as RouteKind,
              resolution: input.resolution,
              variant: input.variant,
              prompt: input.prompt,
              aspectRatio: input.aspectRatio,
              duration: input.duration,
              seed: input.seed,
              imageUrl,
              imagesList: imagesList.length ? imagesList : undefined,
              videosList: videosList.length ? videosList : undefined,
              audiosList: audiosList.length ? audiosList : undefined,
              generateAudio: videoAudio,
            }, muapi);
            return {
              ok: true,
              jobId,
              requestId,
              route: input.route,
              title: input.title ?? "Untitled shot",
              inputs: {
                imageUrl,
                imagesList: imagesList.length ? imagesList : undefined,
                videosList: videosList.length ? videosList : undefined,
                audiosList: audiosList.length ? audiosList : undefined,
              },
            };
          } catch (err) {
            return toolError(err);
          }
        },
      }),
      edit_video: tool({
        description:
          "Edit an existing canvas video with Seedance 2.5 video-edit (partial re-render): replace a subject, swap background, remove watermark, re-dub language. Follow the canonical editing pattern in the prompt (sole editing master, edit scope, preservation clause). sourceVideoId = the [video:ID] from the canvas.",
        inputSchema: z.object({
          prompt: z.string().min(1).max(20000),
          sourceVideoId: z.string(),
          title: z.string().max(120).optional(),
          generateAudio: z.boolean().optional(),
          imageAssetIds: z.array(z.string()).max(30).optional(),
        }),
        execute: async (input) => {
          const jobId = nanoid(12);
          const source = jobMap.get(input.sourceVideoId);
          if (!source?.videoUrl) {
            return { ok: false, error: `Video ${input.sourceVideoId} is not on the canvas yet (no rendered video URL).` };
          }
          const imagesList: string[] = [];
          for (const id of input.imageAssetIds ?? []) {
            const url = resolveAssetUrl(assetMap, id, "image");
            if (!url) return { ok: false, error: `Image asset ${id} has no hosted URL.` };
            imagesList.push(url);
          }
          try {
            const requestId = await generate({
              route: "video-edit",
              resolution: "720p",
              prompt: input.prompt,
              aspectRatio: "16:9", // locked to source by the API; value ignored upstream
              duration: 5, // locked to source by the API; value ignored upstream
              video: source.videoUrl,
              imagesList: imagesList.length ? imagesList : undefined,
              generateAudio: input.generateAudio ?? videoAudio,
            }, muapi);
            return {
              ok: true,
              jobId,
              requestId,
              route: "video-edit",
              title: input.title ?? "Edit pass",
              inputs: {
                video: source.videoUrl,
                imagesList: imagesList.length ? imagesList : undefined,
              },
            };
          } catch (err) {
            return toolError(err);
          }
        },
      }),
      extend_video: tool({
        description:
          "Extend an existing canvas video with Seedance 2.5 video-extend: continue it forward (or describe preceding events for a backward extension). The prompt applies ONLY to the new segment and must state the continuity contract. sourceVideoId = the [video:ID] from the canvas. duration = length of the NEW segment (4-30s).",
        inputSchema: z.object({
          prompt: z.string().min(1).max(20000),
          sourceVideoId: z.string(),
          duration: z.number().int().min(4).max(30).default(5),
          title: z.string().max(120).optional(),
          lastImageAssetId: z.string().optional(),
        }),
        execute: async (input) => {
          const jobId = nanoid(12);
          const source = jobMap.get(input.sourceVideoId);
          if (!source?.videoUrl) {
            return { ok: false, error: `Video ${input.sourceVideoId} is not on the canvas yet (no rendered video URL).` };
          }
          const lastImage = input.lastImageAssetId
            ? resolveAssetUrl(assetMap, input.lastImageAssetId, "image")
            : undefined;
          if (input.lastImageAssetId && !lastImage) {
            return { ok: false, error: `Last-frame asset ${input.lastImageAssetId} has no hosted URL.` };
          }
          try {
            const requestId = await generate({
              route: "video-extend",
              resolution: "720p",
              prompt: input.prompt,
              aspectRatio: "16:9", // locked to source by the API
              duration: input.duration,
              video: source.videoUrl,
              lastImage,
              generateAudio: videoAudio,
            }, muapi);
            return {
              ok: true,
              jobId,
              requestId,
              route: "video-extend",
              title: input.title ?? "Extension",
              inputs: { video: source.videoUrl, lastImage },
            };
          } catch (err) {
            return toolError(err);
          }
        },
      }),
      ...(atlas
        ? {
            atlas_generate_video: tool({
              description:
                "Generate a video via Atlas Cloud (multi-model: Seedance, Kling, Veo, MiniMax H3, Wan, HappyHorse, Grok Imagine — see the ATLAS CLOUD catalog in your instructions for live model ids). prompt = the final cinematic prompt (English) — it is placed into params.prompt. For image-anchored work pass imageAssetId: the hosted image is fetched and inlined as base64 into params.image for you (Atlas-hosted URLs alone fail their processor). For a first+last frame continuous shot pass lastImageAssetId too (inlined into params.last_image — the video transitions from the first frame to the last). Other params (duration, resolution per the model's own naming) go in params; when unsure keep params minimal and report Atlas validation errors back to the producer.",
              inputSchema: z.object({
                model: z.string().min(1).max(200),
                prompt: z.string().min(1).max(20000),
                title: z.string().max(120).optional(),
                imageAssetId: z.string().max(64).optional(),
                lastImageAssetId: z.string().max(64).optional(),
                params: z.record(z.string(), z.unknown()).optional(),
              }),
              execute: async (input) => {
                const jobId = nanoid(12);
                const params = { ...(input.params ?? {}) };
                if (params.prompt === undefined) params.prompt = input.prompt;
                const inlineImage = async (
                  assetId: string,
                  key: "image" | "last_image",
                ): Promise<string | undefined> => {
                  const url = resolveAssetUrl(assetMap, assetId, "image");
                  if (!url) {
                    return `Image asset ${assetId} has no hosted URL (upload may have failed).`;
                  }
                  try {
                    const res = await fetch(url, { cache: "no-store" });
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const buf = Buffer.from(await res.arrayBuffer());
                    if (buf.byteLength > 15 * 1024 * 1024) {
                      throw new Error("image exceeds 15 MB");
                    }
                    const mime = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
                    params[key] = `data:${mime};base64,${buf.toString("base64")}`;
                    return undefined;
                  } catch (err) {
                    return `Could not inline the anchor image for ${assetId}: ${err instanceof Error ? err.message : "fetch failed"}.`;
                  }
                };
                if (input.imageAssetId && params.image === undefined) {
                  const err = await inlineImage(input.imageAssetId, "image");
                  if (err) return { ok: false, error: err };
                }
                if (input.lastImageAssetId && params.last_image === undefined) {
                  const err = await inlineImage(input.lastImageAssetId, "last_image");
                  if (err) return { ok: false, error: err };
                }
                try {
                  const { predictionId } = await atlasGenerateVideo(atlas, {
                    model: input.model,
                    params,
                    audio: videoAudio,
                  });
                  return {
                    ok: true,
                    jobId,
                    requestId: predictionId,
                    provider: "atlas" as const,
                    route: "atlas-video" as const,
                    title: input.title ?? `Atlas — ${input.model}`,
                    inputs: {},
                  };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
            atlas_check_prediction: tool({
              description:
                "Check the status of an Atlas Cloud generation by its prediction id. Use when the producer asks where a render stands.",
              inputSchema: z.object({ predictionId: z.string().min(4).max(200) }),
              execute: async (input) => {
                try {
                  const result = await atlasGetPrediction(atlas, input.predictionId);
                  return { ok: true, ...result };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
            generate_continuation: tool({
              description:
                "Continue a completed canvas take with LITERAL last-frame continuity: the server extracts the take's final frame and anchors it as the first frame of a new seedance-2.5 image-to-video shot (the new clip starts exactly where the source ends). Use for seamless chained walkthroughs when the producer wants real frame-to-frame continuity. sourceVideoId = the [video:ID] from the canvas; prompt describes only the NEW space/motion from that frame.",
              inputSchema: z.object({
                sourceVideoId: z.string().min(4).max(64),
                prompt: z.string().min(1).max(20000),
                title: z.string().max(120).optional(),
                duration: z.number().int().min(4).max(30).default(6),
                resolution: z.string().max(20).default("480p"),
              }),
              execute: async (input) => {
                const jobId = nanoid(12);
                const source = jobMap.get(input.sourceVideoId);
                if (!source?.videoUrl) {
                  return { ok: false, error: `Video ${input.sourceVideoId} has no rendered video URL yet.` };
                }
                try {
                  const dataUrl = await extractLastFrame(source.videoUrl);
                  const params: Record<string, unknown> = {
                    prompt: input.prompt,
                    image: dataUrl,
                    duration: input.duration,
                    resolution: input.resolution,
                  };
                  const { predictionId } = await atlasGenerateVideo(atlas, {
                    model: "bytedance/seedance-2.5/image-to-video",
                    params,
                    audio: videoAudio,
                  });
                  return {
                    ok: true,
                    jobId,
                    requestId: predictionId,
                    provider: "atlas" as const,
                    route: "atlas-video" as const,
                    title: input.title ?? "Continuation",
                    inputs: {},
                  };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
            generate_voiceover: tool({
              description:
                "Generate a narration voiceover track via Atlas TTS (English text). Use for narrated tours: write the VO script per the walkthrough pacing (~1 short sentence per room). Returns a hosted audio URL registered as a workspace audio asset — the producer can select it in the Sequencer to mix under the tour.",
              inputSchema: z.object({
                text: z.string().min(1).max(8000),
                voice: z.string().max(80).optional(),
                title: z.string().max(120).optional(),
              }),
              execute: async (input) => {
                try {
                  const { predictionId, model } = await atlasGenerateAudio(atlas, {
                    text: input.text,
                    voice: input.voice,
                  });
                  // Poll briefly for the audio URL (TTS is fast).
                  for (let i = 0; i < 10; i++) {
                    await new Promise((r) => setTimeout(r, 3000));
                    const result = await atlasGetPrediction(atlas, predictionId);
                    if (result.status === "completed" && result.videoUrl) {
                      return {
                        ok: true,
                        kind: "audio" as const,
                        audioUrl: result.videoUrl,
                        model,
                        title: input.title ?? "Voiceover",
                      };
                    }
                    if (result.status === "failed") {
                      return { ok: false, error: result.error ?? "Voiceover failed on Atlas." };
                    }
                  }
                  return {
                    ok: true,
                    kind: "audio" as const,
                    predictionId,
                    model,
                    note: "still rendering — ask the producer to retry in a moment",
                    title: input.title ?? "Voiceover",
                  };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
            reshoot_matching: tool({
              description:
                "Re-shoot a NEW take that matches the visual style/lighting/grade of a completed source take: extracts reference frames from the source and generates via seedance-2.5 reference-to-video with those frames as style anchors. The prompt describes ONLY the new space/motion — style carries over from the references. Use when the producer says 'same look as take X', 'match the grade of…', or for suite-to-suite consistency.",
              inputSchema: z.object({
                sourceVideoId: z.string().min(4).max(64),
                prompt: z.string().min(1).max(20000),
                title: z.string().max(120).optional(),
                duration: z.number().int().min(4).max(30).default(6),
                resolution: z.string().max(20).default("480p"),
              }),
              execute: async (input) => {
                const jobId = nanoid(12);
                const source = jobMap.get(input.sourceVideoId);
                if (!source?.videoUrl) {
                  return { ok: false, error: `Take ${input.sourceVideoId} has no rendered video yet.` };
                }
                try {
                  const refs = await extractFrameSamples(source.videoUrl, 2);
                  const params: Record<string, unknown> = {
                    prompt: input.prompt,
                    reference_images: refs,
                    duration: input.duration,
                    resolution: input.resolution,
                  };
                  const { predictionId } = await atlasGenerateVideo(atlas, {
                    model: "bytedance/seedance-2.5/reference-to-video",
                    params,
                    audio: videoAudio,
                  });
                  return {
                    ok: true,
                    jobId,
                    requestId: predictionId,
                    provider: "atlas" as const,
                    route: "atlas-video" as const,
                    title: input.title ?? "Style-matched reshoot",
                    inputs: {},
                  };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
            atlas_account: tool({
              description:
                "Check the Atlas Cloud account balance (available credits). Use when the producer asks about credits, budget, or what a re-roll costs.",
              inputSchema: z.object({}),
              execute: async () => {
                try {
                  const balance = await atlasBalance(atlas);
                  return { ok: true, ...balance };
                } catch (err) {
                  if (err instanceof AtlasError) return { ok: false, error: err.message };
                  return toolError(err);
                }
              },
            }),
          }
        : {}),
    },
    onError: ({ error }) => {
      console.error("[chat] stream error:", error);
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
