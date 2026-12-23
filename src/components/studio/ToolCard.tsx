"use client";

import { useEffect, useState } from "react";
import { retryJob } from "@/lib/jobs";
import { useStudio } from "@/lib/store";
import type { VideoJob } from "@/lib/types";
import { TourCard, type TourCardOutput } from "@/components/tour/TourCard";

/*
 * Tool call rows in the Beautiful UI "Tool Chips" pattern
 * (https://www.beautifului.dev/ — MIT, © 2026 Shane Levine):
 * compact hover-pill rows with icon→chevron swap, chip targets, and the
 * grid-rows 0fr→1fr expand. Wired to KINO's live job store.
 */

interface ToolPartView {
  type: string;
  state: string;
  input?: {
    prompt?: string;
    route?: string;
    model?: string;
    aspectRatio?: string;
    duration?: number;
    resolution?: string;
    seed?: number;
    title?: string;
    sourceVideoId?: string;
  };
  output?: {
    ok?: boolean;
    jobId?: string;
    requestId?: string;
    error?: string;
    kind?: string;
    downloadUrl?: string;
    verdict?: string;
    title?: string;
    bytes?: number;
  };
}

const VERBS: Record<string, string> = {
  generate_video: "Generate",
  edit_video: "Edit pass",
  extend_video: "Extend",
  atlas_generate_video: "Generate",
  atlas_check_prediction: "Check render",
  render_edit: "Assemble edit",
  inspect_take: "QA check",
  reshoot_matching: "Style reshoot",
  generate_voiceover: "Voiceover",
  generate_continuation: "Continue",
  atlas_account: "Account",
  plan_tour: "Plan tour",
};

const ICONS: Record<string, React.ReactNode> = {
  // film/clapper mark for generation
  generate_video: (
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20M7 5l2 5M14 5l2 5" />
    </g>
  ),
  // pencil for edit passes
  edit_video: (
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
    </g>
  ),
  // append arrow for extension
  extend_video: (
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 17l6-5-6-5M12 19h8" />
    </g>
  ),
};

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="absolute transition-[opacity,transform] duration-150"
      style={{ transform: open ? "rotate(0deg)" : "rotate(-90deg)" }}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/** One director tool call, rendered as a compact expandable row. */
export function ToolCard({ part }: { part: ToolPartView }) {
  const name = part.type.replace(/^tool-/, "");
  const input = part.input ?? {};
  const output = part.output;
  const jobId = output?.ok ? output.jobId : undefined;

  const job = useStudio((s) => {
    if (!jobId) return undefined;
    for (const w of s.workspaces) {
      const found = w.jobs.find((j) => j.id === jobId);
      if (found) return found;
    }
    return undefined;
  });

  const [open, setOpen] = useState(false);
  const streaming = part.state === "input-streaming";
  const calling = part.state === "input-available" && !output;
  const toolFailed = output && output.ok === false;

  const verb = VERBS[name] ?? name;
  const icon = ICONS[name] ?? ICONS.generate_video;
  const isAtlasTool = name === "atlas_generate_video";
  const target =
    input.title?.trim() ||
    (isAtlasTool && input.model ? `atlas · ${String(input.model)}` : "") ||
    defaultTarget(name, input);

  // A successful plan_tour renders as an interactive TourCard instead of the
  // generic row (spec §C UI contract). Streaming/calling/failed still use the row.
  if (output?.ok && output.kind === "tour") {
    return <TourCard output={output as unknown as TourCardOutput} />;
  }

  return (
    <div className="w-full max-w-[95%] animate-fade-up">
      {/* row */}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="group/row -mx-[3px] flex h-8 w-[calc(100%+6px)] min-w-0 items-center gap-2 rounded-control px-[3px] text-left transition-colors duration-100 hover:bg-hover-2"
      >
        <span className="relative flex size-4 shrink-0 items-center justify-center text-ink-3">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            className={`transition-opacity duration-100 group-hover/row:opacity-0 ${open ? "opacity-0" : ""}`}
          >
            {icon}
          </svg>
          <span className={`transition-opacity duration-150 group-hover/row:opacity-100 ${open ? "opacity-100" : "opacity-0"}`}>
            <Chevron open={open} />
          </span>
        </span>
        <span className="shrink-0 text-[12.5px] font-medium text-ink">{verb}</span>
        <span className="inline-flex h-5.5 min-w-0 flex-1 cursor-pointer items-center truncate rounded-chip bg-hover-2 px-1.5 text-[11.5px] text-ink-2 shadow-hairline transition-colors duration-100 hover:bg-line-strong">
          {target}
        </span>
        <RowStatus
          streaming={streaming}
          calling={calling}
          toolFailed={Boolean(toolFailed)}
          job={job}
        />
      </button>

      {/* expanded detail */}
      <div
        className="grid transition-[grid-template-rows,opacity] duration-300"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          opacity: open ? 1 : 0,
          transitionTimingFunction: "cubic-bezier(0.23, 1, 0.32, 1)",
        }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mt-0.5 mb-1 ml-2 flex flex-col gap-1 border-l border-line py-0.5 pl-3.5">
            <span className="text-[11.5px] leading-[1.6] text-ink-2">
              {[input.route, input.aspectRatio, input.duration !== undefined && `${input.duration}s`, input.resolution?.toUpperCase(), input.seed !== undefined && input.seed !== -1 && `seed ${input.seed}`]
                .filter(Boolean)
                .join("  ·  ")}
            </span>
            {input.prompt && (
              <p className="max-h-44 overflow-y-auto font-mono text-[11px] leading-[1.6] whitespace-pre-wrap text-ink-2">
                {input.prompt}
              </p>
            )}
            {toolFailed && (
              <span className="text-[11.5px] leading-[1.6] text-red">{output?.error}</span>
            )}
            {job?.status === "failed" && (
              <span className="flex flex-wrap items-center gap-2 text-[11.5px] leading-[1.6] text-red">
                {job.error ?? "Generation failed."}
                <button
                  type="button"
                  onClick={() => void retryJob(job)}
                  className="rounded-chip border border-red/40 px-2 py-0.5 text-[11px] text-red transition-colors hover:bg-red-tint"
                >
                  Retry
                </button>
              </span>
            )}
            {job?.status === "completed" && (
              <button
                type="button"
                onClick={() => useStudio.getState().selectJob(job.id)}
                className="mt-0.5 inline-flex w-fit items-center gap-1.5 rounded-chip bg-surface px-2 py-1 font-mono text-[11.5px] text-green shadow-btn transition-colors duration-100 hover:bg-hover"
                style={{ animation: "pop-in 250ms cubic-bezier(0.23,1,0.32,1) both" }}
              >
                <span>✓ on the canvas</span>
                <span className="text-ink-3">open in edit bay →</span>
              </button>
            )}
            {output?.downloadUrl && (
              <a
                href={output.downloadUrl}
                download
                className="mt-0.5 inline-flex w-fit items-center gap-1.5 rounded-chip bg-surface px-2 py-1 font-mono text-[11.5px] text-safelight-400 shadow-btn transition-colors duration-100 hover:bg-hover"
                style={{ animation: "pop-in 250ms cubic-bezier(0.23,1,0.32,1) both" }}
              >
                ✓ edit rendered — download MP4 ({((output.bytes ?? 0) / 1048576).toFixed(1)} MB)
              </a>
            )}
            {output?.verdict && (
              <p className="mt-0.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-bone-300">
                {output.verdict}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function defaultTarget(name: string, input: ToolPartView["input"]): string {
  if (name === "edit_video") return input?.sourceVideoId ? `take ${input.sourceVideoId.slice(0, 6)}` : "edit pass";
  if (name === "extend_video") return input?.sourceVideoId ? `take ${input.sourceVideoId.slice(0, 6)}` : "extension";
  return (input?.route ?? "text-to-video").replace(/-/g, " ");
}

function RowStatus({
  streaming,
  calling,
  toolFailed,
  job,
}: {
  streaming: boolean;
  calling: boolean;
  toolFailed: boolean;
  job?: VideoJob;
}) {
  const [elapsed, setElapsed] = useState(0);
  const running = job?.status === "queued" || job?.status === "rendering";
  useEffect(() => {
    if (!job || !running) return;
    setElapsed(Math.floor((Date.now() - job.createdAt) / 1000));
    const t = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - job.createdAt) / 1000)),
      1000,
    );
    return () => window.clearInterval(t);
  }, [job?.id, job?.createdAt, running]);

  if (streaming) return <span className="tc shrink-0 text-ink-3">composing…</span>;
  if (calling) return <span className="tc shrink-0 text-ink-3">sending…</span>;
  if (toolFailed) return <span className="tc shrink-0 text-red">failed</span>;
  if (!job) return null;
  if (job.status === "completed")
    return <span className="tc shrink-0 text-green">✓ canvas</span>;
  if (job.status === "failed") return <span className="tc shrink-0 text-red">failed</span>;
  return (
    <span className="tc flex shrink-0 items-center gap-1.5 text-accent">
      <span className="size-1.5 animate-rec-pulse rounded-full bg-red" />
      {job.status === "queued" ? "queued" : `${elapsed}s`}
    </span>
  );
}
