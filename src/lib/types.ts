// ── KINO shared domain types ────────────────────────────────────────────────

import type { UIMessage } from "ai";

export type ChatThreadMessage = UIMessage;

export type AspectRatio =
  | "16:9"
  | "9:16"
  | "1:1"
  | "4:3"
  | "3:4"
  | "21:9"
  | "9:21";

export const ASPECT_RATIOS: AspectRatio[] = [
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "21:9",
  "9:21",
];

export type Resolution = "480p" | "720p" | "1080p" | "4k";
export const RESOLUTIONS: Resolution[] = ["480p", "720p", "1080p", "4k"];

export type RouteKind =
  | "text-to-video"
  | "image-to-video"
  | "first-last-frame"
  | "omni-reference"
  | "video-edit"
  | "video-extend"
  | "atlas-video";

/** Which generation backend a job runs on. */
export type JobProvider = "muapi" | "atlas";

export type JobStatus =
  | "submitting"
  | "queued"
  | "rendering"
  | "completed"
  | "failed";

/** A piece of media the user brought into the workspace (image / video / audio). */
export interface MediaAsset {
  id: string;
  kind: "image" | "video" | "audio";
  name: string;
  /** Compressed data URL — used for chat display + agent vision. */
  dataUrl?: string;
  /** Hosted URL — used as generation input (MuAPI or Atlas upload). */
  url?: string;
  /** Library folder path, e.g. "Characters/Hero". Root when omitted. */
  folder?: string;
  createdAt: number;
}

export interface GenerationParams {
  aspectRatio: AspectRatio;
  duration: number; // 4–30 seconds
  resolution: Resolution;
  seed?: number; // -1 = random
  variant: "standard" | "intl";
}

export interface JobInputs {
  /** image-to-video: single driving image (hosted URL). */
  image?: string;
  /** first-last-frame: exactly 2 hosted URLs. omni-reference: up to 30. */
  imagesList?: string[];
  /** omni-reference: up to 10 hosted video URLs. */
  videosList?: string[];
  /** omni-reference: up to 10 hosted audio URLs. */
  audiosList?: string[];
  /** video-edit / video-extend: source video URL. */
  video?: string;
  /** video-extend: target end frame. */
  lastImage?: string;
}

export interface VideoJob {
  id: string;
  workspaceId: string;
  status: JobStatus;
  route: RouteKind;
  provider: JobProvider;
  /** Atlas model id when provider is atlas. */
  atlasModel?: string;
  /** Original Atlas params object (for provider-correct retries). */
  atlasParams?: Record<string, unknown>;
  requestId?: string;
  /** The final, enhanced cinematic prompt that was sent. */
  prompt: string;
  params: GenerationParams;
  inputs?: JobInputs;
  videoUrl?: string;
  /** Same-origin poster (first frame) served by /api/video/poster. */
  posterUrl?: string;
  /** Poster extraction failed (e.g. expired CDN URL) — stop retrying. */
  posterFailed?: boolean;
  /** Real rendered duration in seconds (probed at completion). */
  durationSec?: number;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface KnowledgeDoc {
  id: string;
  name: string;
  content: string;
  createdAt: number;
}

/** A clip on the edit timeline (a trimmed span of a completed take). */
export interface EditClip {
  id: string;
  /** Source video URL (completed take or uploaded video asset). */
  videoUrl: string;
  name: string;
  posterUrl?: string;
  /** Trim window inside the source, seconds. */
  start: number;
  end: number;
}

/** A caption/label burned over the timeline. */
export interface EditText {
  id: string;
  text: string;
  /** Timeline positions, seconds. */
  from: number;
  to: number;
}

export interface EditProject {
  clips: EditClip[];
  /** "cut" | "crossfade" */
  transition: string;
  /** Crossfade length, seconds. */
  transitionDuration: number;
  audioAssetId: string | null;
  audioVolume: number;
  texts: EditText[];
}

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatThreadMessage[];
  jobs: VideoJob[];
  knowledge: KnowledgeDoc[];
  assets: MediaAsset[];
  /** Explicitly created library folder paths (empty folders survive). */
  folders: string[];
  /** The CapCut-style edit project for this workspace. */
  editProject: EditProject;
}

/** User-supplied keys/settings (localStorage) — env vars take precedence. */
export interface StudioSettings {
  agentKey: string;
  agentBaseUrl: string;
  agentModel: string;
  muapiKey: string;
  atlasKey: string;
  /**
   * Which video model the director may use: "auto" (director's choice),
   * "muapi" (native Seedance 2.5 tools), or an exact Atlas model id
   * (e.g. "bytedance/seedance-2.5/image-to-video") which locks the agent
   * to that model.
   */
  videoModel: string;
  /** Default clip duration, seconds ("auto" = director's choice). */
  videoDuration: string;
  /** Default resolution ("auto" | 480p | 720p | 720p-esr | … ). */
  videoResolution: string;
  /** Auto-run vision QA on every completed take (via the chat agent). */
  autoQA: boolean;
}

export interface HealthReport {
  muapi: boolean;
  agent: boolean;
  atlas: boolean;
  model: string;
}
