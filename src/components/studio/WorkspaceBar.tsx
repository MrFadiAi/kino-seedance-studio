"use client";

import { useEffect, useState } from "react";
import { Film, Plus, X, BookOpen, FolderOpen, Settings2, Gem } from "lucide-react";
import { settingsHeaders, useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { HealthReport } from "@/lib/types";

interface WorkspaceBarProps {
  health: HealthReport | null;
  onOpenKnowledge: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

export function WorkspaceBar({ health, onOpenKnowledge, onOpenLibrary, onOpenSettings }: WorkspaceBarProps) {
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

  // Atlas credits: fetch on mount and every 60s (cheap, cached server-side).
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/atlas/balance", { headers: settingsHeaders(useStudio.getState().settings) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { available?: string }) => {
          if (alive && d.available) setBalance(d.available);
        })
        .catch(() => undefined);
    void load();
    const t = window.setInterval(load, 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-ink-700 bg-ink-900 px-3">
      {/* Brand */}
      <div className="flex items-center gap-2 pr-2">
        <Film className="size-4 text-safelight-400" strokeWidth={1.5} />
        <span className="font-display text-lg italic leading-none tracking-wide text-bone-50">
          KINO
        </span>
        <span className="tc hidden sm:inline">seedance studio</span>
      </div>

      <div className="h-5 w-px bg-ink-700" aria-hidden />

      {/* Workspace tabs */}
      <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          const rendering = ws.jobs.filter(
            (j) => j.status === "queued" || j.status === "rendering",
          ).length;
          return (
            <div
              key={ws.id}
              className={cn(
                "group flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-2.5 py-1.5 text-sm transition-colors",
                isActive
                  ? "border-safelight-500 bg-ink-800 text-bone-50"
                  : "border-transparent text-bone-500 hover:bg-ink-850 hover:text-bone-300",
              )}
            >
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
                  className="w-28 rounded bg-ink-950 px-1.5 py-0.5 text-sm text-bone-100 outline outline-1 outline-safelight-600"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setActive(ws.id)}
                  onDoubleClick={() => {
                    setEditingId(ws.id);
                    setDraftName(ws.name);
                  }}
                  className="max-w-40 truncate text-left"
                  title={`${ws.name} (double-click to rename)`}
                >
                  {ws.name}
                </button>
              )}
              {rendering > 0 && (
                <span className="flex items-center gap-1 text-[10px] font-medium text-safelight-400">
                  <span className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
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
                  className="rounded p-0.5 text-bone-600 opacity-0 transition-opacity hover:text-rec-400 group-hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => createWorkspace()}
          className="flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-bone-500 transition-colors hover:bg-ink-850 hover:text-safelight-400"
          title="New workspace"
        >
          <Plus className="size-4" />
        </button>
      </nav>

      {/* Right cluster */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Studio / Editor tab switcher */}
        <div className="flex items-center overflow-hidden rounded-md border border-ink-600">
          {(["studio", "editor"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => useStudio.getState().setActiveTab(tab)}
              className={cn(
                "px-2.5 py-1 text-xs transition-colors",
                activeTab === tab
                  ? "bg-safelight-500 font-medium text-ink-950"
                  : "text-bone-400 hover:bg-ink-850 hover:text-bone-200",
              )}
            >
              {tab === "studio" ? "Studio" : "Editor"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="flex items-center gap-1.5 rounded-md border border-ink-600 px-2.5 py-1.5 text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300"
          title="Asset library (folders of reference images)"
        >
          <FolderOpen className="size-3.5" />
          <span className="hidden md:inline">Library</span>
        </button>
        <button
          type="button"
          onClick={onOpenKnowledge}
          className="flex items-center gap-1.5 rounded-md border border-ink-600 px-2.5 py-1.5 text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300"
          title="Workspace knowledge"
        >
          <BookOpen className="size-3.5" />
          <span className="hidden md:inline">Knowledge</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Studio settings"
          className="rounded-md border border-ink-600 p-1.5 text-bone-300 transition-colors hover:border-safelight-600 hover:text-safelight-300"
          title="Studio settings (API keys)"
        >
          <Settings2 className="size-3.5" />
        </button>
        {health && !health.agent && !settings.agentKey && (
          <div className="tc flex items-center gap-1.5 rounded-md border border-rec-500/40 bg-rec-900/30 px-2 py-1 text-rec-400">
            <span className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
            agent key
          </div>
        )}
        {health && !health.muapi && !health.atlas && !settings.muapiKey && !settings.atlasKey && (
          <div className="tc flex items-center gap-1.5 rounded-md border border-rec-500/40 bg-rec-900/30 px-2 py-1 text-rec-400" title="No Seedance/MuAPI or Atlas key — set one in Settings">
            <span className="size-1.5 animate-rec-pulse rounded-full bg-rec-500" />
            video key
          </div>
        )}
        {balance && (
          <div
            className="tc flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-bone-400"
            title="Atlas Cloud available credits (refreshes each minute)"
          >
            <Gem className="size-3 text-safelight-500" />${balance}
          </div>
        )}
      </div>
    </header>
  );
}
