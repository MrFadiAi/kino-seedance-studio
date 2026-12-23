import { expect, type Page } from "@playwright/test";

/**
 * E2E shared helpers (spec §I): localStorage seeding for the zustand persist
 * store ("kino-studio-v1"), billing guard rails, and browser-level mocks for
 * the free Atlas surface endpoints (models/quote/balance) so non-catalog
 * specs never touch the real Atlas API.
 */

export const ATLAS_KEY = "test-key-1234567890";
export const PERSIST_KEY = "kino-studio-v1";

/** Canonical 1×1 PNG — small enough for fixtures, valid for createImageBitmap. */
export const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
export const TINY_PNG = Buffer.from(TINY_PNG_DATA_URL.replace(/^data:[^,]+,/, ""), "base64");

/** settings fixture — dryRun on: the client itself sends x-kino-dry-run: 1. */
export const DRY_RUN_SETTINGS = {
  agentKey: "",
  agentBaseUrl: "",
  agentModel: "",
  muapiKey: "",
  atlasKey: ATLAS_KEY,
  videoModel: "auto",
  videoDuration: "auto",
  videoResolution: "auto",
  videoAudio: false,
  autoQA: false,
  dryRun: true,
};

export interface SeedWorkspace {
  workspaceId: string;
  name?: string;
  assets?: unknown[];
  rooms?: unknown[];
  tour?: unknown;
  jobs?: unknown[];
  messages?: unknown[];
}

/**
 * Build the persisted zustand payload. rooms/tour/model3d/folders/editProject
 * are deliberately OMITTED unless supplied — pre-pivot shape — so specs that
 * seed them exercise the exact merge() backfill path (spec §B migration).
 */
export function persistedFixture(opts: SeedWorkspace): { state: unknown; version: number } {
  const now = Date.now();
  const workspace: Record<string, unknown> = {
    id: opts.workspaceId,
    name: opts.name ?? "E2E Property",
    createdAt: now,
    updatedAt: now,
    messages: opts.messages ?? [],
    jobs: opts.jobs ?? [],
    knowledge: [],
    assets: opts.assets ?? [],
  };
  if (opts.rooms !== undefined) workspace.rooms = opts.rooms;
  if (opts.tour !== undefined) workspace.tour = opts.tour;
  return {
    state: {
      workspaces: [workspace],
      activeWorkspaceId: opts.workspaceId,
      selectedJobId: null,
      editorCollapsed: false,
      dismissedJobIds: [],
      activeSkillId: null,
      activeTab: "studio",
      settings: DRY_RUN_SETTINGS,
    },
    version: 0,
  };
}

/** Seed localStorage BEFORE any app script runs, then load the studio. */
export async function seedAndLoad(page: Page, opts: SeedWorkspace): Promise<void> {
  await page.addInitScript(
    ({ key, fixture }) => {
      window.localStorage.setItem(key, JSON.stringify(fixture));
    },
    { key: PERSIST_KEY, fixture: persistedFixture(opts) },
  );
  await page.goto("/");
  // Wait for the store to hydrate from the seeded fixture before asserting.
  await expect
    .poll(async () => {
      const store = await readStore(page);
      return store?.settings?.dryRun === true && store?.activeWorkspaceId === opts.workspaceId;
    })
    .toBe(true);
}

// ── store introspection (the __kino debug bridge, store.ts) ─────────────────

export interface KinoStore {
  settings: Record<string, unknown>;
  activeWorkspaceId: string;
  workspaces: Array<{
    id: string;
    name: string;
    rooms: Array<Record<string, unknown>>;
    tour: { id: string; shots: Array<Record<string, unknown>> } | null;
    model3d: unknown;
    jobs: Array<Record<string, unknown>>;
    assets: Array<Record<string, unknown>>;
    messages: Array<Record<string, unknown>>;
    editProject?: Record<string, unknown>;
  }>;
}

export async function readStore(page: Page): Promise<KinoStore | null> {
  return page.evaluate(() => {
    const kino = (window as unknown as { __kino?: { get?: () => unknown } }).__kino;
    return (kino?.get?.() ?? null) as KinoStore | null;
  });
}

export function activeWs(store: KinoStore): KinoStore["workspaces"][number] {
  return store.workspaces.find((w) => w.id === store.activeWorkspaceId) ?? store.workspaces[0];
}

// ── guard rails: a billed attempt fails the test loudly (spec §I) ───────────

export interface GuardReport {
  /** Browser requests to api.atlascloud.ai — must ALWAYS be empty. */
  atlascloudHits: string[];
  /** /api/atlas/generate POSTs without x-kino-dry-run: 1 — must be empty. */
  billedAttempts: Array<{ url: string; headers: Record<string, string> }>;
  /** Wall-clock times of dry-run generate POSTs (sequentiality check). */
  generateCallTimes: number[];
}

export async function installGuards(page: Page): Promise<GuardReport> {
  const report: GuardReport = { atlascloudHits: [], billedAttempts: [], generateCallTimes: [] };
  await page.route("**/api.atlascloud.ai/**", (route) => {
    report.atlascloudHits.push(route.request().url());
    return route.abort();
  });
  await page.route("**/api/atlas/generate", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    report.generateCallTimes.push(Date.now());
    if (req.headers()["x-kino-dry-run"] === "1") return route.fallback();
    report.billedAttempts.push({ url: req.url(), headers: req.headers() });
    return route.abort();
  });
  return report;
}

export function expectNoRealNetwork(guards: GuardReport): void {
  expect(guards.billedAttempts, "a generation POST without x-kino-dry-run was attempted").toEqual([]);
  expect(guards.atlascloudHits, "the browser called api.atlascloud.ai directly").toEqual([]);
}

// ── browser-level mocks for the FREE Atlas surface endpoints ────────────────

/**
 * Intercept /api/atlas/{models,quote,balance} in the browser so the dev
 * server never proxies to the real Atlas API during UI specs. catalog.spec
 * deliberately does NOT install this — it exercises the live free catalog.
 */
export async function mockAtlasSurface(page: Page, opts: { balance?: string } = {}): Promise<void> {
  await page.route("**/api/atlas/models", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        models: [
          {
            id: "bytedance/seedance-2.6/image-to-video",
            displayName: "Seedance 2.6 · I2V",
            group: "Seedance · ByteDance",
            price: "$0.20/req",
          },
          {
            id: "bytedance/seedance-2.6/text-to-video",
            displayName: "Seedance 2.6 · T2V",
            group: "Seedance · ByteDance",
            price: "$0.18/req",
          },
        ],
        resolvedAuto: {
          id: "bytedance/seedance-2.6/image-to-video",
          displayName: "Seedance 2.6 · I2V",
          group: "Seedance · ByteDance",
        },
      }),
    }),
  );
  await page.route("**/api/atlas/quote", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ quote: null }),
    }),
  );
  await page.route("**/api/atlas/balance*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        available: opts.balance ?? "1.20",
        cash: opts.balance ?? "1.20",
        bonus: "0.00",
      }),
    }),
  );
}
