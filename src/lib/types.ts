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
  /** Actual USD charged by the generation provider (when reported). */
  costUsd?: number;
  /** Wall-clock render duration in ms (createdAt → completedAt). */
  renderMs?: number;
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

// ── Rental tours (property pivot) ───────────────────────────────────────────

export type RoomType =
  | "living"
  | "bedroom"
  | "kitchen"
  | "bath"
  | "dining"
  | "hallway"
  | "exterior"
  | "other";

/** One physical room of the listed property, anchored to one or more photos. */
export interface Room {
  id: string;
  label: string;
  type: RoomType;
  /** MediaAsset ids (references only — no data URLs). */
  photoAssetIds: string[];
  /** Driving image for the room's shot. */
  anchorAssetId?: string;
  dimensions?: { widthM: number; depthM: number; wallHeightM?: number };
  /** Floorplan placement in meters (director-assigned, adjacency-consistent). */
  layout?: { x: number; z: number; w: number; d: number };
  notes?: string;
}

export type ShotType = "walkthrough" | "reveal" | "detail" | "exterior-establishing";

export type TourShotStatus =
  | "planned"
  | "submitting"
  | "queued"
  | "rendering"
  | "completed"
  | "failed"
  | "skipped";

/** One planned tour shot; mirrors its VideoJob once queued. */
export interface TourShot {
  id: string;
  roomId: string;
  order: number;
  shotType: ShotType;
  prompt: string;
  durationSec: number;
  atlasModel: string;
  resolution: string;
  /** Links to the VideoJob once queued. */
  jobId?: string;
  status: TourShotStatus;
  costUsd?: number;
  renderMs?: number;
  error?: string;
}

/** One active plan per workspace (v1) — regenerating replaces it. */
export interface TourPlan {
  id: string;
  title: string;
  style: "real-estate" | "luxury" | "airbnb-cozy";
  shots: TourShot[];
  createdAt: number;
  updatedAt: number;
}

/** Stylized 3D floorplan produced by the sculta subprocess. */
export interface PropertyModel3d {
  id: string;
  glbUrl: string;
  renders: string[];
  script: string;
  log?: string;
  hotspots: { id: string; label: string; position: [number, number, number] }[];
  style: string;
  durationMs?: number;
  createdAt: number;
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
  /** Rooms of the listed property. */
  rooms: Room[];
  /** The active director-planned tour (one per workspace in v1). */
  tour: TourPlan | null;
  /** The stylized 3D floorplan model, once built. */
  model3d: PropertyModel3d | null;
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
  /** Generate video with audio (false = silent by default). */
  videoAudio: boolean;
  /** Auto-run vision QA on every completed take (via the chat agent). */
  autoQA: boolean;
  /**
   * Dry-run mode: generation requests are fully validated but the provider
   * call is skipped and mocked locally — nothing is ever billed.
   */
  dryRun: boolean;
  /**
   * Last concrete video model ids the user picked, most recent first
   * (drives the model picker's Recent rail; "auto"/"muapi" never tracked).
   */
  recentVideoModels?: string[];
}

export interface HealthReport {
  muapi: boolean;
  agent: boolean;
  atlas: boolean;
  model: string;
  /** sculta CLI readiness (F3 fold-in) — false until `npx -y sculta-3d` verifies. */
  sculta?: boolean;
}
