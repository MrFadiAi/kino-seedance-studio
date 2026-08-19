"use client";

import { Fragment, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { ToolCard } from "@/components/studio/ToolCard";
import type { ChatThreadMessage } from "@/lib/types";

/** Renders one chat message from its parts: text, images, tool cards. */
export function MessageBubble({ message }: { message: ChatThreadMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      className={cn(
        "mb-3 flex animate-fade-up flex-col gap-2",
        isUser ? "items-end" : "items-start",
      )}
    >
      <span className={cn("tc", isUser ? "text-safelight-600" : "text-bone-600")}>
        {isUser ? "producer" : "director"}
      </span>
      {message.parts.map((part, i) => {
        if (part.type === "text" && part.text.trim()) {
          return isUser ? (
            <div
              key={`${message.id}-${i}`}
              className="max-w-[92%] rounded-lg rounded-br-sm border border-ink-600 bg-ink-800 px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap text-bone-100"
            >
              {part.text}
            </div>
          ) : (
            <div key={`${message.id}-${i}`} className="w-full max-w-[95%] text-sm leading-relaxed">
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
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${message.id}-${i}`}
              src={part.url}
              alt="attachment"
              className="max-h-44 rounded-lg border border-ink-600 object-cover"
            />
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

/** Minimal markdown: fenced code blocks (with copy), bold, inline code. */
function MarkdownLite({ text }: { text: string }) {
  const blocks = text.split(/```(?:\w*\n)?([\s\S]*?)```/g);
  return (
    <>
      {blocks.map((chunk, i) =>
        i % 2 === 1 ? (
          <CodeBlock key={i} code={chunk.replace(/\n$/, "")} />
        ) : (
          <Fragment key={i}>{chunk.trim() ? <Prose text={chunk} /> : null}</Fragment>
        ),
      )}
    </>
  );
}

function Prose({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-2 text-bone-100">
      {lines.map((line, i) => {
        if (!line.trim()) return null;
        const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={i}>
            {tokens.map((tok, j) => {
              if (tok.startsWith("**") && tok.endsWith("**")) {
                return (
                  <strong key={j} className="font-semibold text-safelight-300">
                    {tok.slice(2, -2)}
                  </strong>
                );
              }
              if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
                return (
                  <code
                    key={j}
                    className="rounded bg-ink-800 px-1 py-0.5 font-mono text-[0.8em] text-safelight-300"
                  >
                    {tok.slice(1, -1)}
                  </code>
                );
              }
              return <Fragment key={j}>{tok}</Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-2">
      <pre className="max-h-80 overflow-auto rounded-lg border border-ink-700 bg-ink-950 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-bone-300">
        {code}
      </pre>
      <button
        type="button"
        aria-label="Copy prompt"
        onClick={() => {
          void navigator.clipboard.writeText(code).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="absolute right-2 top-2 rounded border border-ink-600 bg-ink-900/90 p-1.5 text-bone-500 opacity-0 transition-opacity group-hover:opacity-100 hover:text-safelight-300"
      >
        {copied ? (
          <Check className="size-3.5 text-print-400" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </button>
    </div>
  );
}
