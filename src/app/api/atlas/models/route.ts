import { NextResponse } from "next/server";
import { atlasModelsPriced, AtlasError } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json({ error: "No Atlas Cloud key configured." }, { status: 503 });
  }
  try {
    const models = await atlasModelsPriced(key);
    return NextResponse.json({ models });
  } catch (err) {
    const status = err instanceof AtlasError && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not list Atlas models." },
      { status },
    );
  }
}
