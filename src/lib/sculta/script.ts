import "server-only";

/**
 * Sanitizer for director-authored Sculta-Pipe scripts before they are handed
 * to the sculta subprocess. Invariants only, per spec §D — the Sculta-Pipe
 * grammar itself belongs to sculta (and the floorplan-3d skill), not to us:
 *
 * 1. ≤ 40 KB.
 * 2. Printable ASCII + newlines only (CRLF is normalized to LF first).
 * 3. No `--` sequences at line starts (flag injection).
 * 4. Single root block: exactly one column-0 `name = ...` assignment. Trailing
 *    column-0 statements (section(...), assert ..., units(...)) are allowed.
 *
 * Fail-closed: any violation throws with the offending line number.
 */

export const MAX_SCRIPT_BYTES = 40 * 1024;

export class ScultaScriptError extends Error {
  constructor(
    message: string,
    readonly line?: number,
  ) {
    super(message);
    this.name = "ScultaScriptError";
  }
}

/**
 * A top-level assignment starts at column 0 with an identifier followed by a
 * single `=` (not ==, !=, <=, >=). Continuation lines (`| op(...)`) and
 * indented/wrapped named args never match, because they either start with a
 * non-identifier char or are indented.
 */
const TOP_LEVEL_ASSIGN_RE = /^[A-Za-z_]\w*\s*=(?![=>])/;

export function sanitizeScript(raw: string): string {
  if (typeof raw !== "string") {
    throw new ScultaScriptError("script must be a string.");
  }
  const script = raw.replace(/\r\n?/g, "\n");
  const bytes = Buffer.byteLength(script, "utf8");
  if (bytes > MAX_SCRIPT_BYTES) {
    throw new ScultaScriptError(
      `script is ${bytes} bytes — the limit is ${MAX_SCRIPT_BYTES} bytes (40 KB) of printable ASCII.`,
    );
  }

  const lines = script.split("\n");
  const assignments: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const code = line.charCodeAt(j);
      if (code < 0x20 || code > 0x7e) {
        throw new ScultaScriptError(
          code === 0x09
            ? `line ${lineNo}: tab character — scripts are printable ASCII only, indent with spaces.`
            : `line ${lineNo}: non-printable/non-ASCII character (code ${code}) — scripts are printable ASCII + newlines only.`,
          lineNo,
        );
      }
    }
    if (line.trimStart().startsWith("--")) {
      throw new ScultaScriptError(
        `line ${lineNo}: "--" at line start looks like a CLI flag and is not allowed.`,
        lineNo,
      );
    }
    if (TOP_LEVEL_ASSIGN_RE.test(line)) {
      assignments.push(lineNo);
    }
  }

  if (assignments.length === 0) {
    throw new ScultaScriptError(
      "script must define exactly one top-level root assignment (e.g. `floorplan = room1 | ...`).",
    );
  }
  if (assignments.length > 1) {
    throw new ScultaScriptError(
      `script must be a single root block — found ${assignments.length} top-level assignments; first extra at line ${assignments[1]}.`,
      assignments[1],
    );
  }

  return script;
}
