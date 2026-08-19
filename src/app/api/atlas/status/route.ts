import { NextResponse } from "next/server";
import { atlasGetPrediction, AtlasError } from "@/lib/atlas/client";
import { atlasKey } from "@/lib/keys";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const key = atlasKey(req);
  if (!key) {
    return NextResponse.json({ error: "No Atlas Cloud key configured." }, { status: 503 });
  }
  const params = new URL(req.url).searchParams;
  const predictionId = params.get("predictionId") ?? params.get("requestId");
  if (!predictionId || !/^[a-zA-Z0-9_-]{4,200}$/.test(predictionId)) {
    return NextResponse.json({ error: "Invalid predictionId." }, { status: 400 });
  }
  try {
    const result = await atlasGetPrediction(key, predictionId);
    return NextResponse.json(result);
  } catch (err) {
    const status = err instanceof AtlasError && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Atlas status check failed." },
      { status },
    );
  }
}
