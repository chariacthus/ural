"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpIcon, GlobeIcon, StopIcon } from "@/components/icons";
import { Chip } from "@/components/ui/controls";
import { MAX_TEXT_CHARS } from "@/lib/chat/contract";

/*
 * The composer (PLAN.md section 6): a pill pinned to the bottom with the web
 * chip, the model chip and a round white send button. Enter sends,
 * Shift+Enter adds a line.
 */

type Props = {
  /** An answer is streaming: the send button becomes a stop button. */
  busy: boolean;
  /** Sending is not possible at all right now (the daily limit). */
  blocked?: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  /** The "web" chip: search the web for the next message. */
  web: boolean;
  onWeb: (on: boolean) => void;
  /** The model chip. */
  modelChip: ReactNode;
  /** Shown above the pill: a calm notice, an error with a retry. */
  notice?: ReactNode;
};

/** The tallest the text box grows before it scrolls. */
const MAX_HEIGHT = 200;

export function Composer(props: Props) {
  const { busy, blocked = false } = props;
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && !blocked && text.trim().length > 0;

  function resize() {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    props.onSend(text.trim());
    setText("");
    requestAnimationFrame(resize);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // While an input method is composing a character, Enter belongs to it.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <form
      data-intro="composer"
      onSubmit={submit}
      className="sticky bottom-0 z-20 bg-gradient-to-t from-canvas from-70% to-transparent px-3 pt-6 pb-3 md:px-4 md:pb-4"
    >
      <div className="mx-auto w-full max-w-3xl">
        {props.notice}
        <div className="rounded-[28px] bg-surface px-3 pt-2 pb-2 focus-within:ring-1 focus-within:ring-line-strong">
          <textarea
            ref={box}
            rows={1}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              resize();
            }}
            onKeyDown={onKeyDown}
            placeholder="Message ural"
            aria-label="Message ural"
            maxLength={MAX_TEXT_CHARS}
            disabled={blocked}
            enterKeyHint="send"
            className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-2 text-base leading-6 text-fg outline-none placeholder:text-muted disabled:opacity-50"
          />
          <div className="flex items-center gap-2">
            <Chip
              active={props.web}
              aria-pressed={props.web}
              onClick={() => props.onWeb(!props.web)}
              icon={<GlobeIcon className="size-4" />}
            >
              web
            </Chip>
            {props.modelChip}
            <div className="flex-1" />
            {busy ? (
              <button
                type="button"
                onClick={props.onStop}
                aria-label="Stop"
                title="Stop"
                className="hit-44 flex size-9 shrink-0 items-center justify-center rounded-full bg-fg text-canvas"
              >
                <StopIcon className="size-5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send"
                title="Send"
                className="hit-44 flex size-9 shrink-0 items-center justify-center rounded-full bg-fg text-canvas transition-opacity disabled:opacity-30"
              >
                <ArrowUpIcon className="size-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
