import "server-only";
import {
  agentBaseOverride,
  agentKey,
  agentModelOverride,
} from "@/lib/keys";

/**
 * Resolves the agent model + provider settings. Server env wins; the
 * settings-dialog headers are the fallback (local-first app).
 */
export { agentKey };

export function agentBaseUrl(req: Request): string | undefined {
  const url = agentBaseOverride(req);
  if (!url || !url.startsWith("http")) return undefined;
  // The AI SDK appends only "/messages" — its default base is
  // https://api.anthropic.com/v1 — so a gateway base without a trailing /v1
  // (e.g. https://api.z.ai/api/anthropic) must be normalized to include it.
  const trimmed = url.replace(/\/+$/, "");
  return /\/v\d+$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

export function agentModelId(req: Request): string {
  const explicit = agentModelOverride(req);
  if (explicit) return explicit;
  // Gateway setups (Z.ai's Anthropic-compatible endpoint) serve GLM models.
  if (agentBaseUrl(req)?.includes("z.ai")) return "glm-5.3";
  return "claude-sonnet-5";
}
