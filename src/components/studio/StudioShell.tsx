"use client";

import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import { useStudio, ensureActiveWorkspace, activeWorkspaceSelector } from "@/lib/store";
import { useJobPolling } from "@/hooks/useJobPolling";
import { useHealth } from "@/hooks/useHealth";
import { WorkspaceBar } from "@/components/studio/WorkspaceBar";
import { ChatPanel } from "@/components/studio/ChatPanel";
import { CanvasArea } from "@/components/studio/CanvasArea";
import { EditorDock } from "@/components/studio/EditorDock";
import { KnowledgeDialog } from "@/components/studio/KnowledgeDialog";
import { LibraryPanel } from "@/components/studio/LibraryPanel";
import { SettingsDialog } from "@/components/studio/SettingsDialog";
import { EditorTab } from "@/components/studio/EditorTab";

export function StudioShell() {
  // Zustand persist hydrates on the client; render after mount to avoid SSR
  // hydration mismatches with localStorage-backed state.
  const [mounted, setMounted] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const hydrated = useStudio((s) => s.workspaces.length > 0 && Boolean(s.activeWorkspaceId));
  const workspace = useStudio(activeWorkspaceSelector);
  const editorCollapsed = useStudio((s) => s.editorCollapsed);
  const activeTab = useStudio((s) => s.activeTab);
  const toggleEditor = useStudio((s) => s.toggleEditor);

  useEffect(() => {
    ensureActiveWorkspace();
    setMounted(true);
  }, []);

  useJobPolling();
  const health = useHealth();

  if (!mounted || !hydrated || !workspace) {
    return (
      <div className="flex h-dvh items-center justify-center bg-ink-950">
        <div className="tc animate-pulse">loading the darkroom…</div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink-950 text-bone-100">
      <WorkspaceBar
        health={health}
        onOpenKnowledge={() => setKnowledgeOpen(true)}
        onOpenLibrary={() => setLibraryOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {activeTab === "editor" ? (
        <EditorTab />
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Keyed per workspace so each reel keeps its own chat thread. */}
          <ChatPanel key={workspace.id} />
          <div className="flex min-w-0 flex-1 flex-col border-l border-ink-700">
            <CanvasArea />
            {editorCollapsed ? (
              <button
                type="button"
                onClick={toggleEditor}
                className="flex h-7 shrink-0 items-center justify-center gap-2 border-t border-ink-700 bg-ink-900 text-bone-500 transition-colors hover:text-safelight-300"
                aria-label="Show edit bay"
              >
                <ChevronUp className="size-3.5" />
                <span className="tc">edit bay</span>
              </button>
            ) : (
              <EditorDock />
            )}
          </div>
        </div>
      )}
      {knowledgeOpen && <KnowledgeDialog onClose={() => setKnowledgeOpen(false)} />}
      {libraryOpen && <LibraryPanel onClose={() => setLibraryOpen(false)} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
