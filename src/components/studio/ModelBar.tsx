"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Clapperboard, Footprints, ScanSearch, Timer, X } from "lucide-react";
import { settingsHeaders, useStudio } from "@/lib/store";
import { SKILLS } from "@/lib/agent/skills";
import { cn } from "@/lib/utils";

const DURATIONS = [4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30];
/** Atlas tiers first; MuAPI tools take the plain 480p/720p/1080p names. */
const RESOLUTIONS = [
  "480p",
  "720p",
  "720p-esr",
  "1080p-esr",
  "1440p-esr",
  "4k-esr",
  "1080p-esr & 60fps",
];

/**
 * The generation control bar above the composer: skill chips, video engine
 * (with live per-model pricing), default duration + resolution, and the agent
 * LLM. Everything travels with each request as headers.
 */
export function ModelBar() {
  const settings = useStudio((s) => s.settings);
  const saveSettings = useStudio((s) => s.saveSettings);
  const [catalog, setCatalog] = useState<{ id: string; price?: string }[] | null>(null);
  const fetchedRef = useRef(false);

  // Load the priced Atlas catalog once (any reachable key works server-side).
  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    fetch("/api/atlas/models", { headers: settingsHeaders(settings) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { models?: { id: string; price?: string }[] }) => {
        if (d.models?.length) setCatalog(d.models);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const agentModel = settings.agentModel || "glm-5.3";
  const activeSkillId = useStudio((s) => s.activeSkillId);
  const setActiveSkill = useStudio((s) => s.setActiveSkill);
  const selectedModel = catalog?.find((m) => m.id === settings.videoModel);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ink-700 bg-ink-900 px-2.5 py-1.5">
      {/* Skills */}
      {SKILLS.map((skill) => {
        const active = activeSkillId === skill.id;
        return (
          <button
            key={skill.id}
            type="button"
            onClick={() => setActiveSkill(active ? null : skill.id)}
            title={skill.short}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-chip border px-2 py-0.5 font-mono text-[11px] transition-colors",
              active
                ? "border-safelight-500 bg-safelight-950/60 text-safelight-300"
                : "border-ink-600 text-bone-400 hover:border-safelight-600 hover:text-bone-200",
            )}
          >
            <Footprints className="size-3" />
            {skill.name}
            {active && <X className="size-3" />}
          </button>
        );
      })}

      {/* Auto-QA toggle */}
      <button
        type="button"
        onClick={() => saveSettings({ autoQA: !settings.autoQA })}
        title="Auto-run vision QA on every completed take"
        className={cn(
          "flex shrink-0 items-center gap-1.5 rounded-chip border px-2 py-0.5 font-mono text-[11px] transition-colors",
          settings.autoQA
            ? "border-safelight-500 bg-safelight-950/60 text-safelight-300"
            : "border-ink-600 text-bone-400 hover:border-safelight-600 hover:text-bone-200",
        )}
      >
        <ScanSearch className="size-3" />
        Auto-QA
      </button>

      <div className="h-4 w-px bg-ink-700" aria-hidden />

      {/* Video engine (priced) */}
      <label
        className="flex min-w-0 items-center gap-1.5"
        title="Which video engine the director may use"
      >
        <Clapperboard className="size-3 shrink-0 text-safelight-500" />
        <select
          value={settings.videoModel}
          onChange={(e) => saveSettings({ videoModel: e.target.value })}
          className="min-w-0 max-w-52 truncate rounded border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-mono text-[11px] text-bone-200 focus:border-safelight-600 focus:outline-none"
        >
          <option value="auto">auto · director's choice</option>
          <option value="muapi">seedance-2.5 · muapi</option>
          {catalog?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
              {m.price ? ` · ${m.price}` : ""}
            </option>
          ))}
        </select>
      </label>

      {/* Duration */}
      <label
        className="flex shrink-0 items-center gap-1.5"
        title="Default clip duration for every generation"
      >
        <Timer className="size-3 shrink-0 text-safelight-500" />
        <select
          value={settings.videoDuration}
          onChange={(e) => saveSettings({ videoDuration: e.target.value })}
          className="rounded border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-mono text-[11px] text-bone-200 focus:border-safelight-600 focus:outline-none"
        >
          <option value="auto">auto</option>
          {DURATIONS.map((d) => (
            <option key={d} value={String(d)}>
              {d}s
            </option>
          ))}
        </select>
      </label>

      {/* Resolution */}
      <label
        className="flex shrink-0 items-center gap-1.5"
        title="Default resolution (ESR tiers are Atlas upscales; MuAPI takes the plain names)"
      >
        <span className="tc shrink-0 text-safelight-500">res</span>
        <select
          value={settings.videoResolution}
          onChange={(e) => saveSettings({ videoResolution: e.target.value })}
          className="rounded border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-mono text-[11px] text-bone-200 focus:border-safelight-600 focus:outline-none"
        >
          <option value="auto">auto</option>
          {RESOLUTIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>

      {/* Selected-model price hint */}
      {selectedModel?.price && (
        <span className="tc shrink-0 text-bone-500" title="Atlas-reported base price">
          {selectedModel.price}
        </span>
      )}

      <div className="h-4 w-px bg-ink-700" aria-hidden />

      {/* Agent LLM */}
      <label
        className="flex min-w-0 flex-1 items-center gap-1.5"
        title="Which LLM runs the director (type any model id)"
      >
        <Bot className="size-3 shrink-0 text-safelight-500" />
        <input
          list="kino-agent-models"
          value={agentModel}
          spellCheck={false}
          onChange={(e) => saveSettings({ agentModel: e.target.value })}
          className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-mono text-[11px] text-bone-200 focus:border-safelight-600 focus:outline-none"
        />
        <datalist id="kino-agent-models">
          <option value="glm-5.3" />
          <option value="glm-5.3-air" />
          <option value="claude-sonnet-5" />
          <option value="claude-haiku-4-5" />
        </datalist>
      </label>
    </div>
  );
}
