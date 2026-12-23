import { describe, expect, it } from "vitest";
import { MAX_SCRIPT_BYTES, sanitizeScript, ScultaScriptError } from "@/lib/sculta/script";

/**
 * sanitizeScript invariants (spec §D): fail-closed sanitizer for director-
 * authored Sculta-Pipe scripts before they reach the sculta subprocess.
 */

function expectScriptError(fn: () => unknown): ScultaScriptError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ScultaScriptError);
    return err as ScultaScriptError;
  }
  throw new Error("expected sanitizeScript to throw, but it returned");
}

const VALID = "floorplan = studio_flat | box(pos=[0,0,0], size=[8,6,2.7])";

describe("sanitizeScript", () => {
  it("passes a single-root script through unchanged", () => {
    expect(sanitizeScript(VALID)).toBe(VALID);
  });

  it("normalizes CRLF and CR to LF", () => {
    const out = sanitizeScript("floorplan = room1\r\n  | box()\r  | wall()");
    expect(out).not.toContain("\r");
    expect(out).toBe("floorplan = room1\n  | box()\n  | wall()");
  });

  it("rejects tab characters with the offending line number", () => {
    const err = expectScriptError(() => sanitizeScript("floorplan = room1\n\t| box()"));
    expect(err.message).toMatch(/line 2/);
    expect(err.message).toMatch(/tab/i);
    expect(err.line).toBe(2);
  });

  it("rejects `--` at line start (flag injection), even indented", () => {
    const top = expectScriptError(() => sanitizeScript("--eval\nfloorplan = room1"));
    expect(top.message).toMatch(/line 1/);
    expect(top.message).toMatch(/--/);
    const indented = expectScriptError(() =>
      sanitizeScript("floorplan = room1\n   --privileged"),
    );
    expect(indented.line).toBe(2);
  });

  it("rejects a second column-0 assignment, naming its line", () => {
    const err = expectScriptError(() =>
      sanitizeScript("floorplan = room1 | box()\nother = room2 | box()\nthird = room3"),
    );
    expect(err.message).toMatch(/3 top-level assignments/);
    expect(err.message).toMatch(/first extra at line 2/);
    expect(err.line).toBe(2);
  });

  it("allows trailing column-0 non-assignment statements (section/assert/units)", () => {
    expect(
      sanitizeScript(
        "floorplan = room1 | box()\nsection(\"plan\")\nassert(adjacent(room1, room2))\nunits(meters)",
      ),
    ).toContain("section(\"plan\")");
  });

  it("allows indented continuation lines and multi-line named args", () => {
    const out = sanitizeScript(
      "floorplan = room1\n  | box(\n    pos=[0,0,0],\n    size=[4,3,2.5]\n  )",
    );
    expect(out).toContain("  | box(");
    expect(out).toContain("size=[4,3,2.5]");
  });

  it("requires exactly one root assignment", () => {
    const none = expectScriptError(() => sanitizeScript("  | box()\n  | wall()"));
    expect(none.message).toMatch(/exactly one top-level root assignment/i);
    // `==`, `<=`, `>=`, `!=` are comparisons, not assignments
    const comparison = expectScriptError(() => sanitizeScript("floorplan == 1"));
    expect(comparison.message).toMatch(/exactly one top-level root assignment/i);
  });

  it("rejects non-printable and non-ASCII characters with the code", () => {
    const err = expectScriptError(() => sanitizeScript("floorplan = räume"));
    expect(err.message).toMatch(/line 1/);
    expect(err.message).toMatch(/non-printable|non-ASCII/i);
    const ctrl = expectScriptError(() => sanitizeScript("floorplan = room1\u0000"));
    expect(ctrl.message).toMatch(/code 0\)/);
  });

  it("enforces the 40 KB byte cap at the boundary", () => {
    const base = "floorplan = room1";
    const pad = " ".repeat(MAX_SCRIPT_BYTES - Buffer.byteLength(base, "utf8"));
    expect(Buffer.byteLength(base + pad, "utf8")).toBe(MAX_SCRIPT_BYTES);
    expect(sanitizeScript(base + pad)).toHaveLength(MAX_SCRIPT_BYTES); // exactly 40 KB passes

    const err = expectScriptError(() => sanitizeScript(`${base} ${pad}`)); // 1 byte over
    expect(err.message).toMatch(/bytes — the limit is/);
  });

  it("fails closed on non-string input", () => {
    expectScriptError(() => sanitizeScript(123 as unknown as string));
    expectScriptError(() => sanitizeScript(null as unknown as string));
  });
});
