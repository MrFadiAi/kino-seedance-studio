import "server-only";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/**
 * sculta (github.com/wrong-nebula/sculta) — pure-Rust headless 3D modeling CLI.
 *
 * GPL-3.0 isolation: sculta is invoked STRICTLY as a subprocess via the npm
 * package `sculta-3d`; nothing from it is imported in-process and it is never
 * added to package.json. Producer input (the Sculta-Pipe script) reaches the
 * CLI through a temp FILE, never as an argv/shell string — every invocation
 * below is fixed argv via execFile.
 *
 * Flag spellings pinned against sculta 0.4.7 (`sculta --help` + README
 * quickstart, 2026-12-23):
 *   sculta eval --scene --strict --view iso --out room.glb --render preview.png plan.pipe
 * - `--scene` is REQUIRED for multi-part scripts (room floorplans): without it
 *   only the last-modified part is exported.
 * - `--view iso` renders a single dollhouse angle (default `quad` would emit a
 *   4-view contact sheet — wrong for the preview grid).
 * - `--strict` is already the CLI default; passed explicitly for pinning.
 * - PNG render happens in the same pass as the GLB (`--render`), so the
 *   §K "GLB-only fallback" is not needed.
 *
 * Windows spawn reality (verified on Node v24.13.1, 2026-12-23):
 * spawning `npx.cmd` via execFile throws EINVAL (Node ≥ 18.20 refuses .cmd
 * without shell, and shell interpolation is banned here). Instead we spawn
 * node.exe with npm's bundled npx-cli.js — the same resolution the official
 * `npx` sh shim performs (npm-prefix.js → global prefix). This also sidesteps
 * a corrupted Program-Files npm tree observed in the wild.
 */

const VERSION_TIMEOUT_MS = 60_000;
const EVAL_TIMEOUT_MS = 120_000;
const MAX_LOG_BUFFER = 16 * 1024 * 1024;

export class ScultaError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "ScultaError";
  }
}

/** How to launch npx: node.exe + a resolved npx-cli.js, or bare `npx` on POSIX. */
interface NpxCommand {
  file: string;
  /** argv prefix before the sculta args (e.g. the npx-cli.js path). */
  prefixArgs: string[];
}

let cachedCommand: NpxCommand | null = null;
let cachedVersion: string | null = null;
let ensuring: Promise<string> | null = null;

interface RunResult {
  stdout: string;
  stderr: string;
}

function run(
  file: string,
  args: string[],
  opts: { cwd?: string; timeout: number },
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        cwd: opts.cwd,
        timeout: opts.timeout,
        maxBuffer: MAX_LOG_BUFFER,
        windowsHide: true,
        // Environment is inherited (normal `npx` behavior): npm needs the
        // standard Windows env (LOCALAPPDATA/APPDATA/SystemRoot) to resolve
        // its cache and global prefix. Producer request data never enters env
        // or argv — isolation comes from fixed argv + the script-as-temp-file.
        // NODE_ENV keeps the repo's augmented ProcessEnv type happy when a
        // caller ever narrows env explicitly.
        env: {
          ...process.env,
          NODE_ENV: process.env.NODE_ENV ?? "production",
        },
      },
      (err: Error | null, stdout: string | Buffer, stderr: string | Buffer) => {
        if (err) {
          const e = err as NodeJS.ErrnoException & {
            killed?: boolean;
            stdout?: string;
            stderr?: string;
          };
          reject(Object.assign(e, { stdout: String(stdout), stderr: String(stderr) }));
        } else {
          resolve({ stdout: String(stdout), stderr: String(stderr) });
        }
      },
    );
  });
}

function stderrTail(stderr: string, max = 300): string {
  const s = stderr.trim();
  return s.length <= max ? s : `…${s.slice(-(max - 1))}`;
}

/**
 * Locate npx without a shell. Windows: node.exe + npm's bundled npx-cli.js,
 * resolved via npm-prefix.js exactly like the official `npx` sh shim (the
 * global-prefix npm copy takes priority — the copy next to node.exe can be
 * damaged on some machines). POSIX: the lib/node_modules copy, else bare npx.
 */
async function resolveNpxCommand(): Promise<NpxCommand> {
  const execDir = dirname(process.execPath);
  if (process.platform === "win32") {
    const candidates: string[] = [];
    const npmPrefixJs = join(execDir, "node_modules", "npm", "bin", "npm-prefix.js");
    if (existsSync(npmPrefixJs)) {
      try {
        const { stdout } = await run(process.execPath, [npmPrefixJs], {
          timeout: 15_000,
        });
        const prefix = stdout.trim();
        if (prefix) candidates.push(join(prefix, "node_modules", "npm", "bin", "npx-cli.js"));
      } catch {
        // fall through to the execDir candidate
      }
    }
    candidates.push(join(execDir, "node_modules", "npm", "bin", "npx-cli.js"));
    const cli = candidates.find((c) => existsSync(c));
    if (cli) return { file: process.execPath, prefixArgs: [cli] };
    throw new ScultaError(
      "sculta cannot run: npm's npx-cli.js was not found next to the Node installation. " +
        "Ensure Node.js/npm are installed on PATH, then retry.",
      503,
    );
  }
  const posixCli = join(execDir, "..", "lib", "node_modules", "npm", "bin", "npx-cli.js");
  if (existsSync(posixCli)) return { file: process.execPath, prefixArgs: [posixCli] };
  return { file: "npx", prefixArgs: [] };
}

/**
 * Verify sculta is runnable and return its version string (e.g. "sculta 0.4.7").
 * Cached for the process lifetime; only successful checks are cached so a
 * transient failure retries on the next request. Concurrent callers share one
 * in-flight check.
 */
export async function ensureSculta(): Promise<string> {
  if (cachedVersion) return cachedVersion;
  if (!ensuring) {
    ensuring = (async () => {
      cachedCommand ??= await resolveNpxCommand();
      let res: RunResult;
      try {
        res = await run(
          cachedCommand.file,
          [...cachedCommand.prefixArgs, "-y", "sculta-3d", "--version"],
          { timeout: VERSION_TIMEOUT_MS },
        );
      } catch (err) {
        const e = err as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
        if (e.killed) {
          throw new ScultaError(
            "sculta version check timed out — npx may be cold-starting. Retry once, then check `npx -y sculta-3d --version` manually.",
            504,
            stderrTail(e.stderr ?? ""),
          );
        }
        throw new ScultaError(
          "sculta CLI not available — run `npx -y sculta-3d --version` to install/verify.",
          503,
          stderrTail(e.stderr ?? ""),
        );
      }
      const version = res.stdout.trim();
      if (!version) {
        throw new ScultaError(
          "sculta CLI not available — `sculta-3d --version` produced no output.",
          503,
          stderrTail(res.stderr),
        );
      }
      cachedVersion = version;
      return version;
    })().finally(() => {
      ensuring = null;
    });
  }
  return ensuring;
}

export interface EvalResult {
  glb: Buffer;
  png: Buffer | null;
  /** Combined stdout+stderr from the sculta eval run. */
  log: string;
}

/**
 * Evaluate a Sculta-Pipe script into GLB + studio-preview PNG artifacts.
 *
 * The script is written to plan.pipe inside a fresh temp dir
 * (os.tmpdir()/kino-sculta/<id>/) and passed to the CLI as a FILE argument —
 * producer input never touches argv or a shell. Outputs are read into memory
 * before the temp dir is removed in `finally`.
 */
export async function evalScript(script: string, dir?: string): Promise<EvalResult> {
  await ensureSculta(); // resolves + caches the npx command on first use
  const cmd = cachedCommand as NpxCommand;
  const workDir = dir ?? join(tmpdir(), "kino-sculta", randomUUID());
  await mkdir(workDir, { recursive: true });
  await writeFile(join(workDir, "plan.pipe"), script, "utf8");
  try {
    let res: RunResult;
    try {
      res = await run(
        cmd.file,
        [
          ...cmd.prefixArgs,
          "-y", "sculta-3d",
          "eval",
          "--scene",
          "--strict",
          "--view", "iso",
          "--out", "room.glb",
          "--render", "preview.png",
          "plan.pipe",
        ],
        { cwd: workDir, timeout: EVAL_TIMEOUT_MS },
      );
    } catch (err) {
      const e = err as NodeJS.ErrnoException & {
        killed?: boolean;
        stdout?: string;
        stderr?: string;
        code?: number | string;
      };
      if (e.killed) {
        throw new ScultaError(
          `sculta eval timed out after ${EVAL_TIMEOUT_MS / 1000}s.`,
          504,
          stderrTail(e.stderr ?? ""),
        );
      }
      throw new ScultaError(
        `sculta eval failed (exit ${String(e.code ?? "?")}).`,
        502,
        stderrTail(e.stderr || e.stdout || ""),
      );
    }
    const glb = await readFile(join(workDir, "room.glb")).catch(() => null);
    if (!glb) {
      throw new ScultaError(
        "sculta eval produced no room.glb.",
        502,
        stderrTail(res.stderr || res.stdout),
      );
    }
    const png = await readFile(join(workDir, "preview.png")).catch(() => null);
    const log = [res.stdout, res.stderr].filter((s) => s.trim()).join("\n").trim();
    return { glb, png, log };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {
      // best effort
    });
  }
}
