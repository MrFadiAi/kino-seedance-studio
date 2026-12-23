"use client";

import { useEffect, useState } from "react";
import { Plus, X, BookOpen, FolderOpen, Settings2, Wallet } from "lucide-react";
import { settingsHeaders, useStudio } from "@/lib/store";
import { onBalanceRefresh } from "@/lib/notify";
import { cn } from "@/lib/utils";
import type { HealthReport } from "@/lib/types";

interface WorkspaceBarProps {
  health: HealthReport | null;
  onOpenKnowledge: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

/** Shared amber focus ring so every piece of chrome is keyboard-visible. */
const ring =
  "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-safelight-500/70";

export function WorkspaceBar({
  health,
  onOpenKnowledge,
  onOpenLibrary,
  onOpenSettings,
}: WorkspaceBarProps) {
  const workspaces = useStudio((s) => s.workspaces);
  const activeId = useStudio((s) => s.activeWorkspaceId);
  const setActive = useStudio((s) => s.setActiveWorkspace);
  const createWorkspace = useStudio((s) => s.createWorkspace);
  const renameWorkspace = useStudio((s) => s.renameWorkspace);
  const deleteWorkspace = useStudio((s) => s.deleteWorkspace);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const settings = useStudio((s) => s.settings);
  const [balance, setBalance] = useState<string | null>(null);
  const activeTab = useStudio((s) => s.activeTab);

  // Atlas credits: fetch on mount, every 60s, and immediately when a take lands.
  useEffect(() => {
    let alive = true;
    const load = (fresh = false) =>
      fetch(`/api/atlas/balance${fresh ? "?fresh=1" : ""}`, {
        headers: settingsHeaders(useStudio.getState().settings),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { available?: string }) => {
          if (alive && d.available) setBalance(d.available);
        })
        .catch(() => undefined);
    void load();
    const unsub = onBalanceRefresh(() => void load(true));
    const t = window.setInterval(() => void load(false), 60_000);
    return () => {
      alive = false;
      unsub();
      window.clearInterval(t);
    };
  }, []);

  return (
    <header className="relative z-10 flex h-[52px] shrink-0 items-center gap-3 border-b border-ink-700/80 bg-ink-900/90 px-4 shadow-[0_1px_0_rgba(245,158,27,0.05)] backdrop-blur-md">
      {/* Brand — glowing amber K tile + serif wordmark */}
      <div className="flex items-center gap-2.5 pr-1">
        <div
          className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-b from-safelight-400 to-safelight-600 shadow-[0_0_16px_-2px_rgba(245,158,27,0.55),inset_0_1px_0_rgba(255,241,212,0.4)]"
          aria-hidden
        >
          <span className="font-display text-[17px] italic leading-none text-ink-950">K</span>
        </div>
        <span className="-mr-[0.3em] font-display text-xl italic leading-none tracking-[0.3em] text-bone-50">
          KINO
        </span>
      </div>

      <div className="h-5 w-px shrink-0 bg-ink-700/80" aria-hidden />

      {/* Project chips */}
      <nav className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto" aria-label="Projects">
        {workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          const rendering = ws.jobs.filter(
            (j) => j.status === "queued" || j.status === "rendering",
          ).length;
          return (
            <div
              key={ws.id}
              className={cn(
                "group flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1 text-[13px] transition-all",
                isActive
                  ? "border-ink-600/90 bg-ink-800 font-medium text-bone-50 shadow-[inset_0_1px_0_rgba(250,245,233,0.06)]"
                  : "border-transparent text-bone-500 hover:bg-ink-850 hover:text-bone-200",
              )}
            >
              {isActive && (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-safelight-400 shadow-[0_0_6px_rgba(245,158,27,0.8)]"
                  aria-hidden
                />
              )}
              {editingId === ws.id ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => {
                    renameWorkspace(ws.id, draftName);
                    setEditingId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      renameWorkspace(ws.id, draftName);
                      setEditingId(null);
                    }
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  className="w-28 rounded bg-ink-950 px-1.5 py-0.5 text-xs text-bone-100 outline outline-1 outline-safelight-500/70"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setActive(ws.id)}
                  onDoubleClick={() => {
                    setEditingId(ws.id);
                    setDraftName(ws.name);
                  }}
                  aria-current={isActive ? "true" : undefined}
                  className="max-w-44 truncate text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-safelight-500/70"
                  title={`${ws.name} (double-click to rename)`}
                >
                  {ws.name}
                </button>
              )}
              {rendering > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-safelight-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-safelight-400">
                  <span className="size-1.5 animate-rec-pulse rounded-full bg-safelight-400" />
                  {rendering}
                </span>
              )}
              {workspaces.length > 1 && (
                <button
                  type="button"
                  aria-label={`Delete workspace ${ws.name}`}
                  onClick={() => {
                    if (window.confirm(`Delete workspace "${ws.name}" and all its videos?`)) {
                      deleteWorkspace(ws.id);
                    }
                  }}
                  className="rounded p-0.5 text-bone-600 opacity-0 transition-opacity hover:text-rec-400 focus-visible:opacity-100 focus-visible:outline-none group-focus-within:opacity-100 group-hover:opacity-100"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => createWorkspace()}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-lg border border-dashed border-ink-600 text-bone-500 transition-all hover:border-safelight-600/70 hover:bg-safelight-500/10 hover:text-safelight-300",
            ring,
          )}
          title="New workspace"
          aria-label="New workspace"
        >
          <Plus className="size-4" />
        </button>
      </nav>

      {/* Right cluster */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Studio / Editor switcher + Library / Notes in one control track */}
        <div
          role="group"
          aria-label="Studio views"
          className="flex items-center rounded-lg border border-ink-700 bg-ink-950/70 p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]"
        >
          {(["studio", "editor"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => useStudio.getState().setActiveTab(tab)}
              aria-pressed={activeTab === tab}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-all",
                activeTab === tab
                  ? "bg-safelight-500 text-ink-950 shadow-[0_0_12px_rgba(245,158,27,0.45)]"
                  : "text-bone-400 hover:bg-ink-800 hover:text-bone-100",
                ring,
              )}
            >
              {tab === "studio" ? "Studio" : "Editor"}
            </button>
          ))}

          <div className="mx-1 h-4 w-px bg-ink-700/90" aria-hidden />

          <button
            type="button"
            onClick={onOpenLibrary}
            title="Asset library (reference photos, video & audio)"
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-bone-400 transition-all hover:bg-ink-800 hover:text-bone-100",
              ring,
            )}
          >
            <FolderOpen className="size-3.5" />
            <span className="hidden md:inline">Library</span>
          </button>

          <button
            type="button"
            onClick={onOpenKnowledge}
            title="Workspace notes & briefs"
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-bone-400 transition-all hover:bg-ink-800 hover:text-bone-100",
              ring,
            )}
          >
            <BookOpen className="size-3.5" />
            <span className="hidden md:inline">Notes</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Studio settings"
          className={cn(
            "flex size-8 items-center justify-center rounded-lg border border-ink-700 bg-ink-850/70 text-bone-300 transition-all hover:border-safelight-600/60 hover:bg-ink-800 hover:text-safelight-300",
            ring,
          )}
          title="Studio settings & API keys"
        >
          <Settings2 className="size-3.5" />
        </button>

        {health && !health.agent && !settings.agentKey && (
          <div className="flex items-center gap-1.5 rounded-lg border border-rec-500/40 bg-rec-900/30 px-2.5 py-1 font-mono text-[11px] text-rec-400">
            <span className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
            Add LLM key
          </div>
        )}
        {health && !health.muapi && !health.atlas && !settings.muapiKey && !settings.atlasKey && (
          <div
            className="flex items-center gap-1.5 rounded-lg border border-rec-500/40 bg-rec-900/30 px-2.5 py-1 font-mono text-[11px] text-rec-400"
            title="No Seedance/MuAPI or Atlas key — set one in Settings"
          >
            <span className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
            Add video key
          </div>
        )}

        {balance && (
          <div
            className="flex items-center gap-1.5 rounded-lg border border-safelight-500/20 bg-safelight-500/5 px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums text-bone-200"
            title="Atlas Cloud available credit balance"
          >
            <Wallet className="size-3.5 text-safelight-400" />
            <span>${balance}</span>
          </div>
        )}
      </div>
    </header>
  );
}
