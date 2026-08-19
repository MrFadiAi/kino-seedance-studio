"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { activeWorkspaceSelector, settingsHeaders, useStudio } from "@/lib/store";
import { compressImage, friendlyError } from "@/lib/utils";
import { requestNotifyPermission, onAutoQA } from "@/lib/notify";
import { MessageBubble } from "@/components/studio/MessageBubble";
import { Composer } from "@/components/studio/Composer";
import { ModelBar } from "@/components/studio/ModelBar";
import LoadingState from "@/components/bui/LoadingState";
import type { ChatThreadMessage, MediaAsset, RouteKind } from "@/lib/types";

const CHAT_WIDTH_KEY = "kino-chat-width";
const CHAT_WIDTH_DEFAULT = 400;
const clampChatWidth = (v: number) => Math.max(300, Math.min(680, v));

function loadChatWidth(): number {
  const raw = Number(localStorage.getItem(CHAT_WIDTH_KEY));
  return Number.isFinite(raw) && raw >= 300 ? clampChatWidth(raw) : CHAT_WIDTH_DEFAULT;
}

export interface PendingAttach {
  assetId: string;
  kind: "image" | "video" | "audio";
  name: string;
  dataUrl?: string;
  status: "uploading" | "ready" | "failed";
  error?: string;
}

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export function ChatPanel() {
  const workspace = useStudio(activeWorkspaceSelector);
  const workspaceId = workspace?.id ?? "";
  const addJob = useStudio((s) => s.addJob);
  const syncMessages = useStudio((s) => s.syncMessages);
  const addAsset = useStudio((s) => s.addAsset);
  const updateAsset = useStudio((s) => s.updateAsset);
  const composerDraft = useStudio((s) => s.composerDraft);
  const setComposerDraft = useStudio((s) => s.setComposerDraft);

  const [pending, setPending] = useState<PendingAttach[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [chatWidth, setChatWidth] = useState(loadChatWidth);
  const dragWidth = useRef(chatWidth);
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_WIDTH_KEY, String(chatWidth));
    } catch {
      // cosmetic
    }
  }, [chatWidth]);

  // Latest workspace manifest for the request body — read via ref so the
  // transport always sends fresh context without being reconstructed.
  const ctxRef = useRef(workspace);
  ctxRef.current = workspace;
  const settings = useStudio((s) => s.settings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeSkillId = useStudio((s) => s.activeSkillId);
  const skillRef = useRef(activeSkillId);
  skillRef.current = activeSkillId;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages }) => ({
          headers: {
            "Content-Type": "application/json",
            ...settingsHeaders(settingsRef.current),
          },
          body: {
            // Send a bounded window: the full thread would eventually exceed
            // the server's message cap (and Anthropic's request limits).
            // Persisted-stripped image parts are dropped — their data URLs
            // were removed for quota and would be invalid image parts.
            messages: messages.slice(-40).map((m) => ({
              ...m,
              parts: m.parts.filter(
                (p) =>
                  !(
                    p.type === "file" &&
                    typeof p.url === "string" &&
                    p.url.startsWith("stripped:")
                  ),
              ),
            })),
            skill: skillRef.current ?? undefined,
            knowledge: ctxRef.current?.knowledge
              .slice(-20)
              .map(({ name, content }) => ({ name, content })),
            assets: ctxRef.current?.assets
              .slice(0, 120)
              .map((a) => ({ id: a.id, kind: a.kind, name: a.name, url: a.url })),
            jobs: ctxRef.current?.jobs
              .slice(0, 40)
              .map((j) => ({
                id: j.id,
                prompt: j.prompt,
                route: j.route,
                status: j.status,
                videoUrl: j.videoUrl,
                durationSec: j.durationSec,
                requestId: j.requestId,
                provider: j.provider,
              })),
          },
        }),
      }),
    [],
  );

  const chat = useChat({
    transport,
    messages: workspace?.messages ?? [],
    onError: (error: Error) => {
      // Surface route-level failures (503 missing key, 400 bad request).
      setChatError(friendlyError(error.message.slice(0, 400)));
    },
  });

  // ── Persist thread (debounced-ish: on length change or stream settle) ──
  const messagesRef = useRef(chat.messages);
  messagesRef.current = chat.messages;
  useEffect(() => {
    if (!workspaceId) return;
    syncMessages(workspaceId, chat.messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.messages.length, chat.status, workspaceId]);

  // ── Flush the thread on unmount (workspace switch) so the reply tail and
  // tool outputs are not lost mid-stream. ──
  useEffect(() => {
    return () => {
      const wsId = workspaceId;
      const latest = messagesRef.current;
      if (wsId) {
        useStudio.getState().syncMessages(wsId, latest);
      }
    };
  }, [workspaceId]);

  // ── Autoscroll ──
  const lastLength = chat.messages[chat.messages.length - 1]?.parts.length ?? 0;
  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [chat.messages.length, lastLength]);

  // ── Tool results → canvas jobs ──
  useEffect(() => {
    if (!workspace) return;
    const known = new Set(workspace.jobs.map((j) => j.id));
    for (const message of chat.messages) {
      for (const part of message.parts) {
        if (!part.type.startsWith("tool-")) continue;
        const p = part as {
          type: string;
          state?: string;
          input?: unknown;
          output?: unknown;
        };
        // Voiceover results become workspace audio assets (usable in the Sequencer).
        if (p.type === "tool-generate_voiceover") {
          const vo = p.output as
            | { ok?: boolean; kind?: string; audioUrl?: string; title?: string }
            | undefined;
          if (vo?.ok && vo.kind === "audio" && vo.audioUrl) {
            const already = workspace.assets.some((a) => a.url === vo.audioUrl);
            if (!already) {
              useStudio.getState().addAsset(workspace.id, {
                kind: "audio",
                name: vo.title ?? "Voiceover",
                url: vo.audioUrl,
              });
            }
          }
          continue;
        }
        const output = p.output as
          | {
              ok?: boolean;
              jobId?: string;
              requestId?: string;
              route?: RouteKind;
              provider?: "muapi" | "atlas";
              error?: string;
              inputs?: {
                imageUrl?: string;
                imagesList?: string[];
                videosList?: string[];
                audiosList?: string[];
                video?: string;
                lastImage?: string;
              };
            }
          | undefined;
        if (!output?.ok || !output.jobId || !output.requestId) continue;
        if (known.has(output.jobId)) continue;
        const input = (p.input ?? {}) as Record<string, unknown>;
        const provider = output.provider ?? "muapi";
        const isAtlas = provider === "atlas";
        addJob({
          id: output.jobId,
          workspaceId: workspace.id,
          status: "queued",
          requestId: output.requestId,
          provider,
          route: isAtlas ? "atlas-video" : ((output.route ?? input.route ?? "text-to-video") as RouteKind),
          atlasModel: isAtlas ? String(input.model ?? "") : undefined,
          atlasParams: isAtlas && input.params && typeof input.params === "object"
            ? (input.params as Record<string, unknown>)
            : undefined,
          prompt: String(input.prompt ?? ""),
          params: {
            aspectRatio: (input.aspectRatio ?? "16:9") as never,
            duration: Number(input.duration ?? 5),
            resolution: (input.resolution ?? "480p") as never,
            seed: typeof input.seed === "number" ? input.seed : undefined,
            variant: (input.variant ?? "standard") as never,
          },
          inputs: output.inputs ?? {
            video:
              typeof input.sourceVideoId === "string"
                ? workspace.jobs.find((j) => j.id === input.sourceVideoId)?.videoUrl
                : undefined,
          },
          createdAt: Date.now(),
        });
        known.add(output.jobId);
      }
    }
  }, [chat.messages, workspace, addJob]);

  // ── Auto-QA: subscribe to completion events; batch siblings and nudge the
  // director to vision-inspect once the chat is idle. ──
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const autoQARef = useRef<string[]>([]);
  useEffect(() => {
    return onAutoQA((jobId) => {
      console.log("[auto-QA] completion event:", jobId);
      if (autoQARef.current.includes(jobId)) return;
      autoQARef.current.push(jobId);
      const flush = () => {
        const batch = autoQARef.current;
        if (!batch.length) return;
        if (chatRef.current.status !== "ready") {
          console.log("[auto-QA] chat busy, holding batch", batch);
          return; // retried by the interval below
        }
        autoQARef.current = [];
        console.log("[auto-QA] sending trigger for", batch);
        chatRef.current.sendMessage({
          role: "user",
          parts: [
            {
              type: "text",
              text: `[auto-QA trigger] ${batch.length === 1 ? `Take ${batch[0]} just completed` : `${batch.length} takes just completed (${batch.join(", ")})`} — run inspect_take on ${batch.length === 1 ? "it" : "each of them in this turn"} now and report the verdict(s) tersely. If any verdict is not "pass", propose the specific corrected reshoot (prompt fix included) but do NOT fire it without my approval.`,
            },
          ],
        });
      };
      // Batch window: siblings from a multi-shot render land within seconds.
      window.setTimeout(flush, 2500);
      // Safety net: flush held batches whenever the chat frees up; stop once empty.
      const retry = window.setInterval(() => {
        if (autoQARef.current.length && chatRef.current.status === "ready") {
          flush();
          if (!autoQARef.current.length) window.clearInterval(retry);
        } else if (!autoQARef.current.length) {
          window.clearInterval(retry);
        }
      }, 5000);
      window.setTimeout(() => window.clearInterval(retry), 120_000);
    });
  }, []);

  // ── Composer draft (from editor dock actions) ──
  useEffect(() => {
    if (composerDraft !== null) {
      setInput(composerDraft);
      setComposerDraft(null);
    }
  }, [composerDraft, setComposerDraft]);

  // ── Library → composer attachments (from the asset library panel) ──
  const composerAssetIds = useStudio((s) => s.composerAssetIds);
  const setComposerAssets = useStudio((s) => s.setComposerAssets);
  useEffect(() => {
    if (!composerAssetIds || !workspace) return;
    const toAdd = composerAssetIds
      .map((id) => workspace.assets.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    if (toAdd.length) {
      setPending((prev) => {
        const existing = new Set(prev.map((p) => p.assetId));
        return [
          ...prev,
          ...toAdd
            .filter((a) => !existing.has(a.id))
            .map((a) => ({
              assetId: a.id,
              kind: a.kind,
              name: a.folder ? `${a.folder}/${a.name}` : a.name,
              dataUrl: a.dataUrl,
              status: a.url ? ("ready" as const) : ("uploading" as const),
            })),
        ];
      });
      // Library assets never uploaded yet: host them now so they can anchor
      // image-to-video work.
      for (const asset of toAdd) {
        if (asset.url || !asset.dataUrl || asset.kind !== "image") continue;
        void (async () => {
          try {
            const blob = await (await fetch(asset.dataUrl as string)).blob();
            const form = new FormData();
            form.append("file", new File([blob], asset.name, { type: "image/jpeg" }));
            const res = await fetch("/api/seedance/upload", {
              method: "POST",
              headers: settingsHeaders(useStudio.getState().settings),
              body: form,
            });
            const data = (await res.json()) as { url?: string; error?: string };
            if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed.");
            useStudio.getState().updateAsset(workspace.id, asset.id, { url: data.url });
            setPending((prev) =>
              prev.map((p) => (p.assetId === asset.id ? { ...p, status: "ready" } : p)),
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Upload failed.";
            setPending((prev) =>
              prev.map((p) =>
                p.assetId === asset.id ? { ...p, status: "failed", error: msg } : p,
              ),
            );
          }
        })();
      }
    }
    setComposerAssets(null);
  }, [composerAssetIds, workspace, setComposerAssets]);

  // ── Attachments ──
  async function handleFiles(files: FileList | null) {
    if (!files?.length || !workspace) return;
    setAttachError(null);
    for (const file of Array.from(files)) {
      if (file.size > MAX_UPLOAD_BYTES) {
        setAttachError(`${file.name} is over 30 MB.`);
        continue;
      }
      try {
        let dataUrl: string | undefined;
        let kind: PendingAttach["kind"] = "image";
        if (file.type.startsWith("image/")) {
          kind = "image";
          dataUrl = await compressImage(file);
        } else if (file.type.startsWith("video/")) {
          kind = "video";
        } else if (file.type.startsWith("audio/")) {
          kind = "audio";
        } else {
          setAttachError(`Unsupported file type: ${file.name}`);
          continue;
        }

        const asset: MediaAsset = addAsset(workspace.id, {
          kind,
          name: file.name,
          dataUrl,
        });
        setPending((prev) => [
          ...prev,
          { assetId: asset.id, kind, name: file.name, dataUrl, status: "uploading" },
        ]);

        void (async () => {
          try {
            const form = new FormData();
            form.append("file", file);
            const res = await fetch("/api/seedance/upload", {
              method: "POST",
              headers: settingsHeaders(useStudio.getState().settings),
              body: form,
            });
            const data = (await res.json()) as { url?: string; error?: string };
            if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed.");
            updateAsset(workspace.id, asset.id, { url: data.url });
            setPending((prev) =>
              prev.map((p) => (p.assetId === asset.id ? { ...p, status: "ready" } : p)),
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Upload failed.";
            setPending((prev) =>
              prev.map((p) =>
                p.assetId === asset.id ? { ...p, status: "failed", error: msg } : p,
              ),
            );
            setAttachError(`${file.name}: ${msg}`);
          }
        })();
      } catch (err) {
        setAttachError(
          err instanceof Error ? err.message : `Could not read ${file.name}.`,
        );
      }
    }
  }

  function removePending(assetId: string) {
    setPending((prev) => prev.filter((p) => p.assetId !== assetId));
  }

  function handleSend(text: string) {
    if (chat.status !== "ready" && chat.status !== "error") return;
    const attachments = pending;
    if (!text && attachments.length === 0) return;
    // First send is the natural gesture to ask for take-ready notifications.
    void requestNotifyPermission();

    const imageParts = attachments
      .filter((p) => p.kind === "image" && p.dataUrl)
      .map((p) => ({
        type: "file" as const,
        mediaType: "image/jpeg",
        url: p.dataUrl as string,
      }));
    const footer = attachments.length
      ? `\n\n[attached assets: ${attachments
          .map((p) => `asset:${p.assetId} (${p.kind}, ${p.name})`)
          .join("; ")}]`
      : "";

    chat.sendMessage({
      role: "user",
      parts: [{ type: "text", text: text + footer }, ...imageParts],
    });
    setInput("");
    setPending([]);
    setAttachError(null);
    setChatError(null);
  }

  if (!workspace) return null;

  return (
    <aside
      className="relative flex shrink-0 flex-col border-r border-ink-700 bg-ink-900"
      style={{ width: chatWidth }}
    >
      {/* Right-edge resize handle — drag to widen/narrow the chat. */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="drag to resize · double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          const x0 = e.clientX;
          const w0 = chatWidth;
          const move = (ev: PointerEvent) => setChatWidth(clampChatWidth(w0 + (ev.clientX - x0)));
          const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
          };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        }}
        onDoubleClick={() => setChatWidth(CHAT_WIDTH_DEFAULT)}
        className="group absolute right-0 top-0 z-20 h-full w-1.5 cursor-col-resize touch-none"
      >
        <div className="h-full w-full rounded-full transition-colors group-hover:bg-safelight-600/50" />
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {chat.messages.length === 0 ? <EmptyState onPick={setInput} /> : null}
        {chat.messages.map((message: ChatThreadMessage) => (
          <MessageBubble key={message.id} message={message} />
        ))}
        {(chat.status === "submitted" || chat.status === "streaming") && (
          <div className="px-1 py-2">
            <LoadingState label="directing" variant="Drive" />
          </div>
        )}
        {chat.status === "ready" && chat.messages.length > 0 && (
          <FollowUps
            lastMessage={chat.messages[chat.messages.length - 1]}
            workspaceId={workspace.id}
            onPick={setInput}
          />
        )}
        {chat.status === "error" && (
          <div className="mx-1 my-2 rounded border border-rec-500/40 bg-rec-900/30 px-3 py-2 text-xs leading-relaxed text-rec-400">
            {chatError ?? "The stream ended with an error. Try sending again."}
          </div>
        )}
      </div>
      <ModelBar />
      <Composer
        value={input}
        onChange={setInput}
        onSend={handleSend}
        onFiles={handleFiles}
        pending={pending}
        onRemovePending={removePending}
        busy={chat.status === "submitted" || chat.status === "streaming"}
        onStop={chat.stop}
        notice={attachError}
      />
    </aside>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  const suggestions = [
    "A 10s perfume spot: amber glass, backlight, slow push-in",
    "Storyboard a 30s car chase in the rain, then generate shot 1",
    "Turn this image into a living portrait (I'll attach it)",
    "Establishing shot: Tokyo alley at dusk, steam, neon reflections",
  ];
  return (
    <div className="flex flex-col items-center gap-4 px-2 py-8 text-center">
      <div className="flex size-12 items-center justify-center rounded-full border border-ink-600">
        <span className="font-display text-xl italic text-safelight-400">K</span>
      </div>
      <div>
        <h3 className="font-display text-xl italic text-bone-100">Your director.</h3>
        <p className="mt-1 text-xs leading-relaxed text-bone-500">
          Brief me like a producer. I craft the cinematic prompt, call Seedance
          2.5, and the footage develops on your canvas.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-md border border-ink-700 bg-ink-850 px-3 py-2 text-left text-xs text-bone-300 transition-colors hover:border-safelight-600 hover:text-bone-50"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Follow-up chips in the Beautiful UI "Streaming Text" pattern
 * (https://www.beautifului.dev/ — MIT, © 2026 Shane Levine): after the last
 * assistant turn finishes with a completed video, offer the obvious next
 * director moves.
 */
function FollowUps({
  lastMessage,
  workspaceId,
  onPick,
}: {
  lastMessage: ChatThreadMessage;
  workspaceId: string;
  onPick: (text: string) => void;
}) {
  const hasCompletedTake = useStudio((s) => {
    const ws = s.workspaces.find((w) => w.id === workspaceId);
    if (!ws || lastMessage.role !== "assistant") return false;
    for (const part of lastMessage.parts) {
      if (!part.type.startsWith("tool-")) continue;
      const output = (part as { output?: { ok?: boolean; jobId?: string } }).output;
      if (output?.ok && output.jobId) {
        const job = ws.jobs.find((j) => j.id === output.jobId);
        if (job?.status === "completed") return true;
      }
    }
    return false;
  });

  if (!hasCompletedTake) return null;
  const options = [
    "Generate a variant with a new seed",
    "Extend the latest shot forward",
    "Refine the latest shot with an edit pass",
  ];
  return (
    <div className="mt-1 mb-2 animate-fade-up">
      <p className="tc mb-1.5">follow-ups</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o, i) => (
          <button
            key={o}
            type="button"
            onClick={() => onPick(o)}
            className="inline-flex h-7 items-center rounded-chip bg-surface px-2 text-[11.5px] text-ink shadow-btn transition-colors duration-100 hover:bg-hover"
            style={{ animation: `pop-in 250ms cubic-bezier(0.23,1,0.32,1) ${i * 80}ms both` }}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
