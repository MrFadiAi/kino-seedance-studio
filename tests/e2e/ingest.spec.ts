import { expect, test } from "@playwright/test";
import {
  TINY_PNG,
  activeWs,
  expectNoRealNetwork,
  installGuards,
  mockAtlasSurface,
  readStore,
  seedAndLoad,
} from "./helpers";

/**
 * Property ingest flow (spec §A.1 / §I): canvas empty state → "List a
 * property" → 3 photos via the real file input → filename-derived room-type
 * chips → manual chip correction → save → rooms in the store.
 * /api/seedance/upload is mocked at the browser — no real hosting.
 */
test.describe("property ingest", () => {
  test("drop 3 photos → label rooms → rooms appear in the workspace", async ({ page }) => {
    const guards = await installGuards(page);
    await mockAtlasSurface(page);

    let uploadCount = 0;
    const hostedUrls: string[] = [];
    await page.route("**/api/seedance/upload", async (route) => {
      uploadCount += 1;
      const url = `https://files.localtest.me/e2e-room-${uploadCount}.jpg`;
      hostedUrls.push(url);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ url }),
      });
    });

    // The fixture is PRE-PIVOT (no rooms/tour/model3d keys) — assert merge()
    // backfills all three before touching the UI (spec §B migration).
    await seedAndLoad(page, { workspaceId: "e2e-ingest" });
    const store = await readStore(page);
    expect(store).not.toBeNull();
    const ws = activeWs(store!);
    expect(Array.isArray(ws.rooms)).toBe(true);
    expect(ws.rooms).toEqual([]);
    expect(ws.tour).toBeNull();
    expect(ws.model3d).toBeNull();
    expect(ws.editProject).toBeDefined(); // also backfilled for pre-pivot state

    // Empty-canvas entry point (only offered while rooms are empty)
    const listButton = page.getByRole("button", { name: /List a property/i });
    await expect(listButton).toBeVisible();
    await listButton.click();
    const dialog = page.getByRole("dialog", { name: "List a property" });
    await expect(dialog).toBeVisible();

    // Real file input with 3 generated PNGs — filenames drive the type guess
    await dialog.locator('input[type="file"]').setInputFiles([
      { name: "living-room.png", mimeType: "image/png", buffer: TINY_PNG },
      { name: "bedroom-2.png", mimeType: "image/png", buffer: TINY_PNG },
      { name: "kitchen-island.png", mimeType: "image/png", buffer: TINY_PNG },
    ]);

    // Draft cards appear once each upload resolves (mocked hosting)
    const labelInputs = dialog.locator('input[aria-label^="Label for"]');
    await expect(labelInputs).toHaveCount(3);

    // Filename-derived defaults are preselected on the chips
    const chipOf = (file: string, label: string) =>
      dialog
        .locator(`[title="${file}"] [role="group"] button`, { hasText: label })
        .first();
    await expect(chipOf("living-room.png", "Living")).toHaveAttribute("aria-pressed", "true");
    await expect(chipOf("bedroom-2.png", "Bedroom")).toHaveAttribute("aria-pressed", "true");
    await expect(chipOf("kitchen-island.png", "Kitchen")).toHaveAttribute("aria-pressed", "true");

    // Manual correction: bedroom → bath via the chip selector
    await chipOf("bedroom-2.png", "Bath").click();
    await expect(chipOf("bedroom-2.png", "Bath")).toHaveAttribute("aria-pressed", "true");
    await expect(chipOf("bedroom-2.png", "Bedroom")).toHaveAttribute("aria-pressed", "false");

    // Save
    await dialog.getByRole("button", { name: "Save rooms" }).click();
    await expect(dialog.getByText("Rooms saved")).toBeVisible();
    await expect(dialog.getByText(/3 rooms added/)).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();

    // Rooms + hosted assets landed in the store
    await expect
      .poll(async () => activeWs((await readStore(page))!).rooms.length)
      .toBe(3);
    const saved = activeWs((await readStore(page))!);
    expect(saved.rooms.map((r) => r.type)).toEqual(["living", "bath", "kitchen"]);
    expect(saved.rooms.map((r) => r.label)).toEqual(["Living Room", "Bedroom 2", "Kitchen Island"]);
    for (const room of saved.rooms) {
      expect(room.anchorAssetId).toBeDefined();
      expect(room.photoAssetIds).toEqual([room.anchorAssetId]);
    }
    expect(saved.assets).toHaveLength(3);
    expect(saved.assets.every((a) => typeof a.url === "string" && hostedUrls.includes(a.url as string))).toBe(true);

    // The intake entry is gated off once rooms exist (roomCount === 0 gate)
    await expect(listButton).toBeHidden();
    await expect(page.getByText("Your screening canvas")).toBeVisible();

    expectNoRealNetwork(guards);
    expect(uploadCount).toBe(3);
  });
});
