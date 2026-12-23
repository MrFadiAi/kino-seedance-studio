import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryJob, finishJob } from "@/lib/jobs";
import type { VideoJob } from "@/lib/types";

/**
 * The retry clone (submitLike, spec §F known-fixes): a retried job must NOT
 * inherit the original's render artifacts — and, the fix under test, its
 * stale `durationSec` (it leaked into render_edit's trim math).
 *
 * submitLike is private; retryJob/finishJob are its only exports, so the
 * clone is exercised honestly through them with the store module mocked
 * (jobs.ts is the only thing under test here — no source refactors).
 */

const { added, updates } = vi.hoisted(() => ({
  added: [] as VideoJob[],
  updates: [] as { id: string; patch: Partial<VideoJob> }[],
}));

vi.mock("@/lib/store", () => ({
  settingsHeaders: () => ({ "x-kino-atlas": "test-key" }),
  useStudio: {
    getState: () => ({
      settings: {},
      addJob: (job: VideoJob) => {
        added.push(job);
      },
      updateJob: (id: string, patch: Partial<VideoJob>) => {
        updates.push({ id, patch });
      },
    }),
  },
}));

function makeJob(over: Partial<VideoJob> = {}): VideoJob {
  return {
    id: "job-original",
    workspaceId: "ws-1",
    status: "completed",
    provider: "atlas",
    route: "atlas-video",
    atlasModel: "bytedance/seedance-2.5/image-to-video",
    requestId: "pred_old_1",
    prompt: "walk the living room",
    params: { aspectRatio: "16:9", duration: 6, resolution: "480p", variant: "standard" },
    atlasParams: { duration: 6, resolution: "480p", aspect_ratio: "16:9" },
    videoUrl: "https://cdn.example.com/take.mp4",
    posterUrl: "blob:poster",
    posterFailed: false,
    // The leak under test: a probed real duration from the previous take.
    durationSec: 6.2,
    costUsd: 0.18,
    renderMs: 94_000,
    createdAt: Date.now() - 120_000,
    completedAt: Date.now() - 26_000,
    ...over,
  };
}

beforeEach(() => {
  added.length = 0;
  updates.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ requestId: "pred_new_1", provider: "atlas" }),
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("retryJob clone (submitLike)", () => {
  it("clears durationSec alongside every other render artifact", async () => {
    await retryJob(makeJob());
    expect(added).toHaveLength(1);
    const clone = added[0];
    // THE FIX: an explicit `durationSec: undefined`, not the inherited 6.2.
    expect(Object.hasOwn(clone, "durationSec")).toBe(true);
    expect(clone.durationSec).toBeUndefined();
    // Same clearing treatment for the rest of the artifact set:
    expect(clone.requestId).toBeUndefined();
    expect(clone.videoUrl).toBeUndefined();
    expect(clone.posterUrl).toBeUndefined();
    expect(clone.posterFailed).toBeUndefined();
    expect(clone.costUsd).toBeUndefined();
    expect(clone.renderMs).toBeUndefined();
    expect(clone.error).toBeUndefined();
    expect(clone.completedAt).toBeUndefined();
    // Fresh identity + lifecycle:
    expect(clone.id).not.toBe("job-original");
    expect(clone.status).toBe("submitting");
    expect(clone.createdAt).toBeGreaterThanOrEqual(makeJob().createdAt);
  });

  it("keeps the plan data (prompt, params, provider, model) intact", async () => {
    await retryJob(makeJob());
    const clone = added[0];
    expect(clone.prompt).toBe("walk the living room");
    expect(clone.provider).toBe("atlas");
    expect(clone.atlasModel).toBe("bytedance/seedance-2.5/image-to-video");
    expect(clone.params.aspectRatio).toBe("16:9");
  });

  it("submits to the Atlas generate route and links the new requestId", async () => {
    const newId = await retryJob(makeJob());
    expect(newId).toBe(added[0].id);
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/atlas/generate",
      expect.objectContaining({ method: "POST" }),
    );
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    ) as { firstFrameFromVideo?: string };
    // Image-anchored retries re-derive the anchor from the previous take.
    expect(body.firstFrameFromVideo).toBe("https://cdn.example.com/take.mp4");
    expect(updates).toContainEqual({
      id: newId,
      patch: { status: "queued", requestId: "pred_new_1" },
    });
  });

  it("routes MuAPI jobs to the seedance route with their inputs", async () => {
    const job = makeJob({
      provider: "muapi",
      route: "image-to-video",
      inputs: { image: "https://cdn.example.com/room.jpg" },
    });
    await retryJob(job);
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/seedance/generate");
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body) as {
      imageUrl?: string;
    };
    expect(body.imageUrl).toBe("https://cdn.example.com/room.jpg");
  });

  it("marks the clone failed when submission throws", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network dead"); }));
    await retryJob(makeJob());
    const fail = updates.find((u) => u.patch.status === "failed");
    expect(fail).toBeDefined();
    expect(fail?.patch.error).toBe("network dead");
  });
});

describe("finishJob clone (submitLike + resolution)", () => {
  it("overrides resolution in params and atlasParams", async () => {
    await finishJob(makeJob(), "720p");
    const clone = added[0];
    expect(clone.params.resolution).toBe("720p");
    expect(clone.atlasParams?.resolution).toBe("720p");
    // durationSec clearing applies to the finish pass too:
    expect(Object.hasOwn(clone, "durationSec")).toBe(true);
    expect(clone.durationSec).toBeUndefined();
  });
});
