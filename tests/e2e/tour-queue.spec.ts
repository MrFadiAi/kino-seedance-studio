import { expect, test } from "@playwright/test";
import {
  TINY_PNG_DATA_URL,
  activeWs,
  expectNoRealNetwork,
  installGuards,
  mockAtlasSurface,
  readStore,
  seedAndLoad,
} from "./helpers";

/**
 * Tour generation queue through the dry-run seam (spec §F + §I): a seeded
 * chat message renders the TourCard → "Generate all" fires the REAL queue
 * module → normal Atlas jobs → /api/atlas/generate (x-kino-dry-run) → the
 * stateless status mock (rendering <3s, then completed onto the committed
 * fixture) → polling flips every job/shot terminal with costUsd 0.
 * Zero real network: api.atlascloud.ai aborts + header guard fail loudly.
 */

const TOUR_MODEL = "bytedance/seedance-2.6/image-to-video";

interface TourFixtureSeed {
  workspaceId: string;
  assets: unknown[];
  rooms: unknown[];
  messages: unknown[];
}

function tourFixture(): TourFixtureSeed {
  const assets = [
    { id: "asset-living", kind: "image", name: "living-room.jpg", dataUrl: TINY_PNG_DATA_URL },
    { id: "asset-bed", kind: "image", name: "bedroom.jpg", dataUrl: TINY_PNG_DATA_URL },
    { id: "asset-kitchen", kind: "image", name: "kitchen.jpg", dataUrl: TINY_PNG_DATA_URL },
  ];
  const rooms = [
    {
      id: "room-living",
      label: "Living Room",
      type: "living",
      photoAssetIds: ["asset-living"],
      anchorAssetId: "asset-living",
    },
    {
      id: "room-bed",
      label: "Bedroom",
      type: "bedroom",
      photoAssetIds: ["asset-bed"],
      anchorAssetId: "asset-bed",
    },
    {
      id: "room-kitchen",
      label: "Kitchen",
      type: "kitchen",
      photoAssetIds: ["asset-kitchen"],
      anchorAssetId: "asset-kitchen",
    },
  ];
  const output = {
    ok: true,
    kind: "tour",
    tourId: "tour-e2e-001",
    title: "Sunrise Loft",
    style: "real-estate",
    shots: [
      {
        shotId: "shot-living",
        order: 1,
        roomId: "room-living",
        roomLabel: "Living Room",
        roomType: "living",
        shotType: "walkthrough",
        durationSec: 6,
        atlasModel: TOUR_MODEL,
        resolution: "480p",
        prompt: "Steadicam walkthrough of the living room.",
        estUsd: 0.02,
      },
      {
        shotId: "shot-bed",
        order: 2,
        roomId: "room-bed",
        roomLabel: "Bedroom",
        roomType: "bedroom",
        shotType: "reveal",
        durationSec: 6,
        atlasModel: TOUR_MODEL,
        resolution: "480p",
        prompt: "Threshold reveal of the bedroom.",
        estUsd: 0.02,
      },
      {
        shotId: "shot-kitchen",
        order: 3,
        roomId: "room-kitchen",
        roomLabel: "Kitchen",
        roomType: "kitchen",
        shotType: "detail",
        durationSec: 4,
        atlasModel: TOUR_MODEL,
        resolution: "480p",
        prompt: "Detail pass along the kitchen counter.",
        estUsd: 0.02,
      },
    ],
    totalEstUsd: 0.06,
  };
  const message = {
    id: "msg-tour-e2e",
    role: "assistant",
    parts: [
      {
        type: "tool-plan_tour",
        toolCallId: "call-tour-e2e",
        state: "output-available",
        input: {
          title: "Sunrise Loft",
          style: "real-estate",
          shots: [{ roomId: "room-living" }, { roomId: "room-bed" }, { roomId: "room-kitchen" }],
        },
        output,
      },
      { type: "text", text: "Plan is ready — press Generate all when you're happy with it." },
    ],
  };
  return { workspaceId: "e2e-tour", assets, rooms, messages: [message] };
}

test.describe("tour queue (dry-run seam)", () => {
  test("seeded tour → Generate all → every shot completes with $0.00 through the real polling path", async ({
    page,
  }) => {
    test.setTimeout(180_000); // 3 sequential shots × (~5s poll cadence) + load
    const guards = await installGuards(page);
    await mockAtlasSurface(page, { balance: "1.20" });
    await seedAndLoad(page, tourFixture());

    // The synthetic assistant tool-part renders as an interactive TourCard
    const generateAll = page.getByRole("button", { name: "Generate all (3)" });
    await expect(generateAll).toBeVisible();
    // Display-only balance chip: mocked $1.20 covers the $0.06 estimate
    await expect(page.getByText("covers ✓")).toBeVisible();

    await generateAll.click();

    // Every shot reaches completed through the REAL polling path (the status
    // mock holds each job for ≥3s, and the queue fires strictly sequentially).
    await expect
      .poll(
        async () => {
          const store = await readStore(page);
          if (!store) return false;
          const ws = activeWs(store);
          const tour = ws.tour;
          if (!tour) return false;
          return (
            tour.shots.length === 3 &&
            tour.shots.every((s) => s.status === "completed" && typeof s.jobId === "string")
          );
        },
        { timeout: 150_000, intervals: [2_000, 5_000] },
      )
      .toBe(true);

    const store = (await readStore(page))!;
    const ws = activeWs(store);
    const shots = ws.tour!.shots;
    expect(shots.map((s) => s.order)).toEqual([1, 2, 3]);
    // One distinct job per shot; every job terminal with the fixture take.
    const jobIds = shots.map((s) => s.jobId) as string[];
    expect(new Set(jobIds).size).toBe(3);
    for (const jobId of jobIds) {
      const job = ws.jobs.find((j) => j.id === jobId) as Record<string, unknown> | undefined;
      expect(job, `job ${jobId} linked from a shot`).toBeDefined();
      expect(job?.status).toBe("completed");
      expect(job?.costUsd).toBe(0);
      expect(job?.videoUrl).toBe("/fixtures/dryrun-take.mp4");
      expect(job?.renderMs as number).toBeGreaterThan(0);
      expect(String(job?.requestId).startsWith("dryrun-")).toBe(true);
    }
    // Costs copied onto the shots too (queue reconcile)
    expect(shots.every((s) => s.costUsd === 0)).toBe(true);

    // DOM: card shows the all-done state; each canvas take carries its $0.00
    // cost chip (VideoCard's "Actual amount charged" chip), and the canvas
    // header totals the spend.
    await expect(page.getByRole("button", { name: "tour queued" })).toBeVisible();
    await expect(page.getByText("✓ done")).toHaveCount(3);
    await expect(page.getByText("Spent $0.00")).toBeVisible();
    await expect(page.locator('span[title="Actual amount charged for this clip"]')).toHaveCount(3);
    await expect(page.locator('span[title="Actual amount charged for this clip"]')).toHaveText([
      "$0.00",
      "$0.00",
      "$0.00",
    ]);

    // Sequential queue invariant: submissions never overlap — each dry-run
    // job completes ≥3s after its submit, so consecutive submits must be
    // spaced apart (5s poll cadence lands this at ~5s; 2.5s is the floor).
    const times = guards.generateCallTimes;
    expect(times.length).toBe(3);
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1], "queue submitted shot i+1 before shot i settled").toBeGreaterThanOrEqual(
        2_500,
      );
    }

    // Zero real network: no billed attempts, no direct provider calls.
    expectNoRealNetwork(guards);
  });
});
