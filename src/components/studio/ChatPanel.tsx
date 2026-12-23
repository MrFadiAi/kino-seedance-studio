"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  Aperture,
  AudioLines,
  Clapperboard,
  DoorOpen,
  FileImage,
  Sparkles,
  TriangleAlert,
  Video as VideoIcon,
  ArrowDown,
  ArrowUpRight,
  type LucideIcon,
} from "lucide-react";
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
  size?: number;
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
  const [showJump, setShowJump] = useState(false);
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
            rooms: ctxRef.current?.rooms
              .slice(0, 40)
              .map((r) => ({
                id: r.id,
                label: r.label,
                type: r.type,
                photoCount: r.photoAssetIds.length,
                anchorAssetId: r.anchorAssetId,
                notes: r.notes,
              })),
            tour: ctxRef.current?.tour
              ? {
                  id: ctxRef.current.tour.id,
                  title: ctxRef.current.tour.title,
                  style: ctxRef.current.tour.style,
                  shots: ctxRef.current.tour.shots.map((s) => ({
                    id: s.id,
                    roomId: s.roomId,
                    order: s.order,
                    shotType: s.shotType,
                    status: s.status,
                    jobId: s.jobId,
                  })),
                }
              : undefined,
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
        const atlasP =
          isAtlas && input.params && typeof input.params === "object"
            ? (input.params as Record<string, unknown>)
            : undefined;
        addJob({
          id: output.jobId,
          workspaceId: workspace.id,
          status: "queued",
          requestId: output.requestId,
          provider,
          route: isAtlas ? "atlas-video" : ((output.route ?? input.route ?? "text-to-video") as RouteKind),
          atlasModel: isAtlas ? String(input.model ?? "") : undefined,
          atlasParams: atlasP,
          prompt: String(input.prompt ?? ""),
          params: {
            aspectRatio: (atlasP?.aspect_ratio ?? input.aspectRatio ?? "16:9") as never,
            duration: Number(atlasP?.duration ?? input.duration ?? 5),
            resolution: (atlasP?.resolution ?? input.resolution ?? "480p") as never,
            seed:
              typeof atlasP?.seed === "number"
                ? atlasP.seed
                : typeof input.seed === "number"
                  ? input.seed
                  : undefined,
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
          { assetId: asset.id, kind, name: file.name, dataUrl, status: "uploading", size: file.size },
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
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            setShowJump(el.scrollHeight - el.scrollTop - el.clientHeight > 160);
          }}
          className="h-full overflow-y-auto px-3 py-4"
        >
          {/* Capped reading measure — keeps lines comfortable on wide rails */}
          <div className="mx-auto flex w-full max-w-[560px] flex-col">
            {chat.messages.length === 0 ? <EmptyState onPick={setInput} /> : null}
            {chat.messages.map((message: ChatThreadMessage) => (
              <Fragment key={message.id}>
                <MessageBubble message={message} />
                {message.role === "user" ? <AttachmentFooter message={message} /> : null}
              </Fragment>
            ))}
            {(chat.status === "submitted" || chat.status === "streaming") && (
              <div className="mb-4 flex animate-fade-up items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-safelight-500/40 bg-safelight-500/10 font-display text-[10px] italic text-safelight-300">
                  K
                </span>
                <div className="rounded-xl border border-ink-700/70 bg-ink-850/60 px-3 py-2 shadow-btn">
                  <LoadingState label="directing" variant="Drive" />
                </div>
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
              <div className="mx-1 my-2 flex items-start gap-2 rounded-lg border border-rec-500/40 bg-rec-900/30 px-3 py-2.5 text-xs leading-relaxed text-rec-400">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{chatError ?? "The stream ended with an error. Try sending again."}</span>
              </div>
            )}
          </div>
        </div>
        {showJump && (
          <button
            type="button"
            aria-label="Jump to latest message"
            onClick={() =>
              scrollRef.current?.scrollTo({
                top: scrollRef.current.scrollHeight,
                behavior: "smooth",
              })
            }
            className="absolute bottom-3 left-1/2 z-10 flex h-7 -translate-x-1/2 animate-fade-up items-center gap-1.5 rounded-full border border-line bg-surface/95 px-3 text-[11px] font-medium text-ink-2 shadow-card backdrop-blur transition-colors duration-150 hover:border-safelight-500/50 hover:text-safelight-300"
          >
            <ArrowDown className="size-3" />
            latest
          </button>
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
  const suggestions: { title: string; text: string; icon: LucideIcon }[] = [
    {
      title: "Space walkthrough",
      text: "Create a stabilized, realistic walkthrough of the attached room photos",
      icon: DoorOpen,
    },
    {
      title: "Product spot",
      text: "A 6s perfume spot: amber glass, warm backlight, slow stabilized push-in",
      icon: Sparkles,
    },
    {
      title: "Living photograph",
      text: "Bring this attached photo to life with subtle natural motion and light",
      icon: Aperture,
    },
    {
      title: "Atmospheric establishing shot",
      text: "Establishing shot: quiet Tokyo alley at dusk, steam, soft neon reflections",
      icon: Clapperboard,
    },
  ];
  return (
    <div className="flex flex-col items-center gap-5 px-3 py-10 text-center">
      <div className="flex flex-col items-center gap-3">
        <div className="flex size-13 items-center justify-center rounded-2xl border border-safelight-500/30 bg-gradient-to-b from-safelight-500/15 to-transparent shadow-[0_0_32px_-10px_var(--color-safelight-500)]">
          <span className="font-display text-[26px] italic text-safelight-300">K</span>
        </div>
        <div className="sprockets h-1.5 w-20 opacity-50" aria-hidden />
      </div>
      <div className="max-w-xs">
        <p className="tc mb-1.5 opacity-70">production chat</p>
        <h3 className="font-display text-2xl italic text-bone-50">Your AI Director</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-bone-400">
          Attach room photos or describe a scene. Pick your model, length, and quality
          below to preview the exact cost before generating.
        </p>
      </div>
      <div className="grid w-full gap-2">
        {suggestions.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => onPick(s.text)}
            className="group flex items-center gap-2.5 rounded-xl border border-ink-700/90 bg-ink-850/70 px-3 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-safelight-500/50 hover:bg-ink-800 hover:shadow-[0_10px_24px_-14px_rgba(0,0,0,0.9),0_0_0_1px_rgba(245,158,27,0.12)] active:translate-y-0 active:scale-[0.98]"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-ink-700 bg-ink-800 text-bone-400 transition-colors duration-200 group-hover:border-safelight-500/40 group-hover:bg-safelight-500/10 group-hover:text-safelight-300">
              <s.icon className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-bone-100 transition-colors group-hover:text-safelight-300">
                {s.title}
              </span>
              <span className="mt-0.5 block line-clamp-1 text-[11.5px] text-bone-500">
                {s.text}
              </span>
            </span>
            <ArrowUpRight
              className="size-3.5 shrink-0 -translate-x-0.5 text-safelight-500/0 transition-all duration-200 group-hover:translate-x-0 group-hover:text-safelight-500/80"
              aria-hidden
            />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Quiet chip row under user messages naming every attached asset (incl.
 * video/audio, which the bubble itself can't render). Parses the
 * `[attached assets: …]` footer appended at send time. */
const ATTACH_FOOTER_RE = /\[attached assets: ([\s\S]*?)\]\s*$/i;
const ATTACH_ENTRY_RE = /asset:\S+ \((\w+), ([^)]+)\)/g;

function AttachmentFooter({ message }: { message: ChatThreadMessage }) {
  const entries: { kind: string; name: string }[] = [];
  for (const part of message.parts) {
    if (part.type !== "text") continue;
    const m = part.text.match(ATTACH_FOOTER_RE);
    if (!m) continue;
    for (const em of m[1].matchAll(ATTACH_ENTRY_RE)) {
      entries.push({ kind: em[1], name: em[2].trim() });
    }
  }
  if (!entries.length) return null;
  const icons: Record<string, LucideIcon> = {
    image: FileImage,
    video: VideoIcon,
    audio: AudioLines,
  };
  return (
    <div className="-mt-2.5 mb-4 flex flex-wrap justify-end gap-1 pr-1">
      {entries.map(({ kind, name }, i) => {
        const Icon = icons[kind] ?? FileImage;
        return (
          <span
            key={`${name}-${i}`}
            title={name}
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-ink-700/70 bg-ink-850/80 px-1.5 py-0.5 text-[10px] text-bone-500"
          >
            <Icon className="size-3 shrink-0 text-bone-600" aria-hidden />
            <span className="max-w-40 truncate">{name}</span>
          </span>
        );
      })}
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
    <div className="mb-2 mt-1 animate-fade-up">
      <p className="tc mb-1.5">follow-ups</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%_-_12px),transparent)]">
        {options.map((o, i) => (
          <button
            key={o}
            type="button"
            onClick={() => onPick(o)}
            className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-chip border border-line bg-surface px-2.5 text-[11.5px] text-ink-2 shadow-btn transition-all duration-150 hover:border-safelight-500/50 hover:bg-hover hover:text-safelight-300 active:scale-[0.95]"
            style={{ animation: `pop-in 250ms cubic-bezier(0.23,1,0.32,1) ${i * 80}ms both` }}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
