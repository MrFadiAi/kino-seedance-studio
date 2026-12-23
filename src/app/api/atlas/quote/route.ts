import { NextResponse } from "next/server";
import { z } from "zod";
import { atlasQuote } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  model: z.string().min(2).max(160),
  duration: z.number().int().min(1).max(60).optional(),
  resolution: z.string().min(2).max(40).optional(),
  audio: z.boolean().optional(),
});

/** Pre-generation live USD price quote from Atlas Cloud (/api/v1/model/calculate). */
export async function POST(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json({ error: "No Atlas Cloud key configured." }, { status: 503 });
  }
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid quote parameters." }, { status: 400 });
  }
  try {
    const quote = await atlasQuote(key, parsed.data);
    if (!quote) {
      return NextResponse.json({ quote: null });
    }
    return NextResponse.json({ quote });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Quote failed." },
      { status: 502 },
    );
  }
}
