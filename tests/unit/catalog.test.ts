import { describe, expect, it } from "vitest";
import {
  compareModels,
  familyLabel,
  familyRank,
  modeBoost,
  parseModel,
} from "@/lib/atlas/catalog";

/**
 * Catalog ranker goldens (spec §H / §I). No model ids are hardcoded in the
 * sort itself — these goldens pin the CONTRACT: family band → version desc →
 * variant tier → mode, with unknown families falling to `more` (version-sorted).
 */

/** Same selection rule as atlasResolvedAuto (client.ts): first i2v id. */
function resolvedAutoOf(ids: string[]): string | null {
  const sorted = [...ids].sort(compareModels);
  return sorted.find((id) => id.toLowerCase().endsWith("/image-to-video")) ?? null;
}

describe("parseModel", () => {
  it("parses family, version tuple and strips the org prefix", () => {
    expect(parseModel("bytedance/seedance-2.6/image-to-video")).toEqual({
      family: "seedance",
      version: [2, 6],
      variant: "",
    });
    // Real Atlas id shape (verified against the live catalog): org/name/mode —
    // the org strip must leave the version in the name segment.
    expect(parseModel("kwaivgi/kling-v4.5-preview/image-to-video")).toEqual({
      family: "kling",
      version: [4, 5],
      variant: "preview",
    });
    expect(parseModel("pixverse/v7/image-to-video")).toMatchObject({
      family: "pixverse",
      version: [7],
    });
    expect(parseModel("veo3.1")).toMatchObject({ family: "veo", version: [3, 1] });
  });

  it("maps the MiniMax h3 token to version 3.0 and hailuo-2.3 to 2.3", () => {
    expect(parseModel("minimax/h3-standard")).toMatchObject({ family: "minimax", version: [3, 0] });
    expect(parseModel("minimax-h3")).toMatchObject({ family: "minimax", version: [3, 0] });
    expect(parseModel("minimax/hailuo-2.3/text-to-video")).toMatchObject({
      family: "minimax",
      version: [2, 3],
    });
    // h3 (3.0) outranks hailuo-2.3 (2.3) on version desc.
    expect(compareModels("minimax/h3-standard", "minimax/hailuo-2.3/text-to-video")).toBeLessThan(0);
  });

  it("detects variant tokens word-bounded (minimax is not mini)", () => {
    expect(parseModel("minimax/hailuo-2.3/text-to-video").variant).toBe("");
    expect(parseModel("pixverse-v4-pro")).toMatchObject({ variant: "pro" });
    expect(parseModel("kling-v2-fast")).toMatchObject({ variant: "fast" });
  });

  it("falls back to the `more` family for unknown ids — still version-parsed", () => {
    expect(parseModel("acme-cinema-9")).toEqual({
      family: "more",
      version: [9],
      variant: "",
    });
    // org-prefixed unknown family parses the version from the name segment
    expect(parseModel("acme/cinema-9/text-to-video")).toMatchObject({
      family: "more",
      version: [9],
    });
    expect(parseModel("totally-unparseable")).toMatchObject({ family: "more", version: [] });
  });
});

describe("compareModels goldens", () => {
  it("seedance-2.6 ranks above seedance-2.5", () => {
    expect(compareModels("bytedance/seedance-2.6/image-to-video", "bytedance/seedance-2.5/image-to-video")).toBeLessThan(0);
  });

  it("a brand-new generation floats up with zero code changes (seedance-2.7)", () => {
    const ids = [
      "bytedance/seedance-2.6/image-to-video",
      "bytedance/seedance-2.7/image-to-video",
      "bytedance/seedance-2.5/image-to-video",
    ];
    const sorted = [...ids].sort(compareModels);
    expect(sorted[0]).toBe("bytedance/seedance-2.7/image-to-video");
  });

  it("kling-v4.5-preview: above older versions, below same-version base", () => {
    const sorted = [
      "kwaivgi/kling-v3/image-to-video",
      "kwaivgi/kling-v4.5-preview/image-to-video",
      "kwaivgi/kling-v4.5/image-to-video",
    ].sort(compareModels);
    expect(sorted).toEqual([
      "kwaivgi/kling-v4.5/image-to-video",
      "kwaivgi/kling-v4.5-preview/image-to-video",
      "kwaivgi/kling-v3/image-to-video",
    ]);
  });

  it("unknown families land in `more`, sorted by parsed version, below every known band", () => {
    expect(familyRank("more")).toBe(11);
    // version order inside the catch-all band
    expect(compareModels("acme-cinema-9", "acme-cinema-4")).toBeLessThan(0);
    // …but never above the seedance band, however high its version
    expect(compareModels("bytedance/seedance-1.0/image-to-video", "acme-cinema-99")).toBeLessThan(0);
  });

  it("variant tiers order base > pro > fast > flash > lite within one version", () => {
    const sorted = [
      "pixverse/v7-lite/text-to-video",
      "pixverse/v7/text-to-video",
      "pixverse/v7-flash/text-to-video",
      "pixverse/v7-pro/text-to-video",
      "pixverse/v7-fast/text-to-video",
    ].sort(compareModels);
    expect(sorted).toEqual([
      "pixverse/v7/text-to-video",
      "pixverse/v7-pro/text-to-video",
      "pixverse/v7-fast/text-to-video",
      "pixverse/v7-flash/text-to-video",
      "pixverse/v7-lite/text-to-video",
    ]);
  });

  it("modeBoost breaks same family+version ties: i2v > t2v", () => {
    expect(modeBoost("bytedance/seedance-2.6/image-to-video")).toBe(30);
    expect(modeBoost("bytedance/seedance-2.6/text-to-video")).toBe(20);
    const sorted = [
      "bytedance/seedance-2.6/text-to-video",
      "bytedance/seedance-2.6/image-to-video",
    ].sort(compareModels);
    expect(sorted[0]).toBe("bytedance/seedance-2.6/image-to-video");
  });

  it("family bands preserve the picker group order (seedance 1 → more 11)", () => {
    expect(familyRank("seedance")).toBe(1);
    expect(familyRank("kling")).toBe(2);
    expect(familyRank("wan")).toBe(3);
    expect(familyRank("veo")).toBe(4);
    expect(familyRank("minimax")).toBe(5);
    expect(familyRank("grok")).toBe(6);
    expect(familyLabel("seedance")).toBe("Seedance · ByteDance");
    expect(familyLabel("more")).toBe("PixVerse · Meta · More");
  });

  it("sorts a realistic mixed catalog into the documented band order", () => {
    const ids = [
      "pixverse/v4.5/text-to-video",
      "bytedance/seedance-2.5/text-to-video",
      "kwaivgi/kling-v2.1-master/image-to-video",
      "minimax/hailuo-2.3/text-to-video",
      "bytedance/seedance-2.6/image-to-video",
      "google/veo3.1/image-to-video",
      "bytedance/seedance-2.6/text-to-video",
    ];
    const sorted = [...ids].sort(compareModels);
    const family = (id: string) => parseModel(id).family;
    // seedance band first (2.6 i2v, 2.6 t2v, then 2.5), then kling, veo, minimax, pixverse…
    expect(family(sorted[0])).toBe("seedance");
    expect(sorted[0]).toBe("bytedance/seedance-2.6/image-to-video");
    const bands = sorted.map((id) => familyRank(family(id)));
    expect([...bands].sort((a, b) => a - b)).toEqual(bands); // monotonic non-decreasing
  });
});

describe("resolvedAuto-style i2v selection", () => {
  it("is always the top-ranked image-to-video id", () => {
    expect(
      resolvedAutoOf([
        "bytedance/seedance-2.6/text-to-video",
        "bytedance/seedance-2.5/image-to-video",
        "bytedance/seedance-2.6/image-to-video",
        "kling-v4.5/image-to-video",
      ]),
    ).toBe("bytedance/seedance-2.6/image-to-video");
  });

  it("returns null when the catalog has no i2v model", () => {
    expect(resolvedAutoOf(["bytedance/seedance-2.6/text-to-video", "pixverse-v4"])).toBeNull();
  });

  it("a newer i2v flagship displaces the previous Auto automatically", () => {
    const before = resolvedAutoOf(["bytedance/seedance-2.6/image-to-video"]);
    const after = resolvedAutoOf([
      "bytedance/seedance-2.6/image-to-video",
      "bytedance/seedance-2.7/image-to-video",
    ]);
    expect(before).toBe("bytedance/seedance-2.6/image-to-video");
    expect(after).toBe("bytedance/seedance-2.7/image-to-video");
  });
});
