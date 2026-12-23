import { expect, test } from "@playwright/test";

/**
 * Tour export (spec §G / §I) — what can honestly run without billed media:
 *
 * EXPORT CONTRACT DECISION (documented for the report): TourPanel posts
 * {urls, title, titleCard} to /api/video/sequence. Two gates guard the
 * stitching path — z.httpUrl() on every clip AND ffmpeg's SSRF allowlist
 * (assertFetchableUrl: https-only, generation-CDN host suffixes). Dry-run
 * takes carry the RELATIVE /fixtures/dryrun-take.mp4, so exporting a dry-run
 * tour 400s deterministically — asserted verbatim below instead of papered
 * over with a route mock. Loopback media (localtest.me) also can't stitch
 * (not an allowed host), so true ffmpeg stitching stays a §I manual-smoke
 * step; the zod+allowlist schema contract for TourPanel's exact request
 * shape is proven by probing with an allowed-host url that fails at the
 * fetch boundary (500/502 — never 400).
 *
 * FOUND PRODUCT GAP: TourPanel (src/components/tour/TourPanel.tsx) is never
 * mounted by any component — there is no UI path to "Export tour". The UI
 * test is test.fixme with that reason; route-level contract tests cover the
 * panel's exact request shape.
 */

test.describe("tour export", () => {
  test("TourPanel's request shape passes zod + the host allowlist (fails at the media-fetch boundary)", async ({
    request,
  }) => {
    const res = await request.post("/api/video/sequence", {
      headers: { "Content-Type": "application/json" },
      data: {
        // TourPanel's exact shape: tour-ordered urls + opening title card.
        // Host is inside the allowlist (fal.media suffix) but the file does
        // not exist — the request must clear BOTH validation gates and die
        // fetching (500/502), proving the titleCard contract is accepted.
        urls: [
          "https://e2e-f9-nonexistent.fal.media/take-1.mp4",
          "https://e2e-f9-nonexistent.fal.media/take-2.mp4",
        ],
        title: "Sunrise Loft",
        titleCard: { title: "Sunrise Loft", subtitle: "2-bed loft", durationSec: 2 },
      },
      timeout: 60_000,
    });
    const status = res.status();
    expect(
      [500, 502],
      "schema+allowlist accepted; failure must be at the fetch boundary",
    ).toContain(status);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBeDefined();
  });

  test("exporting dry-run takes (relative fixture urls) fails with the deterministic 400", async ({
    request,
  }) => {
    const res = await request.post("/api/video/sequence", {
      headers: { "Content-Type": "application/json" },
      data: {
        urls: ["/fixtures/dryrun-take.mp4", "/fixtures/dryrun-take.mp4"],
        title: "Sunrise Loft",
        titleCard: { title: "Sunrise Loft" },
      },
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("Invalid sequence request.");
  });

  test("localhost media urls are rejected at the zod layer (the §F z.httpUrl gotcha)", async ({
    request,
  }) => {
    // z.httpUrl() requires a dotted hostname, so "localhost" never even
    // reaches the allowlist — deterministic 400, same as relative urls.
    const res = await request.post("/api/video/sequence", {
      headers: { "Content-Type": "application/json" },
      data: {
        urls: ["https://localhost:3000/fixtures/dryrun-take.mp4", "https://localhost:3000/fixtures/dryrun-take.mp4"],
        title: "Sunrise Loft",
      },
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("Invalid sequence request.");
  });

  test("non-allowlisted https hosts are rejected by the export SSRF guard", async ({ request }) => {
    const res = await request.post("/api/video/sequence", {
      headers: { "Content-Type": "application/json" },
      data: {
        urls: ["https://media.evil.example.com/take-1.mp4", "https://media.evil.example.com/take-2.mp4"],
        title: "Sunrise Loft",
      },
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/is not an allowed media host/);
  });

  test("relative fixture media is served same-origin (dry-run take playback path)", async ({
    request,
  }) => {
    // The seam's other half: /fixtures/dryrun-take.mp4 must be a real
    // build-time public asset (§K) so VideoCard playback works.
    const res = await request.get("/fixtures/dryrun-take.mp4");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/video\/mp4/);
    expect((await res.body()).length).toBeGreaterThan(100_000);
  });

  // ── found product gap (reported, not hotfixed — outside F9's file rights) ──
  test.fixme("TourPanel Export tour → download event", async () => {
    // TourPanel (src/components/tour/TourPanel.tsx) is never mounted by any
    // component — there is no UI path that opens it (spec §A.4/§G expects
    // one). Once wired: seed 2 completed jobs with allowlisted https
    // videoUrls + a tour, mock **/api/video/sequence → mp4 attachment, click
    // "Export tour (2)", expect a download event with an .mp4 filename.
  });
});
