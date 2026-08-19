"use client";

import { useState } from "react";
import { BookOpen, FilePlus2, Trash2, X } from "lucide-react";
import { activeWorkspaceSelector, useStudio } from "@/lib/store";
import { readTimeAgo } from "@/lib/utils";

const MAX_DOC_CHARS = 200_000;

export function KnowledgeDialog({ onClose }: { onClose: () => void }) {
  const workspace = useStudio(activeWorkspaceSelector);
  const addKnowledge = useStudio((s) => s.addKnowledge);
  const removeKnowledge = useStudio((s) => s.removeKnowledge);

  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!workspace) return null;
  const ws = workspace;

  function add(nameText: string, contentText: string) {
    const trimmedName = nameText.trim() || `Note ${ws.knowledge.length + 1}`;
    if (!contentText.trim()) {
      setError("The document is empty.");
      return;
    }
    if (contentText.length > MAX_DOC_CHARS) {
      setError(`Too large (${contentText.length.toLocaleString()} chars, max 200k).`);
      return;
    }
    addKnowledge(ws.id, { name: trimmedName.slice(0, 120), content: contentText });
    setName("");
    setContent("");
    setError(null);
  }

  async function importFiles(files: FileList | null) {
    if (!files) return;
    setError(null);
    for (const file of Array.from(files)) {
      try {
        const text = await file.text();
        add(file.name.replace(/\.[^.]+$/, ""), text);
      } catch {
        setError(`Could not read ${file.name}.`);
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Workspace knowledge"
      >
        <div className="flex items-center gap-2 border-b border-ink-700 px-4 py-3">
          <BookOpen className="size-4 text-safelight-400" />
          <h2 className="font-display text-lg italic text-bone-50">
            Workspace knowledge
          </h2>
          <span className="tc">
            injected into every brief in “{workspace.name}”
          </span>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto rounded p-1 text-bone-500 hover:text-bone-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {workspace.knowledge.length === 0 ? (
            <p className="text-sm leading-relaxed text-bone-500">
              No knowledge yet. Paste a brand book, a script, character sheets,
              style rules — the director treats it as law and reuses it in every
              prompt.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {workspace.knowledge.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-center gap-3 rounded-lg border border-ink-700 bg-ink-850 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-bone-100">{doc.name}</p>
                    <p className="tc">
                      {doc.content.length.toLocaleString()} chars ·{" "}
                      {readTimeAgo(doc.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${doc.name}`}
                    onClick={() => removeKnowledge(workspace.id, doc.id)}
                    className="rounded p-1.5 text-bone-600 hover:text-rec-400"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-ink-700 p-4">
          {error && <p className="mb-2 text-xs text-rec-400">{error}</p>}
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Document name (e.g. Brand voice)"
              className="w-44 rounded-md border border-ink-600 bg-ink-850 px-2.5 py-2 text-sm text-bone-100 placeholder:text-bone-600 focus:border-safelight-600 focus:outline-none"
            />
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste knowledge here…"
              rows={3}
              className="min-w-0 flex-1 resize-none rounded-md border border-ink-600 bg-ink-850 px-2.5 py-2 text-sm text-bone-100 placeholder:text-bone-600 focus:border-safelight-600 focus:outline-none"
            />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => add(name, content)}
              disabled={!content.trim()}
              className="flex items-center gap-1.5 rounded-md bg-safelight-500 px-3 py-1.5 text-xs font-medium text-ink-950 transition-colors hover:bg-safelight-400 disabled:opacity-40"
            >
              <FilePlus2 className="size-3.5" /> Add to workspace
            </button>
            <label className="tc cursor-pointer rounded-md border border-ink-600 px-3 py-1.5 hover:border-safelight-600 hover:text-bone-300">
              import .md / .txt / .json
              <input
                type="file"
                accept=".md,.txt,.json,text/markdown,text/plain,application/json"
                multiple
                className="hidden"
                onChange={(e) => {
                  void importFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
