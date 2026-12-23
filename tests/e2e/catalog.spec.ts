import { expect, test } from "@playwright/test";
import {
  ATLAS_KEY,
  expectNoRealNetwork,
  installGuards,
  seedAndLoad,
} from "./helpers";

/**
 * Catalog intelligence (spec §H / §I): the live FREE catalog endpoint —
 * GET /api/atlas/models returns the version-ranked model list plus
 * `resolvedAuto` (the top-ranked image-to-video id). The ModelPicker renders
 * the Auto option without crashing against the live catalog.
 *
 * This spec intentionally does NOT mock the Atlas surface: the models list
 * is a free endpoint (no billing) fetched server-side with the dev server's
 * configured key. It skips cleanly when no key exists.
 */

test.describe("catalog", () => {
  test("GET /api/atlas/models returns resolvedAuto equal to the top image-to-video model", async ({
    request,
  }) => {
    const res = await request.get("/api/atlas/models", {
      headers: { "x-kino-atlas": ATLAS_KEY },
      timeout: 45_000, // cold catalog fetch upstream
    });
    if (res.status() === 503) {
      test.skip(true, "no Atlas key configured on the dev server — live catalog unavailable");
    }
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      models?: Array<{ id: string; group?: string }>;
      resolvedAuto?: { id: string } | null;
      error?: string;
    };
    expect(body.error).toBeUndefined();
    const models = body.models ?? [];
    expect(models.length, "live video catalog should not be empty").toBeGreaterThan(0);

    // resolvedAuto present and consistent with the ranked models array
    const firstI2v = models.find((m) => m.id.toLowerCase().endsWith("/image-to-video"));
    expect(firstI2v, "catalog contains at least one i2v model").toBeDefined();
    expect(body.resolvedAuto, "resolvedAuto is present").not.toBeNull();
    expect(body.resolvedAuto?.id).toBe(firstI2v?.id);
    expect(models.some((m) => m.id === body.resolvedAuto?.id)).toBe(true);

    // Grouping: every model carries a display group (family labels)
    expect(models.every((m) => typeof m.group === "string" && m.group.length > 0)).toBe(true);
  });

  test("ModelPicker shows the Auto option against the live catalog without crashing", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    const guards = await installGuards(page);
    await seedAndLoad(page, { workspaceId: "e2e-catalog" });

    // Trigger label: "Auto" until a catalog lands, then the engine count title.
    const trigger = page.locator('button[title^="Video engine"]');
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveText(/Auto/);

    // Live catalog fetched server-side (free) — the picker gains the ranked
    // groups. Wait for the loaded title, then open the listbox.
    await expect(trigger).toHaveAttribute("title", /live Atlas models/, { timeout: 45_000 });
    await trigger.click();
    const listbox = page.getByRole("listbox", { name: "Video models" });
    await expect(listbox).toBeVisible();
    // Pinned Auto row + the Seedance family band from the live catalog
    await expect(listbox.getByText("Pinned")).toBeVisible();
    await expect(listbox.getByText("Seedance · ByteDance").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();

    expect(pageErrors, "no client exceptions while rendering the catalog").toEqual([]);
    expectNoRealNetwork(guards);
  });
});
