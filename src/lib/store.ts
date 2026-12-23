"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nanoid } from "nanoid";
import type {
  ChatThreadMessage,
  EditClip,
  EditText,
  KnowledgeDoc,
  MediaAsset,
  PropertyModel3d,
  Room,
  StudioSettings,
  TourPlan,
  TourShot,
  VideoJob,
  Workspace,
} from "@/lib/types";

/** How many trailing messages keep their inline image data URLs. */
const KEEP_IMAGE_PARTS = 6;
/** Total trailing messages persisted per workspace. */
const MAX_PERSISTED_MESSAGES = 60;

/**
 * Inline base64 images are the localStorage quota killer: strip the data URLs
 * from all but the most recent messages before persisting. The attachments
 * remain visible as the text footer; recent ones keep their thumbnails.
 */
function slimForPersistence(messages: ChatThreadMessage[]): ChatThreadMessage[] {
  const tail = messages.slice(-MAX_PERSISTED_MESSAGES);
  const cutoff = tail.length - KEEP_IMAGE_PARTS;
  return tail.map((message, idx) => {
    if (idx >= cutoff || message.role !== "user") return message;
    let changed = false;
    const parts = message.parts.map((part) => {
      if (
        part.type === "file" &&
        typeof part.url === "string" &&
        part.url.startsWith("data:")
      ) {
        changed = true;
        return { ...part, url: "stripped:attachment" };
      }
      return part;
    });
    return changed ? { ...message, parts } : message;
  });
}

/** Normalize a folder path: trim slashes, collapse duplicates, cap depth. */
function normalizeFolder(path: string): string {
  return path
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join("/");
}

function freshWorkspace(name: string): Workspace {
  const now = Date.now();
  return {
    id: nanoid(10),
    name,
    createdAt: now,
    updatedAt: now,
    messages: [],
    jobs: [],
    knowledge: [],
    assets: [],
    folders: [],
    editProject: {
      clips: [],
      transition: "cut",
      transitionDuration: 0.6,
      audioAssetId: null,
      audioVolume: 0.9,
      texts: [],
    },
    rooms: [],
    tour: null,
    model3d: null,
  };
}

const DEFAULT_SETTINGS: StudioSettings = {
  agentKey: "",
  agentBaseUrl: "",
  agentModel: "",
  muapiKey: "",
  atlasKey: "",
  videoModel: "auto",
  videoDuration: "auto",
  videoResolution: "auto",
  videoAudio: false,
  autoQA: false,
  dryRun: false,
};

interface StudioState {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  selectedJobId: string | null;
  editorCollapsed: boolean;
  /** Job ids the user deleted — tool results for these must not resurrect. */
  dismissedJobIds: string[];
  /** Prefills the chat composer (e.g. "refine this shot" from the editor). */
  composerDraft: string | null;
  /** Library assets queued for attachment to the next message. */
  composerAssetIds: string[] | null;
  /** Active agent skill id (e.g. "walkthrough") — playbook injected per request. */
  activeSkillId: string | null;
  /** Top-level view: the studio or the CapCut-style editor tab. */
  activeTab: "studio" | "editor";
  setActiveSkill: (id: string | null) => void;
  setActiveTab: (tab: "studio" | "editor") => void;

  // ── Edit project ──
  addEditClip: (workspaceId: string, clip: Omit<EditClip, "id">) => void;
  removeEditClip: (workspaceId: string, clipId: string) => void;
  moveEditClip: (workspaceId: string, clipId: string, index: number) => void;
  trimEditClip: (workspaceId: string, clipId: string, start: number, end: number) => void;
  /** Wholesale restore (undo). */
  setEditProject: (workspaceId: string, project: Workspace["editProject"]) => void;
  setEditAudio: (workspaceId: string, assetId: string | null) => void;
  setEditTransition: (workspaceId: string, transition: string, duration: number) => void;
  addEditText: (workspaceId: string, text: Omit<EditText, "id">) => void;
  removeEditText: (workspaceId: string, textId: string) => void;

  // ── Property & tours (rental-tours pivot) ──
  setRooms: (workspaceId: string, rooms: Room[]) => void;
  updateRoom: (workspaceId: string, roomId: string, patch: Partial<Room>) => void;
  removeRoom: (workspaceId: string, roomId: string) => void;
  setTour: (workspaceId: string, tour: TourPlan | null) => void;
  updateTourShot: (workspaceId: string, shotId: string, patch: Partial<TourShot>) => void;
  setModel3d: (workspaceId: string, model: PropertyModel3d | null) => void;

  /** User-supplied keys/settings (localStorage; env vars still win server-side). */
  settings: StudioSettings;

  setComposerDraft: (draft: string | null) => void;
  setComposerAssets: (ids: string[] | null) => void;
  saveSettings: (patch: Partial<StudioSettings>) => void;

  createWorkspace: (name?: string) => string;
  renameWorkspace: (id: string, name: string) => void;
  deleteWorkspace: (id: string) => void;
  setActiveWorkspace: (id: string) => void;

  syncMessages: (workspaceId: string, messages: ChatThreadMessage[]) => void;
  addAsset: (
    workspaceId: string,
    asset: Omit<MediaAsset, "id" | "createdAt">,
  ) => MediaAsset;
  updateAsset: (
    workspaceId: string,
    assetId: string,
    patch: Partial<MediaAsset>,
  ) => void;
  removeAsset: (workspaceId: string, assetId: string) => void;
  createFolder: (workspaceId: string, path: string) => void;
  removeFolder: (workspaceId: string, path: string) => void;
  renameFolder: (workspaceId: string, path: string, next: string) => void;
  moveAsset: (workspaceId: string, assetId: string, folder: string) => void;
  addKnowledge: (workspaceId: string, doc: Omit<KnowledgeDoc, "id" | "createdAt">) => void;
  removeKnowledge: (workspaceId: string, docId: string) => void;

  addJob: (job: VideoJob) => void;
  updateJob: (jobId: string, patch: Partial<VideoJob>) => void;
  removeJob: (jobId: string) => void;
  selectJob: (jobId: string | null) => void;
  toggleEditor: () => void;
}

function touch(ws: Workspace): Workspace {
  return { ...ws, updatedAt: Date.now() };
}

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => ({
      workspaces: [freshWorkspace("First Cut")],
      activeWorkspaceId: "",
      selectedJobId: null,
      editorCollapsed: false,
      dismissedJobIds: [],
      composerDraft: null,
      composerAssetIds: null,
      activeSkillId: null,
      activeTab: "studio",
      settings: DEFAULT_SETTINGS,

      setComposerDraft: (draft) => set({ composerDraft: draft }),
      setComposerAssets: (ids) => set({ composerAssetIds: ids }),
      setActiveSkill: (id) => set({ activeSkillId: id }),
      setActiveTab: (tab) => set({ activeTab: tab }),

      addEditClip: (workspaceId, clip) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  editProject: {
                    ...w.editProject,
                    clips: [
                      ...w.editProject.clips,
                      { ...clip, id: nanoid(8) },
                    ],
                  },
                })
              : w,
          ),
        })),

      removeEditClip: (workspaceId, clipId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  editProject: {
                    ...w.editProject,
                    clips: w.editProject.clips.filter((c) => c.id !== clipId),
                  },
                })
              : w,
          ),
        })),

      moveEditClip: (workspaceId, clipId, index) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId) return w;
            const clips = [...w.editProject.clips];
            const from = clips.findIndex((c) => c.id === clipId);
            if (from === -1) return w;
            const [moved] = clips.splice(from, 1);
            clips.splice(Math.max(0, Math.min(index, clips.length)), 0, moved);
            return touch({ ...w, editProject: { ...w.editProject, clips } });
          }),
        })),

      trimEditClip: (workspaceId, clipId, start, end) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId) return w;
            return touch({
              ...w,
              editProject: {
                ...w.editProject,
                clips: w.editProject.clips.map((c) =>
                  c.id === clipId
                    ? { ...c, start: Math.max(0, start), end: Math.max(start + 0.2, end) }
                    : c,
                ),
              },
            });
          }),
        })),

      setEditProject: (workspaceId, project) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId ? touch({ ...w, editProject: project }) : w,
          ),
        })),

      setEditAudio: (workspaceId, assetId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({ ...w, editProject: { ...w.editProject, audioAssetId: assetId } })
              : w,
          ),
        })),

      setEditTransition: (workspaceId, transition, duration) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  editProject: {
                    ...w.editProject,
                    transition,
                    transitionDuration: duration,
                  },
                })
              : w,
          ),
        })),

      addEditText: (workspaceId, text) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  editProject: {
                    ...w.editProject,
                    texts: [...w.editProject.texts, { ...text, id: nanoid(8) }],
                  },
                })
              : w,
          ),
        })),

      removeEditText: (workspaceId, textId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  editProject: {
                    ...w.editProject,
                    texts: w.editProject.texts.filter((t) => t.id !== textId),
                  },
                })
              : w,
          ),
        })),

      setRooms: (workspaceId, rooms) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId ? touch({ ...w, rooms }) : w,
          ),
        })),

      updateRoom: (workspaceId, roomId, patch) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  rooms: w.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
                })
              : w,
          ),
        })),

      removeRoom: (workspaceId, roomId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId) return w;
            return touch({
              ...w,
              rooms: w.rooms.filter((r) => r.id !== roomId),
              // Shots referencing the removed room are dropped from the plan.
              tour: w.tour
                ? {
                    ...w.tour,
                    shots: w.tour.shots.filter((sh) => sh.roomId !== roomId),
                    updatedAt: Date.now(),
                  }
                : null,
            });
          }),
        })),

      setTour: (workspaceId, tour) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId ? touch({ ...w, tour }) : w,
          ),
        })),

      updateTourShot: (workspaceId, shotId, patch) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId || !w.tour) return w;
            return touch({
              ...w,
              tour: {
                ...w.tour,
                updatedAt: Date.now(),
                shots: w.tour.shots.map((sh) => (sh.id === shotId ? { ...sh, ...patch } : sh)),
              },
            });
          }),
        })),

      setModel3d: (workspaceId, model) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId ? touch({ ...w, model3d: model }) : w,
          ),
        })),

      saveSettings: (patch) =>
        set((s) => {
          const settings = { ...s.settings, ...patch };
          // Track the last picked concrete video models for the picker's
          // Recent rail ("auto"/"muapi" are always pinned, never tracked).
          if (patch.videoModel && patch.videoModel !== "auto" && patch.videoModel !== "muapi") {
            const prev = s.settings.recentVideoModels ?? [];
            settings.recentVideoModels = [
              patch.videoModel,
              ...prev.filter((id) => id !== patch.videoModel),
            ].slice(0, 8);
          }
          return { settings };
        }),

      createWorkspace: (name) => {
        const ws = freshWorkspace(name?.trim() || `Reel ${get().workspaces.length + 1}`);
        set((s) => ({
          workspaces: [...s.workspaces, ws],
          activeWorkspaceId: ws.id,
          selectedJobId: null,
        }));
        return ws.id;
      },

      renameWorkspace: (id, name) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === id ? touch({ ...w, name: name.trim().slice(0, 60) || w.name }) : w,
          ),
        })),

      deleteWorkspace: (id) =>
        set((s) => {
          if (s.workspaces.length <= 1) return s;
          const remaining = s.workspaces.filter((w) => w.id !== id);
          const activeWorkspaceId =
            s.activeWorkspaceId === id ? remaining[remaining.length - 1].id : s.activeWorkspaceId;
          const selectedJobId =
            s.workspaces.find((w) => w.id === id)?.jobs.some((j) => j.id === s.selectedJobId)
              ? null
              : s.selectedJobId;
          return { workspaces: remaining, activeWorkspaceId, selectedJobId };
        }),

      setActiveWorkspace: (id) =>
        set((s) => ({
          activeWorkspaceId: id,
          selectedJobId:
            s.workspaces.find((w) => w.id === id)?.jobs.some((j) => j.id === s.selectedJobId)
              ? s.selectedJobId
              : null,
        })),

      syncMessages: (workspaceId, messages) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({ ...w, messages: slimForPersistence(messages) })
              : w,
          ),
        })),

      addAsset: (workspaceId, asset) => {
        const full: MediaAsset = {
          ...asset,
          id: nanoid(8),
          createdAt: Date.now(),
          folder: asset.folder ? normalizeFolder(asset.folder) : undefined,
        };
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId ? touch({ ...w, assets: [full, ...w.assets] }) : w,
          ),
        }));
        return full;
      },

      updateAsset: (workspaceId, assetId, patch) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  assets: w.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)),
                })
              : w,
          ),
        })),

      removeAsset: (workspaceId, assetId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({ ...w, assets: w.assets.filter((a) => a.id !== assetId) })
              : w,
          ),
        })),

      createFolder: (workspaceId, path) => {
        const normalized = normalizeFolder(path);
        if (!normalized) return;
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId && !w.folders.includes(normalized)
              ? touch({ ...w, folders: [...w.folders, normalized].sort() })
              : w,
          ),
        }));
      },

      removeFolder: (workspaceId, path) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId) return w;
            return touch({
              ...w,
              folders: w.folders.filter((f) => f !== path && !f.startsWith(`${path}/`)),
              // Assets in removed folders fall back to the library root.
              assets: w.assets.map((a) =>
                a.folder === path || a.folder?.startsWith(`${path}/`)
                  ? { ...a, folder: undefined }
                  : a,
              ),
            });
          }),
        })),

      renameFolder: (workspaceId, path, next) => {
        const normalized = normalizeFolder(next);
        if (!normalized || normalized === path) return;
        set((s) => ({
          workspaces: s.workspaces.map((w) => {
            if (w.id !== workspaceId) return w;
            return touch({
              ...w,
              folders: w.folders
                .map((f) =>
                  f === path
                    ? normalized
                    : f.startsWith(`${path}/`)
                      ? normalized + f.slice(path.length)
                      : f,
                )
                .sort(),
              assets: w.assets.map((a) => {
                if (a.folder === path) return { ...a, folder: normalized };
                if (a.folder?.startsWith(`${path}/`)) {
                  return { ...a, folder: normalized + a.folder.slice(path.length) };
                }
                return a;
              }),
            });
          }),
        }));
      },

      moveAsset: (workspaceId, assetId, folder) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  assets: w.assets.map((a) =>
                    a.id === assetId
                      ? { ...a, folder: folder ? normalizeFolder(folder) : undefined }
                      : a,
                  ),
                })
              : w,
          ),
        })),

      addKnowledge: (workspaceId, doc) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({
                  ...w,
                  knowledge: [
                    ...w.knowledge,
                    { ...doc, id: nanoid(8), createdAt: Date.now() },
                  ],
                })
              : w,
          ),
        })),

      removeKnowledge: (workspaceId, docId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === workspaceId
              ? touch({ ...w, knowledge: w.knowledge.filter((k) => k.id !== docId) })
              : w,
          ),
        })),

      addJob: (job) =>
        set((s) => {
          // Never resurrect a take the user deleted, and never duplicate an id.
          if (s.dismissedJobIds.includes(job.id)) return s;
          if (s.workspaces.some((w) => w.id === job.workspaceId && w.jobs.some((j) => j.id === job.id))) {
            return s;
          }
          return {
            workspaces: s.workspaces.map((w) =>
              w.id === job.workspaceId ? touch({ ...w, jobs: [job, ...w.jobs] }) : w,
            ),
            selectedJobId:
              job.workspaceId === s.activeWorkspaceId ? job.id : s.selectedJobId,
          };
        }),

      updateJob: (jobId, patch) =>
        set((s) => {
          let completedInActiveWorkspace = false;
          let jobWasSelected = false;
          const workspaces = s.workspaces.map((w) => {
            if (!w.jobs.some((j) => j.id === jobId)) return w;
            const isActive = w.id === s.activeWorkspaceId;
            return touch({
              ...w,
              jobs: w.jobs.map((j) => {
                if (j.id !== jobId) return j;
                if (patch.status === "completed" && j.status !== "completed") {
                  if (isActive && (s.selectedJobId === null || s.selectedJobId === jobId)) {
                    completedInActiveWorkspace = true;
                  }
                  jobWasSelected = s.selectedJobId === jobId;
                }
                return { ...j, ...patch };
              }),
            });
          });
          let selectedJobId = s.selectedJobId;
          if (completedInActiveWorkspace) selectedJobId = jobId;
          else if (jobWasSelected && patch.status === "failed") selectedJobId = jobId;
          else if (
            s.selectedJobId !== null &&
            workspaces.every((w) => !w.jobs.some((j) => j.id === s.selectedJobId))
          ) {
            selectedJobId = null;
          }
          return { workspaces, selectedJobId };
        }),

      removeJob: (jobId) =>
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.jobs.some((j) => j.id === jobId)
              ? touch({ ...w, jobs: w.jobs.filter((j) => j.id !== jobId) })
              : w,
          ),
          dismissedJobIds: [...s.dismissedJobIds.slice(-200), jobId],
          selectedJobId: s.selectedJobId === jobId ? null : s.selectedJobId,
        })),

      selectJob: (jobId) =>
        set((s) => ({
          selectedJobId: jobId,
          editorCollapsed: jobId ? false : s.editorCollapsed,
        })),

      toggleEditor: () => set((s) => ({ editorCollapsed: !s.editorCollapsed })),
    }),
    {
      name: "kino-studio-v1",
      storage: createJSONStorage(() => {
        // Quota overflow must never crash the app — persistence stops, the
        // session keeps working.
        const safe: Storage = {
          get length() {
            return localStorage.length;
          },
          clear() {
            localStorage.clear();
          },
          getItem: (key) => localStorage.getItem(key),
          setItem: (key, value) => {
            try {
              localStorage.setItem(key, value);
            } catch {
              console.warn("[kino] localStorage quota exceeded — persistence paused.");
            }
          },
          removeItem: (key) => localStorage.removeItem(key),
          key: (index) => localStorage.key(index),
        };
        return safe;
      }),
      partialize: (s) => ({
        // Blob poster URLs die with the session — never persist them.
        // rooms/tour/model3d persist via the ...w spread (ids/urls/scripts only,
        // no data URLs — no quota risk).
        workspaces: s.workspaces.map((w) => ({
          ...w,
          jobs: w.jobs.map((j) =>
            j.posterUrl?.startsWith("blob:") ? { ...j, posterUrl: undefined } : j,
          ),
        })),
        activeWorkspaceId: s.activeWorkspaceId,
        selectedJobId: s.selectedJobId,
        editorCollapsed: s.editorCollapsed,
        dismissedJobIds: s.dismissedJobIds,
        activeSkillId: s.activeSkillId,
        activeTab: s.activeTab,
        settings: s.settings,
      }) satisfies Partial<StudioState>,
      merge: (persisted, current) => {
        const p = persisted as Partial<StudioState> | undefined;
        const defaultEditProject = freshWorkspace("x").editProject;
        const workspaces = (p?.workspaces?.length ? p.workspaces : current.workspaces).map(
          (w) => {
            const seen = new Set<string>();
            const dedupJobs = (w.jobs ?? []).filter((j) => {
              if (!j?.id || seen.has(j.id)) return false;
              seen.add(j.id);
              return true;
            });
            return {
              ...w,
              jobs: dedupJobs,
              folders: w.folders ?? [],
              editProject: w.editProject ?? defaultEditProject,
              rooms: w.rooms ?? [],
              tour: w.tour ?? null,
              model3d: w.model3d ?? null,
            };
          },
        );
        const activeWorkspaceId =
          p?.activeWorkspaceId && workspaces.some((w) => w.id === p.activeWorkspaceId)
            ? p.activeWorkspaceId
            : workspaces[0].id;
        return {
          ...current,
          workspaces,
          activeWorkspaceId,
          selectedJobId: p?.selectedJobId ?? null,
          editorCollapsed: p?.editorCollapsed ?? false,
          dismissedJobIds: p?.dismissedJobIds ?? [],
          activeSkillId: p?.activeSkillId ?? null,
          activeTab: p?.activeTab === "editor" ? "editor" : "studio",
          settings: { ...DEFAULT_SETTINGS, ...p?.settings },
        };
      },
    },
  ),
);

// Fix the initial activeWorkspaceId (persist runs merge only when data exists).
export function ensureActiveWorkspace(): void {
  const s = useStudio.getState();
  if (!s.activeWorkspaceId) {
    useStudio.setState({ activeWorkspaceId: s.workspaces[0].id });
  }
}

export function activeWorkspaceSelector(s: StudioState): Workspace | undefined {
  return s.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s.workspaces[0];
}

// Debug bridge for live diagnostics (dev tools console: __kino.get()) and the
// E2E seeding entry points (spec §I — the agent LLM is never in the loop).
if (typeof window !== "undefined") {
  (window as unknown as { __kino?: unknown }).__kino = {
    get: () => useStudio.getState(),
    emitAutoQA: (id: string) => {
      // Lazy import would complicate; duplicate the emitter call via notify.
      void import("@/lib/notify").then((m) => m.emitAutoQA(id));
    },
    // Replace the active workspace's room inventory (E2E ingest specs).
    seedRooms: (rooms: Room[]) => {
      useStudio.setState((s) => {
        const wid = s.activeWorkspaceId || s.workspaces[0].id;
        return {
          workspaces: s.workspaces.map((w) => (w.id === wid ? touch({ ...w, rooms }) : w)),
        };
      });
    },
    // Install (or clear) the director-planned tour on the active workspace.
    seedTour: (tour: TourPlan | null) => {
      useStudio.setState((s) => {
        const wid = s.activeWorkspaceId || s.workspaces[0].id;
        return {
          workspaces: s.workspaces.map((w) => (w.id === wid ? touch({ ...w, tour }) : w)),
        };
      });
    },
  };
}

/** Headers carrying user settings to our own API (env vars win server-side). */
export function settingsHeaders(settings: StudioSettings): Record<string, string> {
  const h: Record<string, string> = {};
  if (settings.agentKey) h["x-kino-agent-key"] = settings.agentKey;
  if (settings.agentBaseUrl) h["x-kino-agent-base"] = settings.agentBaseUrl;
  if (settings.agentModel) h["x-kino-agent-model"] = settings.agentModel;
  if (settings.muapiKey) h["x-kino-muapi"] = settings.muapiKey;
  if (settings.atlasKey) h["x-kino-atlas"] = settings.atlasKey;
  if (settings.videoModel && settings.videoModel !== "auto") {
    h["x-kino-video-model"] = settings.videoModel;
  }
  if (settings.videoDuration && settings.videoDuration !== "auto") {
    h["x-kino-video-duration"] = settings.videoDuration;
  }
  if (settings.videoResolution && settings.videoResolution !== "auto") {
    h["x-kino-video-resolution"] = settings.videoResolution;
  }
  h["x-kino-video-audio"] = settings.videoAudio ? "true" : "false";
  // Dry-run: our own generate route mocks the provider call (no billing).
  if (settings.dryRun) h["x-kino-dry-run"] = "1";
  return h;
}
