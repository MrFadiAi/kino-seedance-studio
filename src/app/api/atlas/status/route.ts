import { NextResponse } from "next/server";
import {
  atlasGetPrediction,
  AtlasError,
  type AtlasPredictionResult,
} from "@/lib/atlas/client";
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
  // Dry-run seam (E2E): stateless mock keyed off the submit time encoded in
  // the id (base36 ms since epoch, minted by /api/atlas/generate under
  // x-kino-dry-run). <3s old → rendering, then completed with the committed
  // fixture; one queued→rendering→completed cycle through the real polling
  // path. Field names match the real AtlasPredictionResult exactly.
  const dry = /^dryrun-([0-9a-z]+)$/i.exec(predictionId);
  if (dry) {
    const submitMs = Number.parseInt(dry[1], 36);
    const rendering: AtlasPredictionResult = { status: "rendering" };
    const done: AtlasPredictionResult = {
      status: "completed",
      videoUrl: "/fixtures/dryrun-take.mp4",
      costUsd: 0,
    };
    return NextResponse.json(
      Number.isFinite(submitMs) && Date.now() - submitMs < 3_000 ? rendering : done,
    );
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
