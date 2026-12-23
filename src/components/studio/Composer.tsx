"use client";

import { useRef, useState } from "react";
import { ArrowUp, LoaderCircle, Paperclip, Square, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PendingAttach } from "@/components/studio/ChatPanel";

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  onFiles: (files: FileList | null) => void;
  pending: PendingAttach[];
  onRemovePending: (assetId: string) => void;
  busy: boolean;
  onStop: () => void;
  notice: string | null;
}

export function Composer({
  value,
  onChange,
  onSend,
  onFiles,
  pending,
  onRemovePending,
  busy,
  onStop,
  notice,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const uploading = pending.some((p) => p.status === "uploading");
  const canSend = !busy && !uploading && (value.trim().length > 0 || pending.length > 0);

  return (
    <div
      className={cn(
        "shrink-0 border-t border-ink-700/80 bg-ink-900/95 px-3 pb-2 pt-2.5 transition-colors",
        dragging && "bg-safelight-950/30",
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Pending attachments */}
      {pending.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {pending.map((p) => (
            <div
              key={p.assetId}
              className={cn(
                "group flex items-center gap-2 rounded-lg border py-1 pl-1 pr-1 text-xs transition-colors",
                p.status === "failed"
                  ? "border-rec-500/50 bg-rec-900/20 text-rec-400"
                  : p.status === "ready"
                    ? "border-print-500/40 bg-ink-850 text-bone-200"
                    : "border-safelight-600/50 bg-ink-850 text-safelight-300",
              )}
              title={p.error ?? p.name}
            >
              <span className="relative shrink-0">
                {p.dataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.dataUrl} alt="" className="size-8 rounded-md object-cover" />
                ) : (
                  <span className="flex size-8 items-center justify-center rounded-md bg-ink-800 font-mono text-[9px] uppercase text-bone-400">
                    {p.kind.slice(0, 2)}
                  </span>
                )}
                {p.status === "uploading" && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-md bg-ink-950/60">
                    <LoaderCircle className="size-3.5 animate-spin text-safelight-400" />
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block max-w-36 truncate text-[11.5px] font-medium leading-tight">
                  {p.name}
                </span>
                <span className="mt-0.5 flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-wider text-bone-500">
                  <span
                    className={cn(
                      p.status === "failed" && "text-rec-400",
                      p.status === "ready" && "text-print-400",
                      p.status === "uploading" && "text-safelight-400",
                    )}
                  >
                    {p.status}
                  </span>
                  {p.size !== undefined && <span>· {fmtSize(p.size)}</span>}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => onRemovePending(p.assetId)}
                className="shrink-0 self-start rounded-md p-0.5 text-bone-500 opacity-50 transition-all duration-100 hover:bg-ink-700/70 hover:text-bone-100 hover:opacity-100 active:scale-90"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {notice && (
        <p className="mb-1.5 flex items-start gap-1.5 px-1 text-xs leading-snug text-rec-400">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      <div
        className={cn(
          "flex items-end gap-1.5 rounded-2xl border bg-gradient-to-b from-ink-850 to-ink-900 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-all duration-200 focus-within:border-safelight-500/60 focus-within:shadow-[0_0_28px_-8px_var(--color-safelight-500)] focus-within:ring-4 focus-within:ring-safelight-500/10",
          dragging && "border-safelight-500/70 bg-safelight-950/20 ring-4 ring-safelight-500/15",
        )}
      >
        <button
          type="button"
          aria-label="Attach images, video or audio"
          onClick={() => fileInputRef.current?.click()}
          className="mb-0.5 rounded-lg p-2 text-bone-400 transition-all duration-150 hover:bg-ink-800 hover:text-safelight-300 active:scale-90"
          title="Attach images, video or audio"
        >
          <Paperclip className="size-4" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = "";
          }}
        />

        <textarea
          ref={taRef}
          data-composer-input
          value={value}
          rows={1}
          placeholder={uploading ? "Uploading your reference…" : busy ? "The director is working…" : "Brief the director…"}
          className="max-h-40 min-h-[26px] flex-1 resize-none bg-transparent py-1.5 text-sm leading-relaxed text-bone-50 placeholder:text-bone-600/80 focus:outline-none"
          onChange={(e) => {
            onChange(e.target.value);
            const el = e.currentTarget;
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
          }}
          onKeyDown={(e) => {
            // isComposing + keyCode 229: don't send mid-IME-composition
            // (CJK input otherwise fires Enter while composing characters).
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              if (canSend) onSend(value);
            }
          }}
        />

        {busy ? (
          <button
            type="button"
            aria-label="Stop generating"
            onClick={onStop}
            className="rounded-lg bg-ink-800 p-2 text-bone-200 ring-1 ring-inset ring-ink-600 transition-all duration-150 hover:bg-rec-900 hover:text-rec-400 hover:ring-rec-500/40 active:scale-90"
          >
            <Square className="size-4" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Send"
            disabled={!canSend}
            onClick={() => {
              onSend(value);
              onChange("");
              if (taRef.current) taRef.current.style.height = "auto";
            }}
            className={cn(
              "group rounded-lg p-2 transition-all duration-150",
              canSend
                ? "bg-safelight-500 text-ink-950 shadow-[0_2px_14px_-2px_var(--color-safelight-500)] hover:bg-safelight-400 hover:shadow-[0_4px_18px_-2px_var(--color-safelight-500)] active:scale-90"
                : "cursor-not-allowed bg-ink-800 text-bone-600/70",
            )}
          >
            <ArrowUp
              className={cn("size-4 transition-transform duration-150", canSend && "group-hover:-translate-y-px")}
              strokeWidth={2.25}
            />
          </button>
        )}
      </div>
      <p className="tc mt-1.5 px-1 opacity-70">
        Enter to send · Shift+Enter for a new line
      </p>
    </div>
  );
}
