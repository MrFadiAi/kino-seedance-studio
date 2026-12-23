import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureSculta, evalScript, ScultaError } from "@/lib/sculta/client";
import { sanitizeScript, ScultaScriptError } from "@/lib/sculta/script";
import { saveSculptArtifacts } from "@/lib/sculta/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Room types from the spec's data model (§B), kept local — types.ts is not imported here. */
const ROOM_TYPES = [
  "living",
  "bedroom",
  "kitchen",
  "bath",
  "dining",
  "hallway",
  "exterior",
  "other",
] as const;

const SIDES = ["n", "s", "e", "w"] as const;

const bodySchema = z.object({
  style: z.enum(["stylized", "architectural", "cozy"]),
  rooms: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        label: z.string().min(1).max(200),
        type: z.enum(ROOM_TYPES),
        layout: z.object({
          x: z.number().min(-10_000).max(10_000),
          z: z.number().min(-10_000).max(10_000),
          w: z.number().positive().max(10_000),
          d: z.number().positive().max(10_000),
        }),
        dimensions: z
          .object({
            wallHeightM: z.number().positive().max(100).optional(),
          })
          .optional(),
        doors: z
          .array(
            z.object({
              side: z.enum(SIDES),
              pos: z.number().min(-10_000).max(10_000),
            }),
          )
          .max(16)
          .optional(),
        windows: z
          .array(
            z.object({
              side: z.enum(SIDES),
              pos: z.number().min(-10_000).max(10_000),
              w: z.number().positive().max(100),
            }),
          )
          .max(16)
          .optional(),
      }),
    )
    .min(1)
    .max(16),
  script: z.string().min(1),
  notes: z.string().max(2000).optional(),
});

export async function POST(req: Request) {
  const started = Date.now();
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sculpt request.", detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { style, rooms, script } = parsed.data;
  try {
    // sanitize (400 with offending line) → CLI check (503/504) → eval (502/504) → store
    const clean = sanitizeScript(script);
    const version = await ensureSculta();
    const { glb, png, log } = await evalScript(clean);
    const model3dId = await saveSculptArtifacts({ glb, png, pipe: clean });
    const asset = (name: string) => `/api/sculpt/asset?file=${model3dId}/${name}`;
    return NextResponse.json({
      model3dId,
      glbUrl: asset("room.glb"),
      renders: png ? [asset("preview-0.png")] : [],
      hotspots: rooms.map((room) => {
        const wallHeight = room.dimensions?.wallHeightM ?? 2.7;
        return {
          id: room.id,
          label: room.label,
          position: [
            room.layout.x + room.layout.w / 2,
            wallHeight / 2,
            room.layout.z + room.layout.d / 2,
          ] as [number, number, number],
        };
      }),
      script: clean,
      log,
      style,
      scultaVersion: version,
      durationMs: Date.now() - started,
    });
  } catch (err) {
    if (err instanceof ScultaScriptError) {
      return NextResponse.json(
        { error: err.message, line: err.line ?? null },
        { status: 400 },
      );
    }
    if (err instanceof ScultaError) {
      return NextResponse.json(
        { error: err.message, ...(err.detail ? { detail: err.detail } : {}) },
        { status: err.status },
      );
    }
    return NextResponse.json({ error: "Sculpt failed." }, { status: 500 });
  }
}
