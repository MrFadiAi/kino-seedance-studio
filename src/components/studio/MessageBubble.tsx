"use client";

import { Fragment, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { ToolCard } from "@/components/studio/ToolCard";
import type { ChatThreadMessage } from "@/lib/types";

/**
 * Chat messages as film-lab paperwork:
 *  - director (AI) → "notes from the cutting room": ink note-cards with an
 *    amber safelight-spill rule down the left edge
 *  - producer (user) → "submitted briefs": right-aligned sheets tinted by the
 *    amber safelight
 */

/** Renders one chat message from its parts: text, images, tool cards. */
export function MessageBubble({ message }: { message: ChatThreadMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      className={cn(
        "mb-4 flex animate-fade-up flex-col gap-2 motion-reduce:animate-none",
        isUser ? "items-end" : "items-start",
      )}
    >
      {/* byline — cutting-room stamp */}
      <span
        className={cn(
          "flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em]",
          isUser ? "text-safelight-500" : "text-bone-400",
        )}
      >
        {!isUser && (
          <span className="flex size-4 items-center justify-center rounded-full border border-safelight-500/40 bg-safelight-500/10 font-display text-[10px] italic normal-case tracking-normal text-safelight-300">
            K
          </span>
        )}
        {isUser ? "producer" : "director"}
        {!isUser && (
          <span
            aria-hidden
            className="h-px w-4 bg-gradient-to-r from-safelight-500/50 to-transparent"
          />
        )}
      </span>
      {message.parts.map((part, i) => {
        if (part.type === "text" && part.text.trim()) {
          if (isUser) {
            const visible = part.text
              .replace(/\n*\s*\[attached assets:[\s\S]*?\]\s*$/i, "")
              .trim();
            if (!visible) return null;
            return (
              <div
                key={`${message.id}-${i}`}
                className="max-w-[92%] rounded-2xl rounded-br-md border border-safelight-500/25 bg-gradient-to-b from-safelight-950/45 to-ink-800 px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-bone-50"
              >
                {visible}
              </div>
            );
          }
          return (
            <div
              key={`${message.id}-${i}`}
              className="relative w-full max-w-[95%] overflow-hidden rounded-lg border border-ink-700 bg-ink-850 px-3.5 py-3 text-[13.5px] leading-relaxed"
            >
              {/* amber safelight spill along the note's left edge */}
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-safelight-500/70 via-safelight-500/25 to-transparent"
              />
              <MarkdownLite text={part.text} />
            </div>
          );
        }
        if (
          part.type === "file" &&
          part.mediaType?.startsWith("image/") &&
          (part.url.startsWith("data:") || part.url.startsWith("http"))
        ) {
          return (
            <div
              key={`${message.id}-${i}`}
              className="overflow-hidden rounded-lg border border-ink-600 bg-ink-950 p-1 shadow-hairline"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={part.url}
                alt="attachment"
                className="max-h-44 rounded-md object-cover"
              />
            </div>
          );
        }
        if (part.type.startsWith("tool-")) {
          return (
            <ToolCard
              key={`${message.id}-${i}`}
              part={part as never}
            />
          );
        }
        return null;
      })}
    </div>
  );
}

/** Minimal markdown: fenced code blocks (with copy), headings, lists, links, tables, quotes. */
function MarkdownLite({ text }: { text: string }) {
  // split into [prose, lang, code, prose, lang, code, …]
  const blocks = text.split(/```(\w*)\n?([\s\S]*?)```/g);
  return (
    <>
      {blocks.map((chunk, i) => {
        const slot = i % 3;
        if (slot === 0 && chunk.trim()) return <Prose key={i} text={chunk} />;
        if (slot === 2) {
          return (
            <CodeBlock
              key={i}
              code={chunk.replace(/\n$/, "")}
              lang={(blocks[i - 1] ?? "").trim()}
            />
          );
        }
        return null;
      })}
    </>
  );
}

const INLINE_RE =
  /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|\$\d[\d,]*(?:\.\d{1,2})?)/g;

function InlineTokens({ text }: { text: string }) {
  const tokens = text.split(INLINE_RE);
  return (
    <>
      {tokens.map((tok, j) => {
        if (!tok) return null;
        if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
          return (
            <strong key={j} className="font-semibold text-bone-50">
              {tok.slice(2, -2)}
            </strong>
          );
        }
        if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
          return (
            <code
              key={j}
              className="rounded-[4px] border border-ink-600/50 bg-ink-950 px-1 py-0.5 font-mono text-[0.82em] text-safelight-300"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }
        const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(tok);
        if (link) {
          return (
            <a
              key={j}
              href={link[2]}
              target="_blank"
              rel="noreferrer noopener"
              className="text-safelight-300 underline-offset-2 decoration-safelight-400/70 transition-colors hover:text-safelight-400 hover:underline"
            >
              {link[1]}
            </a>
          );
        }
        if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
          return (
            <em key={j} className="text-bone-200">
              {tok.slice(1, -1)}
            </em>
          );
        }
        // cost figures → tabular-nums chip (per-take quotes, tour summaries)
        if (/^\$\d/.test(tok)) {
          return (
            <span
              key={j}
              className="mx-px rounded-[4px] bg-safelight-500/10 px-1 py-px font-mono text-[0.84em] tabular-nums text-safelight-300"
            >
              {tok}
            </span>
          );
        }
        return <Fragment key={j}>{tok}</Fragment>;
      })}
    </>
  );
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

const HR_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const LIST_ITEM_RE = /^(\s*)(?:[-*+]\s+(.*)|(\d+)[.)]\s+(.*))$/;

/** True if a markdown block (heading, list, quote, table, rule…) starts at line i. */
function blockStartsAt(lines: string[], i: number): boolean {
  const t = lines[i].trim();
  if (!t) return true;
  if (HR_RE.test(t)) return true;
  if (HEADING_RE.test(t)) return true;
  if (t.startsWith(">")) return true;
  if (LIST_ITEM_RE.test(lines[i])) return true;
  if (
    t.startsWith("|") &&
    i + 1 < lines.length &&
    /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
  ) {
    return true;
  }
  return false;
}

function Prose({ text }: { text: string }) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // Markdown table: header row + separator row (|---|---|) + body rows
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      elements.push(
        <div
          key={`tbl-${i}`}
          className="my-3 overflow-x-auto rounded-lg border border-ink-700 bg-ink-950/50 first:mt-0 last:mb-0"
        >
          <table className="w-full border-collapse text-left text-[12px] tabular-nums">
            <thead>
              <tr className="border-b border-safelight-500/20 bg-ink-900/60">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-bone-400"
                  >
                    <InlineTokens text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-800/80">
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className="text-bone-200 transition-colors hover:bg-ink-900/40"
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 align-top">
                      <InlineTokens text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // horizontal rule
    if (HR_RE.test(line.trim())) {
      elements.push(
        <hr
          key={`hr-${i}`}
          className="my-3 h-px border-none bg-ink-700/80 first:mt-0 last:mb-0"
        />,
      );
      i++;
      continue;
    }

    // headings: # serif + amber hairline · ## serif · ###/#### mono labels
    const hm = line.trim().match(HEADING_RE);
    if (hm) {
      const level = hm[1].length;
      const content = hm[2];
      elements.push(
        level <= 1 ? (
          <h3
            key={`h-${i}`}
            className="mt-5 border-b border-safelight-500/25 pb-1 font-display text-[15px] font-semibold leading-snug tracking-wide text-bone-50 first:mt-0"
          >
            <InlineTokens text={content} />
          </h3>
        ) : level === 2 ? (
          <h4
            key={`h-${i}`}
            className="mt-5 font-display text-[14px] font-semibold leading-snug text-bone-50 first:mt-0"
          >
            <InlineTokens text={content} />
          </h4>
        ) : level === 3 ? (
          <div
            key={`h-${i}`}
            className="mt-5 font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-safelight-400 first:mt-0"
          >
            <InlineTokens text={content} />
          </div>
        ) : (
          <div
            key={`h-${i}`}
            className="mt-4 font-mono text-[10.5px] uppercase tracking-[0.14em] text-bone-400 first:mt-0"
          >
            <InlineTokens text={content} />
          </div>
        ),
      );
      i++;
      continue;
    }

    // blockquote: consecutive "> " lines under one amber rule
    if (line.trimStart().startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quote.push(lines[i].trimStart().replace(/^>\s?/, ""));
        i++;
      }
      elements.push(
        <blockquote
          key={`q-${i}`}
          className="my-3 border-l-2 border-safelight-500/60 bg-safelight-500/5 py-1.5 pl-3 pr-2 text-[13px] leading-[1.7] text-bone-300 first:mt-0 last:mb-0"
        >
          {quote.map((q, qi) => (
            <p key={qi}>
              <InlineTokens text={q} />
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // lists (one nesting level via 2-space indent)
    const firstItem = line.match(LIST_ITEM_RE);
    if (firstItem) {
      const ordered = Boolean(firstItem[3]);
      const items: { text: string; sub: boolean; n?: number }[] = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST_ITEM_RE);
        if (!m || Boolean(m[3]) !== ordered) break;
        items.push(
          ordered
            ? {
                text: m[4] ?? "",
                sub: (m[1]?.length ?? 0) >= 2,
                n: parseInt(m[3] ?? "1", 10),
              }
            : { text: m[2] ?? "", sub: (m[1]?.length ?? 0) >= 2 },
        );
        i++;
      }
      elements.push(
        <ListBlock key={`l-${i}`} items={items} ordered={ordered} />,
      );
      continue;
    }

    // paragraph: blank-line-separated group; single newlines stay as breaks
    const para: string[] = [];
    while (i < lines.length && !blockStartsAt(lines, i)) {
      para.push(lines[i].trim());
      i++;
    }
    elements.push(
      <p key={`p-${i}`} className="my-2 whitespace-pre-line first:mt-0 last:mb-0">
        <InlineTokens text={para.join("\n")} />
      </p>,
    );
  }

  return <div className="text-bone-100">{elements}</div>;
}

function ListBlock({
  items,
  ordered,
}: {
  items: { text: string; sub: boolean; n?: number }[];
  ordered: boolean;
}) {
  return (
    <div className="my-2.5 flex flex-col gap-1.5 first:mt-0 last:mb-0">
      {items.map((it, idx) => (
        <div
          key={idx}
          className={cn("flex items-start gap-2", it.sub && "pl-5")}
        >
          {ordered ? (
            <span
              aria-hidden
              className="w-5 shrink-0 pt-px font-mono text-[10.5px] leading-[1.75] tabular-nums text-safelight-400/90"
            >
              {String(it.n ?? idx + 1).padStart(2, "0")}
            </span>
          ) : (
            <span
              aria-hidden
              className={cn(
                "mt-[0.6em] size-1 shrink-0 rounded-full bg-safelight-500/60",
                it.sub && "bg-safelight-500/35",
              )}
            />
          )}
          <span className="min-w-0 flex-1">
            <InlineTokens text={it.text} />
          </span>
        </div>
      ))}
    </div>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-3 overflow-hidden rounded-lg border border-ink-700 bg-ink-950 first:mt-0 last:mb-0">
      <div className="flex items-center justify-between gap-2 border-b border-ink-700/70 bg-ink-900/70 py-1 pl-3 pr-1.5">
        <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-bone-500">
          {lang || "prompt"}
        </span>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy code"}
          onClick={() => {
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
          className={cn(
            "flex items-center gap-1 rounded px-1.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.12em] transition-colors",
            copied
              ? "text-print-400"
              : "text-bone-500 hover:text-safelight-300",
          )}
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="max-h-80 overflow-x-auto overflow-y-auto px-3.5 py-3 font-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words text-bone-300">
        {code}
      </pre>
    </div>
  );
}
