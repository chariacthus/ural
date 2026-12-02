"use client";

import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpIcon,
  CloseIcon,
  FileIcon,
  GlobeIcon,
  ImageIcon,
  MicIcon,
  PlusIcon,
  StopIcon,
} from "@/components/icons";
import { Chip, IconButton } from "@/components/ui/controls";
import { MAX_TEXT_CHARS, type Attachment } from "@/lib/chat/contract";
import { ACCEPT, describeAttachment, prepareAttachments } from "@/lib/client/attachments";
import {
  installVoice,
  probeVoice,
  startVoice,
  type VoiceSession,
  type VoiceState,
} from "@/lib/client/voice";

/*
 * The composer (PLAN.md section 6): a pill pinned to the bottom with "+" for
 * files, the web chip, the model chip, a microphone (only where speech can be
 * recognised on the device) and a round white send button. Enter sends,
 * Shift+Enter adds a line.
 *
 * Files are read here in the browser and travel with the one message
 * (PLAN.md section 8.4); nothing is stored.
 */

type Props = {
  /** An answer is streaming: the send button becomes a stop button. */
  busy: boolean;
  /** Sending is not possible at all right now (the daily limit). */
  blocked?: boolean;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  /** The "web" chip: search the web for the next message. Without `onWeb` there is no chip. */
  web: boolean;
  onWeb?: (on: boolean) => void;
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
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(false);
  const [fileNotices, setFileNotices] = useState<string[]>([]);
  const [voice, setVoice] = useState<VoiceState>({ kind: "hidden" });
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const session = useRef<VoiceSession | null>(null);

  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const canSend = !busy && !blocked && !reading && hasContent;

  // The microphone exists only if this browser can recognise the person's
  // own language on the device.
  useEffect(() => {
    let current = true;
    void probeVoice(navigator.language).then((state) => {
      if (current) setVoice(state);
    });
    return () => {
      current = false;
      session.current?.abort();
    };
  }, []);

  function resize() {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }

  async function addFiles(files: File[]) {
    if (files.length === 0 || blocked) return;
    setReading(true);
    try {
      const prepared = await prepareAttachments(files, { existing: attachments });
      setAttachments(prepared.attachments);
      setFileNotices(prepared.notices);
    } catch {
      setFileNotices(["Those files could not be read. Try again."]);
    } finally {
      setReading(false);
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    session.current?.stop();
    props.onSend(text.trim(), attachments);
    setText("");
    setAttachments([]);
    setFileNotices([]);
    requestAnimationFrame(resize);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // While an input method is composing a character, Enter belongs to it.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.files);
    if (files.length === 0) return; // ordinary text: let it paste
    event.preventDefault();
    void addFiles(files);
  }

  function onDrop(event: DragEvent<HTMLFormElement>) {
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    event.preventDefault();
    void addFiles(files);
  }

  async function toggleVoice() {
    if (listening) {
      session.current?.stop();
      return;
    }
    if (voice.kind === "hidden") return;
    if (voice.kind === "installable") {
      // The download needs the click itself, so nothing may be awaited before it.
      const installed = await installVoice(voice.lang);
      if (!installed) return setVoice({ kind: "hidden" });
      setVoice({ kind: "ready", lang: voice.lang });
    }
    const started = startVoice(voice.lang, {
      onInterim: setInterim,
      onFinal: (words) => {
        setText((before) => `${before}${before && !/\s$/.test(before) ? " " : ""}${words.trim()}`);
        requestAnimationFrame(resize);
      },
      onEnd: (error) => {
        session.current = null;
        setListening(false);
        setInterim("");
        // The language pack is gone or was refused: look again.
        if (error === "language-not-supported" || error === "service-not-allowed") {
          void probeVoice(navigator.language).then(setVoice);
        }
      },
    });
    if (!started) return setVoice({ kind: "hidden" });
    session.current = started;
    setListening(true);
  }

  return (
    <form
      data-intro="composer"
      onSubmit={submit}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={onDrop}
      className="sticky bottom-0 z-20 bg-gradient-to-t from-canvas from-70% to-transparent px-3 pt-6 pb-3 md:px-4 md:pb-4"
    >
      <div className="mx-auto w-full max-w-3xl">
        {props.notice}

        {fileNotices.length > 0 && (
          <div
            role="status"
            className="mb-2 flex items-start gap-3 rounded-2xl border border-line-strong bg-canvas px-4 py-3 text-sm text-muted"
          >
            <ul className="min-w-0 flex-1 space-y-1">
              {fileNotices.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setFileNotices([])}
              aria-label="Dismiss"
              className="hit-44 -mr-1 flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-raised hover:text-fg"
            >
              <CloseIcon className="size-4" />
            </button>
          </div>
        )}

        <div className="rounded-[28px] bg-surface px-3 pt-2 pb-2 focus-within:ring-1 focus-within:ring-line-strong">
          {attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2 px-1 pt-1 pb-2" aria-label="Attached files">
              {attachments.map((attachment, index) => {
                const about = describeAttachment(attachment);
                return (
                  <li
                    key={`${attachment.name}-${index}`}
                    className="flex h-9 max-w-full items-center gap-2 rounded-full bg-raised pr-1 pl-3 text-sm"
                  >
                    {about.kind === "image" ? (
                      <ImageIcon className="size-4 shrink-0 text-muted" />
                    ) : (
                      <FileIcon className="size-4 shrink-0 text-muted" />
                    )}
                    <span className="max-w-40 truncate">{about.name}</span>
                    <span className="shrink-0 text-xs text-muted">{about.detail}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((list) => list.filter((_, i) => i !== index))}
                      aria-label={`Remove ${about.name}`}
                      className="hit-44 flex size-7 shrink-0 items-center justify-center rounded-full text-muted hover:bg-line-strong hover:text-fg"
                    >
                      <CloseIcon className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <textarea
            ref={box}
            rows={1}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              resize();
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={listening ? "Listening…" : "Message ural"}
            aria-label="Message ural"
            maxLength={MAX_TEXT_CHARS}
            disabled={blocked}
            enterKeyHint="send"
            className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-2 text-base leading-6 text-fg outline-none placeholder:text-muted disabled:opacity-50 pointer-coarse:py-2.5"
          />
          {interim && (
            <p aria-live="polite" className="px-2 pb-1 text-sm text-muted">
              {interim}
            </p>
          )}

          <div className="flex items-center gap-1.5">
            <input
              ref={picker}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = ""; // so the same file can be picked again
                void addFiles(files);
              }}
            />
            <IconButton
              label={reading ? "Reading files…" : "Attach images or files"}
              disabled={blocked || reading}
              onClick={() => picker.current?.click()}
              className="size-9"
            >
              <PlusIcon className={reading ? "animate-pulse" : ""} />
            </IconButton>
            {props.onWeb && (
              <Chip
                active={props.web}
                aria-pressed={props.web}
                onClick={() => props.onWeb?.(!props.web)}
                icon={<GlobeIcon className="size-4" />}
              >
                web
              </Chip>
            )}
            {props.modelChip}
            <div className="flex-1" />
            {voice.kind !== "hidden" && (
              <IconButton
                label={listening ? "Stop listening" : "Speak (recognised on this device)"}
                aria-pressed={listening}
                disabled={blocked}
                onClick={() => void toggleVoice()}
                className={`size-9 ${listening ? "bg-raised text-danger" : ""}`}
              >
                <MicIcon />
              </IconButton>
            )}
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
