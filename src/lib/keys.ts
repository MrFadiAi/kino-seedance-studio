import "server-only";

/**
 * Key resolution: server env first, then the per-request header the client
 * settings dialog sends (local-first app — keys stay in the user's browser
 * and are only used in-memory for this request).
 */

function clean(v: string | null | undefined): string | undefined {
  if (!v || v.startsWith("your_") || v.length < 8) return undefined;
  return v;
}

export function muapiKey(req: Request): string | undefined {
  return clean(process.env.MUAPI_API_KEY) ?? clean(req.headers.get("x-kino-muapi"));
}

export function atlasKey(req: Request): string | undefined {
  return clean(process.env.ATLASCLOUD_API_KEY) ?? clean(req.headers.get("x-kino-atlas"));
}

export function agentKey(req: Request): string | undefined {
  return (
    clean(process.env.ANTHROPIC_API_KEY) ??
    clean(process.env.ANTHROPIC_AUTH_TOKEN) ??
    clean(req.headers.get("x-kino-agent-key"))
  );
}

export function agentBaseOverride(req: Request): string | undefined {
  return clean(process.env.ANTHROPIC_BASE_URL) ?? clean(req.headers.get("x-kino-agent-base"));
}

export function agentModelOverride(req: Request): string | undefined {
  return (
    clean(process.env.AGENT_MODEL) ??
    clean(process.env.ANTHROPIC_MODEL) ??
    clean(req.headers.get("x-kino-agent-model"))
  );
}
