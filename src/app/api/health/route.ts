import { NextResponse } from "next/server";
import { agentKey, agentModelId } from "@/lib/agent/model";
import { atlasKey, muapiKey } from "@/lib/keys";
import { ensureSculta } from "@/lib/sculta/client";
import type { HealthReport } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const report: HealthReport = {
    muapi: Boolean(muapiKey(req)),
    agent: Boolean(agentKey(req)),
    atlas: Boolean(atlasKey(req)),
    model: agentModelId(req),
    // sculta CLI readiness — cached in-process; failure surfaces as false
    // without failing the whole report (F3's documented fold-in, spec §D).
    sculta: await ensureSculta()
      .then(() => true)
      .catch(() => false),
  };
  return NextResponse.json(report);
}
