import { NextResponse } from "next/server";
import { getResult, MuApiError } from "@/lib/seedance/client";
import { muapiKey } from "@/lib/keys";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const requestId = new URL(req.url).searchParams.get("requestId");
  if (!requestId || !/^[a-zA-Z0-9_-]{4,128}$/.test(requestId)) {
    return NextResponse.json({ error: "Invalid requestId." }, { status: 400 });
  }
  try {
    const result = await getResult(requestId, muapiKey(req));
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof MuApiError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Status check failed." },
      { status: 500 },
    );
  }
}
