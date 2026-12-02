"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon, FileIcon, ImageIcon } from "@/components/icons";
import type { ChatMessage } from "@/lib/chat/contract";
import { domainOf, shortModelName } from "@/lib/chat/display";
import { Markdown } from "./markdown";

/*
 * The conversation (PLAN.md section 6): the person's messages in a bubble on
 * the right, ural's answers as plain text on the left with Markdown, and
 * under an answer the model that wrote it and the web sources it used.
 */

/** A message as shown, which may still be arriving. */
export type ShownMessage = ChatMessage & {
  /** The answer is still streaming in. */
  pending?: boolean;
  /** The answer stopped before the model had finished. */
  cutOff?: boolean;
  /** ural is searching the web before answering. */
  searching?: boolean;
  /** How many facts this answer added to memory. */
  remembered?: number;
};

export function Messages({ messages }: { messages: ShownMessage[] }) {
  return (
    <ol className="flex flex-col gap-6">
      {messages.map((message) => (
        <li key={message.id}>
          {message.role === "user" ? <Question message={message} /> : <Answer message={message} />}
        </li>
      ))}
    </ol>
  );
}

function Question({ message }: { message: ShownMessage }) {
  return (
    <div className="flex flex-col items-end gap-2">
      <span className="sr-only">You said:</span>
      {message.attachments && message.attachments.length > 0 && (
        <ul className="flex max-w-[85%] flex-wrap justify-end gap-2" aria-label="Attached files">
          {message.attachments.map((file, index) => (
            <li
              key={`${file.name}-${index}`}
              className="flex h-8 max-w-full items-center gap-2 rounded-full border border-line-strong px-3 text-sm text-muted"
            >
              {file.type.startsWith("image/") ? (
                <ImageIcon className="size-4 shrink-0" />
              ) : (
                <FileIcon className="size-4 shrink-0" />
              )}
              <span className="truncate">{file.name}</span>
            </li>
          ))}
        </ul>
      )}
      {message.content && (
        <p className="max-w-[85%] rounded-3xl bg-raised px-4 py-2.5 break-words whitespace-pre-wrap">
          {message.content}
        </p>
      )}
    </div>
  );
}

function Answer({ message }: { message: ShownMessage }) {
  const waiting = message.pending && !message.content;

  return (
    <div>
      <span className="sr-only">ural said:</span>
      {waiting ? (
        <p
          role="status"
          aria-label={message.searching ? "ural is searching the web" : "ural is thinking"}
          className="flex h-6 items-center gap-1.5"
        >
          <span className="answer-dot" />
          <span className="answer-dot" />
          <span className="answer-dot" />
          {message.searching && <span className="ml-2 text-sm text-muted">Searching the web</span>}
        </p>
      ) : (
        <Markdown text={message.content} />
      )}

      {message.sources && message.sources.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Sources">
          {message.sources.map((source, index) => (
            <li key={source.url} className="max-w-full">
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="hit-44 flex h-8 max-w-full items-center gap-2 rounded-full bg-raised px-3 text-sm hover:bg-line-strong"
              >
                <span className="text-muted">{index + 1}</span>
                <span className="max-w-56 truncate">{source.title || domainOf(source.url)}</span>
                <span className="shrink-0 text-muted">{domainOf(source.url)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      {!message.pending && (
        <div className="mt-2 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <CopyButton text={message.content} />
          {message.model && <span>{shortModelName(message.model)}</span>}
          {message.cutOff && <span>The answer was cut off.</span>}
          {message.remembered ? <span>Saved to memory</span> : null}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused: the text can still be selected by hand.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : "Copy answer"}
      title={copied ? "Copied" : "Copy answer"}
      className="hit-44 -ml-1.5 flex size-8 items-center justify-center rounded-full hover:bg-raised hover:text-fg"
    >
      {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
    </button>
  );
}
