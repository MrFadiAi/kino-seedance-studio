import { NextResponse } from "next/server";
import { atlasModelsPriced, atlasResolvedAuto, AtlasError } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json({ error: "No Atlas Cloud key configured." }, { status: 503 });
  }
  try {
    // Sequential (not Promise.all) so the second call reuses the catalog the
    // first one just cached instead of double-fetching on a cold cache.
    const models = await atlasModelsPriced(key);
    const resolvedAuto = await atlasResolvedAuto(key);
    return NextResponse.json({ models, resolvedAuto });
  } catch (err) {
    const status = err instanceof AtlasError && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not list Atlas models." },
      { status },
    );
  }
}
