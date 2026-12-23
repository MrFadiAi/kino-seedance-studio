import { describe, expect, it } from "vitest";

/**
 * Dry-run id format contract (spec §F.2) between the two halves of the seam:
 *
 * - `POST /api/atlas/generate` (x-kino-dry-run) mints
 *   `dryrun-${Date.now().toString(36)}` (verbatim from the route source).
 * - `GET /api/atlas/status` decodes with /^dryrun-([0-9a-z]+)$/i and
 *   Number.parseInt(m[1], 36); <3s old → "rendering", else completed.
 *
 * The route pair is exercised end-to-end by tests/e2e/tour-queue.spec.ts
 * through the real polling path; this unit test pins the format contract the
 * two routes share (encode + decode + the 3s decision boundary).
 */

// ── verbatim contract from the route sources ────────────────────────────────
const encodeDryrunId = (ms: number): string => `dryrun-${ms.toString(36)}`;
const STATUS_DRYRUN_RE = /^dryrun-([0-9a-z]+)$/i; // atlas/status/route.ts:26
function decodeDryrunMs(id: string): number {
  const m = STATUS_DRYRUN_RE.exec(id);
  return m ? Number.parseInt(m[1], 36) : Number.NaN;
}
const isRendering = (id: string, now = Date.now()): boolean =>
  Number.isFinite(decodeDryrunMs(id)) && now - decodeDryrunMs(id) < 3_000;

describe("dry-run id round-trip", () => {
  it("encode → decode restores the submit ms exactly", () => {
    for (const ms of [Date.now(), 0, 1, 1766457600000, Number.MAX_SAFE_INTEGER]) {
      expect(decodeDryrunMs(encodeDryrunId(ms))).toBe(ms);
    }
  });

  it("the generate route's mint format always matches the status route's regex", () => {
    for (let i = 0; i < 25; i++) {
      const id = `dryrun-${(Date.now() + i * 1000).toString(36)}`;
      expect(STATUS_DRYRUN_RE.test(id)).toBe(true);
      expect(decodeDryrunMs(id)).toBe(Date.now() + i * 1000);
    }
  });

  it("ids are compact, lowercase-base36, and stable in length for current epochs", () => {
    const id = encodeDryrunId(Date.now());
    expect(id).toMatch(/^dryrun-[0-9a-z]{8}$/); // ~10^12 ms → 8 base36 digits today
  });

  it("non-dryrun prediction ids fall through to the real provider path", () => {
    for (const real of ["pred_abc123", "01J9X7ZQ4M", "abc-def-ghi", "", "dryrun", "dryrun-", "x-dryrun-123"]) {
      expect(STATUS_DRYRUN_RE.test(real)).toBe(false);
      expect(Number.isNaN(decodeDryrunMs(real))).toBe(true);
    }
  });

  it("fresh ids read as rendering; ids ≥3s old read as completed (decision boundary)", () => {
    const fresh = encodeDryrunId(Date.now());
    expect(isRendering(fresh)).toBe(true);

    const old = encodeDryrunId(Date.now() - 3_000);
    expect(isRendering(old)).toBe(false);

    // just inside the window
    expect(isRendering(encodeDryrunId(Date.now() - 2_999))).toBe(true);
  });
});
