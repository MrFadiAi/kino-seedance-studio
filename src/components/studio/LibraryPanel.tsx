"use client";

import { useMemo, useRef, useState } from "react";
import {
  FolderPlus,
  Folder,
  ImagePlus,
  LinkIcon,
  Paperclip,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { activeWorkspaceSelector, settingsHeaders, useStudio } from "@/lib/store";
import { compressImage, cn } from "@/lib/utils";

/**
 * Folder-structured asset library. The folder paths and file names are part
 * of the agent's context — they carry the project's organization (e.g.
 * "Hotel Suite/Living room.jpg"), so the director can resolve "the living
 * room image" without asking.
 */
export function LibraryPanel({ onClose }: { onClose: () => void }) {
  const workspace = useStudio(activeWorkspaceSelector);
  const addAsset = useStudio((s) => s.addAsset);
  const updateAsset = useStudio((s) => s.updateAsset);
  const removeAsset = useStudio((s) => s.removeAsset);
  const createFolder = useStudio((s) => s.createFolder);
  const removeFolder = useStudio((s) => s.removeFolder);
  const renameFolder = useStudio((s) => s.renameFolder);
  const moveAsset = useStudio((s) => s.moveAsset);
  const setComposerAssets = useStudio((s) => s.setComposerAssets);
  const setComposerDraft = useStudio((s) => s.setComposerDraft);

  const [current, setCurrent] = useState<string | null>(null); // null = All
  const [newFolder, setNewFolder] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const folders = useMemo(() => {
    if (!workspace) return [] as string[];
    const set = new Set(workspace.folders);
    for (const a of workspace.assets) {
      if (a.folder) set.add(a.folder);
    }
    return [...set].sort();
  }, [workspace]);

  const assets = useMemo(() => {
    if (!workspace) return [];
    if (current === null) return workspace.assets;
    return workspace.assets.filter(
      (a) => a.folder === current || a.folder?.startsWith(`${current}/`),
    );
  }, [workspace, current]);

  if (!workspace) return null;
  const ws = workspace;

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        setError("Library accepts images (video/audio can be attached in chat).");
        continue;
      }
      try {
        const dataUrl = await compressImage(file);
        const asset = addAsset(ws.id, {
          kind: "image",
          name: file.name,
          dataUrl,
          folder: current && current !== "" ? current : undefined,
        });
        // Host it in the background so it can anchor image-to-video.
        setUploading((n) => n + 1);
        void (async () => {
          try {
            const blob = await (await fetch(dataUrl)).blob();
            const form = new FormData();
            form.append("file", new File([blob], file.name, { type: "image/jpeg" }));
            const res = await fetch("/api/seedance/upload", {
              method: "POST",
              headers: settingsHeaders(useStudio.getState().settings),
              body: form,
            });
            const data = (await res.json()) as { url?: string; error?: string };
            if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed.");
            useStudio.getState().updateAsset(ws.id, asset.id, { url: data.url });
          } catch {
            // Vision still works from the data URL; anchored generation will
            // surface the missing host when used.
          } finally {
            setUploading((n) => n - 1);
          }
        })();
      } catch (err) {
        setError(err instanceof Error ? err.message : `Could not read ${file.name}.`);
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
        className="flex h-[80vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Asset library"
      >
        <div className="flex items-center gap-2 border-b border-ink-700 px-4 py-3">
          <Folder className="size-4 text-safelight-400" />
          <h2 className="font-display text-lg italic text-bone-50">Asset library</h2>
          <span className="tc hidden sm:inline">
            folders + names are part of the director's brief
          </span>
          {uploading > 0 && <span className="tc text-safelight-400">hosting {uploading}…</span>}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto rounded p-1 text-bone-500 hover:text-bone-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Folder rail */}
          <nav className="w-52 shrink-0 space-y-1 overflow-y-auto border-r border-ink-800 p-3">
            <FolderItem
              label="All assets"
              count={ws.assets.length}
              active={current === null}
              onClick={() => setCurrent(null)}
            />
            {folders.map((f) => (
              <div key={f} className="group/folder relative">
                {renaming === f ? (
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      renameFolder(ws.id, f, renameDraft);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        renameFolder(ws.id, f, renameDraft);
                        setRenaming(null);
                      }
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    className="w-full rounded bg-ink-950 px-2 py-1 text-xs text-bone-100 outline outline-1 outline-safelight-600"
                  />
                ) : (
                  <FolderItem
                    label={f}
                    count={
                      ws.assets.filter((a) => a.folder === f || a.folder?.startsWith(`${f}/`))
                        .length
                    }
                    active={current === f}
                    onClick={() => setCurrent(f)}
                    actions={
                      <>
                        <button
                          type="button"
                          aria-label={`Rename ${f}`}
                          onClick={() => {
                            setRenaming(f);
                            setRenameDraft(f);
                          }}
                          className="rounded p-0.5 text-bone-600 opacity-0 hover:text-safelight-300 group-hover/folder:opacity-100"
                        >
                          <Pencil className="size-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${f}`}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete folder "${f}"? Its assets move to the library root.`,
                              )
                            ) {
                              removeFolder(ws.id, f);
                              if (current === f) setCurrent(null);
                            }
                          }}
                          className="rounded p-0.5 text-bone-600 opacity-0 hover:text-rec-400 group-hover/folder:opacity-100"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </>
                    }
                  />
                )}
              </div>
            ))}

            <div className="mt-3 flex gap-1">
              <input
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newFolder.trim()) {
                    createFolder(ws.id, newFolder);
                    setNewFolder("");
                  }
                }}
                placeholder="New folder…"
                className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-850 px-2 py-1 text-xs text-bone-100 placeholder:text-bone-600 focus:border-safelight-600 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Create folder"
                onClick={() => {
                  if (newFolder.trim()) {
                    createFolder(ws.id, newFolder);
                    setNewFolder("");
                  }
                }}
                className="rounded border border-ink-600 p-1.5 text-bone-400 hover:border-safelight-600 hover:text-safelight-300"
              >
                <FolderPlus className="size-3.5" />
              </button>
            </div>
          </nav>

          {/* Asset grid */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {error && <p className="mb-2 text-xs text-rec-400">{error}</p>}
            <div className="mb-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-md bg-safelight-500 px-3 py-1.5 text-xs font-medium text-ink-950 transition-colors hover:bg-safelight-400"
              >
                <ImagePlus className="size-3.5" />
                Upload to {current ?? "root"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <span className="tc">{assets.length} assets</span>
            </div>

            {assets.length === 0 ? (
              <div className="flex h-40 flex-col items-center justify-center gap-2 text-center">
                <p className="text-sm text-bone-500">
                  {current ? `“${current}” is empty.` : "No assets yet."}
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-bone-600">
                  Upload reference images (e.g. Hotel Suite/Living room.jpg). The
                  folder structure tells the director what each image is for.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {assets.map((asset) => (
                  <div
                    key={asset.id}
                    className="group/asset overflow-hidden rounded-lg border border-ink-700 bg-ink-850"
                  >
                    <div className="relative aspect-square bg-ink-950">
                      {asset.dataUrl || asset.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.dataUrl ?? asset.url}
                          alt={asset.name}
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="tc flex size-full items-center justify-center">
                          {asset.kind}
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={`Attach ${asset.name}`}
                        onClick={() => {
                          setComposerAssets([asset.id]);
                          setComposerDraft("");
                          onClose();
                        }}
                        className="absolute right-1.5 top-1.5 rounded bg-ink-950/80 p-1.5 text-bone-300 opacity-0 transition-opacity hover:text-safelight-300 group-hover/asset:opacity-100"
                      >
                        <Paperclip className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${asset.name}`}
                        onClick={() => removeAsset(ws.id, asset.id)}
                        className="absolute bottom-1.5 right-1.5 rounded bg-ink-950/80 p-1.5 text-bone-400 opacity-0 transition-opacity hover:text-rec-400 group-hover/asset:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1 px-2 py-1.5">
                      <p className="truncate text-xs text-bone-200" title={asset.name}>
                        {asset.name}
                      </p>
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={cn(
                            "tc flex items-center gap-1",
                            asset.url ? "text-print-400" : "text-bone-600",
                          )}
                          title={asset.url ? "Hosted — can anchor generations" : "Not hosted yet"}
                        >
                          <LinkIcon className="size-3" />
                          {asset.url ? "hosted" : "local"}
                        </span>
                        <select
                          aria-label={`Move ${asset.name}`}
                          value={asset.folder ?? ""}
                          onChange={(e) => moveAsset(ws.id, asset.id, e.target.value)}
                          className="max-w-28 rounded border border-ink-600 bg-ink-850 px-1 py-0.5 text-[10px] text-bone-400"
                        >
                          <option value="">root</option>
                          {[...new Set([...ws.folders, ...ws.assets.map((a) => a.folder ?? "")])]
                            .filter(Boolean)
                            .map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FolderItem({
  label,
  count,
  active,
  onClick,
  actions,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  actions?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors",
        active
          ? "bg-ink-800 text-bone-50"
          : "text-bone-400 hover:bg-ink-850 hover:text-bone-200",
      )}
    >
      <button type="button" onClick={onClick} className="min-w-0 flex-1 truncate text-left">
        {label}
      </button>
      <span className="tc shrink-0">{count}</span>
      {actions}
    </div>
  );
}
