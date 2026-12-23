"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  DollarSign,
  Footprints,
  Loader2,
  Package,
  ScanSearch,
  Sparkles,
  Timer,
  UserRound,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from "lucide-react";
import { settingsHeaders, useStudio } from "@/lib/store";
import { SKILLS } from "@/lib/agent/skills";
import { cn, formatUsd, shortModelName } from "@/lib/utils";
import { ModelPicker, type CatalogModel } from "./ModelPicker";

const DURATIONS = [4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30];

const RESOLUTIONS: { value: string; label: string }[] = [
  { value: "480p", label: "480p · Draft" },
  { value: "720p", label: "720p · HD" },
  { value: "720p-esr", label: "720p · ESR" },
  { value: "1080p", label: "1080p · Full HD" },
  { value: "1080p-esr", label: "1080p · ESR" },
  { value: "1440p-esr", label: "1440p · ESR" },
  { value: "4k-esr", label: "4K · ESR" },
  { value: "1080p-esr & 60fps", label: "1080p · 60fps" },
];

/** Per-skill row-1 chip icons (Footprints fallback keeps unknown ids working). */
const SKILL_ICONS: Record<string, LucideIcon> = {
  walkthrough: Footprints,
  "product-spot": Package,
  "food-reel": UtensilsCrossed,
  "character-intro": UserRound,
};

interface LiveQuote {
  model: string;
  duration?: number;
  resolution?: string;
  priceUsd: number;
  originPriceUsd?: number;
  discount?: string;
  estimatedTokens?: number;
}

const DEFAULT_ATLAS_MODEL = "bytedance/seedance-2.5/image-to-video";

/**
 * Generation control dock above the composer:
 * - Row 1: Workflow skills + Auto-QA toggle
 * - Row 2: Searchable model picker, length, quality, Sound Off/On toggle,
 *          and live pre-generation price pill
 */
export function ModelBar() {
  const settings = useStudio((s) => s.settings);
  const saveSettings = useStudio((s) => s.saveSettings);
  const activeSkillId = useStudio((s) => s.activeSkillId);
  const setActiveSkill = useStudio((s) => s.setActiveSkill);

  const [catalog, setCatalog] = useState<CatalogModel[] | null>(null);
  const [resolvedAuto, setResolvedAuto] = useState<CatalogModel | null>(null);
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [editingLlm, setEditingLlm] = useState(false);
  const fetchedRef = useRef(false);

  // Load the full live Atlas catalog once (all ~300 video models, grouped & priced).
  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    fetch("/api/atlas/models", { headers: settingsHeaders(settings) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { models?: CatalogModel[]; resolvedAuto?: CatalogModel | null }) => {
        if (d.models?.length) setCatalog(d.models);
        if (d.resolvedAuto) setResolvedAuto(d.resolvedAuto);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve the effective model, duration, resolution, and audio toggle so we
  // always show an accurate pre-generation quote (even when controls are "auto").
  const effectiveModel =
    settings.videoModel === "muapi"
      ? null
      : settings.videoModel === "auto"
        ? resolvedAuto?.id ?? DEFAULT_ATLAS_MODEL
        : settings.videoModel;
  const effectiveDuration =
    settings.videoDuration !== "auto"
      ? Number.parseInt(settings.videoDuration, 10)
      : activeSkillId === "walkthrough"
        ? 6
        : 5;
  const effectiveResolution =
    settings.videoResolution !== "auto" ? settings.videoResolution : "480p";
  const soundOn = Boolean(settings.videoAudio);

  // Live pre-generation price quote from Atlas Cloud (/api/v1/model/calculate).
  useEffect(() => {
    if (!effectiveModel) {
      setQuote(null);
      setQuoting(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setQuoting(true);
      try {
        const res = await fetch("/api/atlas/quote", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...settingsHeaders(useStudio.getState().settings),
          },
          body: JSON.stringify({
            model: effectiveModel,
            duration: Number.isFinite(effectiveDuration) ? effectiveDuration : 5,
            resolution: effectiveResolution,
            audio: soundOn,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          if (alive) setQuote(null);
          return;
        }
        const data = (await res.json()) as { quote?: LiveQuote | null };
        if (alive) setQuote(data.quote ?? null);
      } catch {
        if (alive) setQuote(null);
      } finally {
        if (alive) setQuoting(false);
      }
    }, 140);

    return () => {
      alive = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [effectiveModel, effectiveDuration, effectiveResolution, soundOn, settings.atlasKey]);

  const agentModel = settings.agentModel || "glm-5.3";
  const selectedCatalog = catalog?.find((m) => m.id === settings.videoModel);
  const isHighCost = quote !== null && quote.priceUsd >= 1.25;

  const quoteTooltip = quote
    ? [
        `Estimated cost before generating`,
        `Model: ${selectedCatalog?.displayName ?? shortModelName(quote.model)}`,
        `Settings: ${quote.duration ?? effectiveDuration}s · ${quote.resolution ?? effectiveResolution} · ${soundOn ? "Sound ON" : "Silent"}`,
        quote.originPriceUsd
          ? `Price: ${formatUsd(quote.priceUsd)} (list ${formatUsd(quote.originPriceUsd)})`
          : `Price: ${formatUsd(quote.priceUsd)}`,
        `Billed on actual usage by Atlas Cloud`,
      ].join("\n")
    : "Live estimated price per clip from Atlas Cloud";

  return (
    <div className="shrink-0 space-y-2 border-t border-ink-700/80 bg-ink-900/95 px-3 py-2.5">
      {/* Row 1: Workflow skills + Auto-QA */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {SKILLS.map((skill) => {
          const active = activeSkillId === skill.id;
          const Icon = SKILL_ICONS[skill.id] ?? Footprints;
          return (
            <button
              key={skill.id}
              type="button"
              onClick={() => setActiveSkill(active ? null : skill.id)}
              title={skill.short}
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-all",
                active
                  ? "border-safelight-500/80 bg-safelight-500/15 text-safelight-300 shadow-[0_0_16px_-6px_var(--color-safelight-500)]"
                  : "border-ink-700 bg-ink-850/80 text-bone-400 hover:border-ink-600 hover:bg-ink-800 hover:text-bone-100",
              )}
            >
              <Icon className="size-3 opacity-80" aria-hidden />
              {skill.name}
              {active && <X className="size-3 opacity-80" aria-hidden />}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => saveSettings({ autoQA: !settings.autoQA })}
          title="Auto-run vision QA on every completed take"
          className={cn(
            "ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-all focus-visible:border-safelight-600 focus-visible:outline-none",
            settings.autoQA
              ? "border-print-500/70 bg-print-900/50 text-print-400"
              : "border-ink-700 bg-ink-850/80 text-bone-500 hover:border-ink-600 hover:bg-ink-800 hover:text-bone-200",
          )}
        >
          <ScanSearch className="size-3" aria-hidden />
          Auto-QA
        </button>
      </div>

      {/* Row 2: Model, Length, Quality, Sound Toggle + Live Pre-Generation Price */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Video engine — searchable picker over the full live catalog */}
        <ModelPicker
          value={settings.videoModel}
          catalog={catalog}
          duration={Number.isFinite(effectiveDuration) ? effectiveDuration : 5}
          autoLabel={
            resolvedAuto
              ? `Auto · ${resolvedAuto.displayName ?? shortModelName(resolvedAuto.id)}`
              : undefined
          }
          onSelect={(v) => saveSettings({ videoModel: v })}
        />

        {/* Clip length */}
        <label
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-ink-700 bg-ink-850 px-2 transition-colors focus-within:border-safelight-600"
          title="Clip length (seconds)"
        >
          <Timer className="size-3.5 shrink-0 text-bone-500" aria-hidden />
          <select
            aria-label="Clip duration"
            value={settings.videoDuration}
            onChange={(e) => saveSettings({ videoDuration: e.target.value })}
            className="bg-transparent font-mono text-xs text-bone-100 focus:outline-none"
          >
            <option value="auto" className="bg-ink-900">
              {activeSkillId === "walkthrough" ? "Auto (6s)" : "Auto (5s)"}
            </option>
            {DURATIONS.map((d) => (
              <option key={d} value={String(d)} className="bg-ink-900">
                {d}s
              </option>
            ))}
          </select>
        </label>

        {/* Resolution */}
        <label
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-ink-700 bg-ink-850 px-2 transition-colors focus-within:border-safelight-600"
          title="Output resolution (480p is fastest & cheapest for drafts)"
        >
          <Sparkles className="size-3.5 shrink-0 text-bone-500" aria-hidden />
          <select
            aria-label="Output resolution"
            value={settings.videoResolution}
            onChange={(e) => saveSettings({ videoResolution: e.target.value })}
            className="bg-transparent font-mono text-xs text-bone-100 focus:outline-none"
          >
            <option value="auto" className="bg-ink-900">
              Auto (480p)
            </option>
            {RESOLUTIONS.map((r) => (
              <option key={r.value} value={r.value} className="bg-ink-900">
                {r.label}
              </option>
            ))}
          </select>
        </label>

        {/* Sound On / Off toggle (Default: Off / Silent) */}
        <button
          type="button"
          aria-pressed={soundOn}
          onClick={() => saveSettings({ videoAudio: !soundOn })}
          title={
            soundOn
              ? "Generated video will include ambient sound (click to mute — default is silent)"
              : "Generated video will be silent / no sound (click to enable sound)"
          }
          className={cn(
            "flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:border-safelight-600 focus-visible:outline-none",
            soundOn
              ? "border-safelight-500/60 bg-safelight-950/50 text-safelight-300"
              : "border-ink-700 bg-ink-850 text-bone-400 hover:border-ink-600 hover:text-bone-200",
          )}
        >
          {soundOn ? (
            <>
              <Volume2 className="size-3.5" aria-hidden />
              <span>Sound On</span>
            </>
          ) : (
            <>
              <VolumeX className="size-3.5" aria-hidden />
              <span>No Sound</span>
            </>
          )}
        </button>

        {/* Live pre-generation price pill */}
        <div
          title={quoteTooltip}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 font-mono text-xs tabular-nums transition-colors",
            quoting
              ? "border-ink-700 bg-ink-850 text-bone-500"
              : quote
                ? isHighCost
                  ? "border-safelight-500/60 bg-safelight-950/60 text-safelight-300"
                  : "border-print-500/40 bg-print-900/35 text-print-400"
                : "border-ink-700 bg-ink-850 text-bone-500",
          )}
        >
          {quoting ? (
            <>
              <Loader2 className="size-3 animate-spin" aria-hidden />
              <span>pricing…</span>
            </>
          ) : quote ? (
            <>
              <DollarSign className="size-3 shrink-0 opacity-80" aria-hidden />
              <span className="font-semibold">{formatUsd(quote.priceUsd).slice(1)}</span>
              <span className="text-[10.5px] opacity-75">/ clip</span>
            </>
          ) : selectedCatalog?.price ? (
            <span>{selectedCatalog.price}</span>
          ) : (
            <span>{settings.videoModel === "muapi" ? "MuAPI" : "—"}</span>
          )}
        </div>

        {/* Compact Director LLM switcher */}
        {editingLlm ? (
          <div className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-safelight-600 bg-ink-850 px-2">
            <Bot className="size-3 text-safelight-400" aria-hidden />
            <input
              autoFocus
              list="kino-agent-models"
              value={agentModel}
              spellCheck={false}
              onChange={(e) => saveSettings({ agentModel: e.target.value })}
              onBlur={() => setEditingLlm(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") setEditingLlm(false);
              }}
              className="w-28 bg-transparent font-mono text-xs text-bone-100 focus:outline-none"
            />
            <datalist id="kino-agent-models">
              <option value="glm-5.4" />
              <option value="glm-5.3" />
              <option value="glm-5.3-air" />
              <option value="claude-sonnet-5-5" />
              <option value="claude-opus-5-5" />
              <option value="claude-haiku-5-5" />
            </datalist>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingLlm(true)}
            title={`Director AI model: ${agentModel} (click to change)`}
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-ink-700/80 bg-ink-850/70 px-2 font-mono text-[11px] text-bone-500 transition-colors hover:border-ink-600 hover:text-bone-200 focus-visible:border-safelight-600 focus-visible:outline-none"
          >
            <Bot className="size-3" aria-hidden />
            <span>{agentModel}</span>
          </button>
        )}
      </div>
    </div>
  );
}
