import { NextResponse } from "next/server";
import { atlasBalance, AtlasError } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json({ error: "No Atlas Cloud key configured." }, { status: 503 });
  }
  try {
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    const balance = await atlasBalance(key, fresh);
    return NextResponse.json(balance);
  } catch (err) {
    const status = err instanceof AtlasError && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Balance check failed." },
      { status },
    );
  }
}
