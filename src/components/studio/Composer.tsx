"use client";

import { useRef } from "react";
import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PendingAttach } from "@/components/studio/ChatPanel";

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
  const uploading = pending.some((p) => p.status === "uploading");
  const canSend = !busy && !uploading && (value.trim().length > 0 || pending.length > 0);

  return (
    <div className="shrink-0 border-t border-ink-700 bg-ink-900 p-2.5">
      {/* Pending attachments */}
      {pending.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {pending.map((p) => (
            <div
              key={p.assetId}
              className={cn(
                "group relative flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
                p.status === "failed"
                  ? "border-rec-500/50 text-rec-400"
                  : p.status === "ready"
                    ? "border-print-500/40 text-bone-300"
                    : "border-safelight-600/50 text-safelight-300",
              )}
              title={p.error ?? p.name}
            >
              {p.dataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.dataUrl} alt="" className="size-6 rounded object-cover" />
              ) : (
                <span className="tc">{p.kind}</span>
              )}
              <span className="max-w-32 truncate">{p.name}</span>
              <span className="tc">
                {p.status === "uploading"
                  ? "developing…"
                  : p.status === "ready"
                    ? "ready"
                    : "failed"}
              </span>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => onRemovePending(p.assetId)}
                className="opacity-60 hover:opacity-100"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {notice && (
        <p className="mb-1.5 px-1 text-xs leading-snug text-rec-400">{notice}</p>
      )}

      <div className="flex items-end gap-2 rounded-lg border border-ink-600 bg-ink-850 p-2 transition-colors focus-within:border-safelight-600">
        <button
          type="button"
          aria-label="Attach images, video or audio"
          onClick={() => fileInputRef.current?.click()}
          className="rounded p-1.5 text-bone-500 transition-colors hover:bg-ink-800 hover:text-safelight-400"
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
          placeholder={
            uploading ? "developing attachments…" : "Brief the director…"
          }
          className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent text-sm text-bone-100 placeholder:text-bone-500 focus:outline-none"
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
            className="rounded bg-ink-700 p-1.5 text-bone-300 transition-colors hover:bg-rec-900 hover:text-rec-400"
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
              "rounded p-1.5 transition-colors",
              canSend
                ? "bg-safelight-500 text-ink-950 hover:bg-safelight-400"
                : "bg-ink-700 text-bone-600",
            )}
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
      <p className="tc mt-1.5 px-1">
        enter to send · shift+enter newline · images are read by the director
      </p>
    </div>
  );
}
