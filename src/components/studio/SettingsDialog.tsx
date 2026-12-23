"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Clapperboard, FlaskConical, KeyRound, Loader2, Settings2, X } from "lucide-react";
import { useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { StudioSettings } from "@/lib/types";

/**
 * In-app settings: API keys for the agent LLM and the video backends, plus
 * which video model the director may use. Values live in this browser's
 * localStorage and are sent as request headers to our own server (env vars,
 * when set, still take precedence server-side).
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useStudio((s) => s.settings);
  const saveSettings = useStudio((s) => s.saveSettings);

  const [draft, setDraft] = useState<StudioSettings>(settings);
  const [saved, setSaved] = useState(false);
  const [atlasState, setAtlasState] = useState<
    { kind: "idle" } | { kind: "loading" } | { kind: "ok"; count: number } | { kind: "error"; message: string }
  >({ kind: "idle" });
  const [catalog, setCatalog] = useState<
    { id: string; displayName?: string; group?: string; description?: string; price?: string }[] | null
  >(null);

  // Close on Escape no matter where focus sits (inputs included).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Load the live Atlas catalog when a key is available (env or settings).
  useEffect(() => {
    let alive = true;
    fetch("/api/atlas/models", {
      headers: { "x-kino-atlas": draft.atlasKey.trim() || settings.atlasKey },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((d: { models?: { id: string; description?: string }[] }) => {
        if (alive && d.models?.length) setCatalog(d.models);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function save() {
    saveSettings({
      agentKey: draft.agentKey.trim(),
      agentBaseUrl: draft.agentBaseUrl.trim(),
      agentModel: draft.agentModel.trim(),
      muapiKey: draft.muapiKey.trim(),
      atlasKey: draft.atlasKey.trim(),
      videoModel: draft.videoModel,
      dryRun: draft.dryRun,
    });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  }

  async function testAtlas() {
    setAtlasState({ kind: "loading" });
    try {
      const res = await fetch("/api/atlas/models", {
        headers: { "x-kino-atlas": draft.atlasKey.trim() || settings.atlasKey },
      });
      const data = (await res.json()) as { models?: { id: string }[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setAtlasState({ kind: "ok", count: data.models?.length ?? 0 });
      if (data.models?.length) {
        setCatalog((prev) => prev ?? (data.models as { id: string; description?: string }[]));
      }
    } catch (err) {
      setAtlasState({
        kind: "error",
        message: err instanceof Error ? err.message : "Connection failed.",
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex animate-fade-in items-center justify-center bg-ink-950/75 p-4 backdrop-blur-[6px]"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg animate-fade-up flex-col overflow-hidden rounded-panel border border-ink-600/90 bg-ink-900 shadow-elev-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Studio settings"
      >
        {/* Sticky header */}
        <div className="flex flex-none items-center gap-2.5 border-b border-ink-700/80 px-5 py-3.5">
          <div className="flex size-7 items-center justify-center rounded-lg bg-safelight-500/10 ring-1 ring-inset ring-safelight-500/30">
            <Settings2 className="size-3.5 text-safelight-400" />
          </div>
          <h2 className="font-display text-lg italic leading-none text-bone-50">Studio settings</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto rounded-lg p-1.5 text-bone-500 transition-colors hover:bg-ink-800 hover:text-bone-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-safelight-500/70"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrolling body — every section (incl. video model) lives in here */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <p className="flex items-start gap-2 rounded-md border border-ink-700/70 bg-ink-850/80 px-3 py-2 text-xs leading-relaxed text-bone-500">
            <KeyRound className="mt-0.5 size-3.5 shrink-0 text-safelight-500" />
            Keys are stored only in this browser and passed to the app's own
            server per request. Keys set in the server's .env.local always win.
          </p>

          <section className="space-y-2.5">
            <SectionHead title="ai agent (the director)" />
            <Field
              label="API key"
              placeholder="ANTHROPIC_API_KEY / gateway token"
              value={draft.agentKey}
              onChange={(v) => setDraft((d) => ({ ...d, agentKey: v }))}
              password
            />
            <Field
              label="Base URL (optional — Anthropic-compatible gateway)"
              placeholder="https://api.z.ai/api/anthropic"
              value={draft.agentBaseUrl}
              onChange={(v) => setDraft((d) => ({ ...d, agentBaseUrl: v }))}
            />
            <Field
              label="Model (optional)"
              placeholder="glm-5.3 · claude-sonnet-5 · …"
              value={draft.agentModel}
              onChange={(v) => setDraft((d) => ({ ...d, agentModel: v }))}
            />
          </section>

          <section className="space-y-2.5">
            <SectionHead title="seedance 2.5 · muapi" />
            <Field
              label="API key"
              placeholder="muapi.ai key (Pro/Business)"
              value={draft.muapiKey}
              onChange={(v) => setDraft((d) => ({ ...d, muapiKey: v }))}
              password
            />
          </section>

          <section className="space-y-2.5">
            <SectionHead title="atlas cloud (multi-model video)" />
            <Field
              label="API key"
              placeholder="atlascloud.ai key"
              value={draft.atlasKey}
              onChange={(v) => setDraft((d) => ({ ...d, atlasKey: v }))}
              password
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void testAtlas()}
                disabled={!draft.atlasKey.trim() && !settings.atlasKey}
                className="rounded-md border border-ink-600 bg-ink-850 px-3 py-1.5 text-xs font-medium text-bone-300 transition-colors hover:border-safelight-600/70 hover:text-safelight-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-safelight-500/70 disabled:opacity-40"
              >
                Test connection
              </button>
              {atlasState.kind === "loading" && (
                <Loader2 className="size-3.5 animate-spin text-bone-500" />
              )}
              {atlasState.kind === "ok" && (
                <span className="text-xs text-print-400">
                  ✓ connected — {atlasState.count} video models
                </span>
              )}
              {atlasState.kind === "error" && (
                <span className="max-w-64 truncate text-xs text-rec-400" title={atlasState.message}>
                  {atlasState.message}
                </span>
              )}
            </div>
          </section>

          <section className="space-y-2.5">
            <SectionHead
              icon={<Clapperboard className="size-3.5" />}
              title="video generation model"
            />
            <p className="text-xs leading-relaxed text-bone-500">
              Which engine the director may use. The lock travels with every
              brief — the director must obey it unless you name a different
              engine in chat.
            </p>
            <select
              value={draft.videoModel}
              onChange={(e) => setDraft((d) => ({ ...d, videoModel: e.target.value }))}
              className={cn(fieldClass, "scheme-dark")}
            >
              <option value="auto">auto — director's choice</option>
              <option value="muapi">seedance-2.5 · native MuAPI tools</option>
              {catalog?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName ?? m.id}
                  {m.price ? ` (${m.price})` : ""}
                </option>
              ))}
            </select>
            {!catalog && (
              <p className="tc">
                atlas catalog appears here once an Atlas key is reachable — use
                "Test connection" below.
              </p>
            )}
            {draft.videoModel !== "auto" && (
              <p className="tc text-safelight-400">
                locked → {draft.videoModel === "muapi" ? "Seedance 2.5 (MuAPI)" : draft.videoModel}
              </p>
            )}
          </section>

          <section className="space-y-2.5">
            <SectionHead icon={<FlaskConical className="size-3.5" />} title="dry-run mode" />
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-ink-600 bg-ink-850 px-3 py-2 transition-colors hover:border-safelight-600/70">
              <span className="min-w-0">
                <span className="tc block">Dry-run mode (no billed generations)</span>
                <span className="mt-1 block font-mono text-xs leading-relaxed text-bone-500">
                  Generation requests are validated but mocked locally —
                  nothing is ever billed.
                </span>
              </span>
              <input
                type="checkbox"
                checked={draft.dryRun}
                onChange={(e) => setDraft((d) => ({ ...d, dryRun: e.target.checked }))}
                className="size-4 shrink-0 accent-safelight-500"
                aria-label="Dry-run mode (no billed generations)"
              />
            </label>
          </section>
        </div>

        {/* Sticky footer */}
        <div className="flex flex-none items-center gap-3 border-t border-ink-700/80 px-5 py-3.5">
          <button
            type="button"
            onClick={save}
            className="rounded-md bg-safelight-500 px-4 py-2 text-xs font-semibold text-ink-950 shadow-[0_0_14px_-4px_rgba(245,158,27,0.6)] transition-colors hover:bg-safelight-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-safelight-500/70"
          >
            Save settings
          </button>
          {saved && <span className="text-xs text-print-400">saved ✓</span>}
          <span className="tc ml-auto">stored in this browser only</span>
        </div>
      </div>
    </div>
  );
}

/** Mono section label with a fading hairline — the dialog's section rhythm. */
function SectionHead({ icon, title }: { icon?: ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <h3 className="tc flex items-center gap-1.5 text-safelight-400">
        {icon}
        {title}
      </h3>
      <div className="h-px flex-1 bg-gradient-to-r from-ink-600/70 to-transparent" aria-hidden />
    </div>
  );
}

/** Shared field chrome — inputs and selects render at identical height/ring. */
const fieldClass =
  "w-full rounded-md border border-ink-600 bg-ink-850 px-3 py-2 font-mono text-xs text-bone-100 placeholder:text-bone-600 transition-colors focus:border-safelight-500/70 focus:outline-none focus:ring-2 focus:ring-safelight-500/20";

function Field({
  label,
  value,
  onChange,
  placeholder,
  password,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  password?: boolean;
}) {
  return (
    <label className="block">
      <span className="tc">{label}</span>
      <input
        type={password ? "password" : "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className={cn("mt-1.5", fieldClass)}
      />
    </label>
  );
}
