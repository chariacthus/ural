"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "@/components/app/app-context";
import { useStored } from "@/components/app/use-stored";
import { InfoIcon, LockIcon } from "@/components/icons";
import { UralMark } from "@/components/logo";
import { Chip } from "@/components/ui/controls";
import {
  AUTO_MODEL,
  CHAT_ERROR_TEXT,
  type Attachment,
  type ChatErrorCode,
  type ChatMessage,
  type ChatSummary,
} from "@/lib/chat/contract";
import { clockTime } from "@/lib/chat/display";
import { getJson, sendJson, streamChat } from "@/lib/client/api";
import { Composer } from "./composer";
import { Messages, type ShownMessage } from "./messages";
import { ModelChip } from "./model-chip";

/*
 * One conversation: the chips row, the messages and the composer
 * (PLAN.md sections 6 and 8.1).
 */

type Props = {
  /** Null for a new chat that has no messages yet. */
  chat: ChatSummary | null;
  /** The chat's messages so far, oldest first. */
  messages: ChatMessage[];
};

/** Why the last message got no answer, and what to send again on "Try again". */
type Failure = {
  code: ChatErrorCode;
  resetsAt?: string;
  text: string;
  attachments: Attachment[];
  questionId: string;
};

let counter = 0;
const localId = () => `local-${++counter}`;

/** The element that scrolls the page: provided by the app shell. */
const scroller = () => document.getElementById("ural-scroll");

/** How close to the bottom still counts as "following the conversation". */
const FOLLOW_WITHIN_PX = 120;

export function ChatView({ chat: saved, messages: savedMessages }: Props) {
  const app = useApp();
  const [chat, setChat] = useState<ChatSummary | null>(saved);
  const [messages, setMessages] = useState<ShownMessage[]>(savedMessages);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [web, setWeb] = useState(false);
  const [privateMode, setPrivateMode] = useState(saved?.privateMode ?? false);
  const [model, setModel] = useStored("ural:model", AUTO_MODEL);
  const abort = useRef<AbortController | null>(null);
  const follow = useRef(true);
  const quiet = useRef(true); // no answer streaming and nothing failed: safe to refetch

  // Follow the conversation as it grows, unless the person has scrolled up to read.
  useEffect(() => {
    const element = scroller();
    if (!element) return;
    const onScroll = () => {
      follow.current =
        element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_WITHIN_PX;
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    const element = scroller();
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [messages, failure]);

  useEffect(() => {
    quiet.current = !busy && !failure;
  }, [busy, failure]);

  // The same chat may have grown on another device: look again when this
  // window comes back into view.
  const chatId = chat?.id;
  useEffect(() => {
    if (!chatId) return;
    function onVisible() {
      if (document.visibilityState !== "visible" || !quiet.current) return;
      getJson<{ chat: ChatSummary; messages: ChatMessage[] }>(`/api/chats/${chatId}/messages`)
        .then((data) => {
          if (!quiet.current) return;
          setChat(data.chat);
          setPrivateMode(data.chat.privateMode);
          setMessages(data.messages);
        })
        .catch(() => {
          // Keep showing what we have.
        });
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [chatId]);

  // Leaving the page (or its being put away in the background) stops listening.
  useEffect(() => () => abort.current?.abort(), []);

  async function send(text: string, attachments: Attachment[] = []) {
    if (busy) return;
    setFailure(null);
    setBusy(true);
    follow.current = true;

    const questionId = localId();
    const answerId = localId();
    const now = new Date().toISOString();
    const blank = { model: null, attachments: null, sources: null, createdAt: now };
    setMessages((list) => [
      ...list,
      {
        ...blank,
        id: questionId,
        role: "user",
        content: text,
        // Shown, and stored, as names and types only.
        attachments: attachments.length ? attachments.map(({ name, type }) => ({ name, type })) : null,
      },
      { ...blank, id: answerId, role: "assistant", content: "", pending: true },
    ]);

    const change = (update: (answer: ShownMessage) => Partial<ShownMessage>) =>
      setMessages((list) => list.map((m) => (m.id === answerId ? { ...m, ...update(m) } : m)));
    const dropAnswer = () => setMessages((list) => list.filter((m) => m.id !== answerId));

    // Text arrives in many small pieces; they are added once per frame.
    let waiting = "";
    let frame = 0;
    let gotText = false;
    const flush = () => {
      frame = 0;
      if (!waiting) return;
      const piece = waiting;
      waiting = "";
      change((answer) => ({ content: answer.content + piece }));
    };

    /** The answer ended early: keep what arrived, or report why there is nothing. */
    const endEarly = (code: ChatErrorCode | null, resetsAt?: string) => {
      flush();
      if (gotText) return change(() => ({ pending: false, cutOff: true }));
      dropAnswer();
      if (code) setFailure({ code, resetsAt, text, attachments, questionId });
    };

    const controller = new AbortController();
    abort.current = controller;
    let settled = false;

    try {
      await streamChat(
        {
          chatId: chat?.id,
          text,
          attachments: attachments.length ? attachments : undefined,
          web: web || undefined,
          model: model === AUTO_MODEL ? undefined : model,
          privateMode: chat ? undefined : privateMode,
        },
        (event) => {
          if (event.type === "start") {
            setChat(event.chat);
            app.upsertChat(event.chat);
            // The address becomes the chat's own without loading a new page,
            // so the answer keeps streaming into this view.
            if (event.isNew) window.history.replaceState(null, "", `/c/${event.chat.id}`);
          } else if (event.type === "searching") {
            change(() => ({ searching: true }));
          } else if (event.type === "sources") {
            change(() => ({ sources: event.sources, searching: false }));
          } else if (event.type === "delta") {
            gotText = true;
            waiting += event.text;
            frame ||= requestAnimationFrame(flush);
          } else if (event.type === "done") {
            settled = true;
            flush();
            change(() => ({
              pending: false,
              searching: false,
              model: event.model,
              cutOff: !event.complete,
              remembered: event.memories,
            }));
          } else {
            settled = true;
            endEarly(event.code, event.resetsAt);
          }
        },
        controller.signal,
      );
      if (!settled) endEarly("unknown");
    } catch {
      // Stopped by the person: nothing to report. Anything else is a failure.
      endEarly(controller.signal.aborted ? null : "unknown");
    } finally {
      cancelAnimationFrame(frame);
      if (abort.current === controller) abort.current = null;
      setBusy(false);
      setWeb(false);
      void app.refreshUsage();
    }
  }

  function retry() {
    if (!failure) return;
    const { text, attachments, questionId } = failure;
    setMessages((list) => list.filter((m) => m.id !== questionId));
    void send(text, attachments);
  }

  async function togglePrivate() {
    const next = !privateMode;
    setPrivateMode(next);
    if (!chat) return; // A new chat takes the setting with its first message.
    try {
      const data = await sendJson<{ chat: ChatSummary }>(`/api/chats/${chat.id}`, "PATCH", {
        privateMode: next,
      });
      setChat(data.chat);
    } catch {
      setPrivateMode(!next);
    }
  }

  const resetsAt = app.usage ? clockTime(app.usage.resetsAt) : "";
  const notice = app.limitReached ? (
    <Notice>{CHAT_ERROR_TEXT.limit.replace("{time}", resetsAt || "midnight UTC")}</Notice>
  ) : failure ? (
    <Notice
      action={failure.code === "limit" ? undefined : { label: "Try again", onClick: retry }}
    >
      {CHAT_ERROR_TEXT[failure.code].replace(
        "{time}",
        (failure.resetsAt && clockTime(failure.resetsAt)) || "midnight UTC",
      )}
    </Notice>
  ) : null;

  return (
    <main className="flex flex-1 flex-col">
      <div className="sticky top-0 z-10 bg-canvas px-3 py-2 md:px-4">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 overflow-x-auto">
          <Chip
            active={privateMode}
            aria-pressed={privateMode}
            onClick={togglePrivate}
            icon={<LockIcon className="size-4" />}
            title="Only use providers that keep nothing"
          >
            Private
          </Chip>
          <ModelChip value={model} onChange={setModel} />
        </div>
      </div>

      <div className="flex flex-1 flex-col px-3 md:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col py-4">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-16 text-center">
              <UralMark aria-hidden="true" className="h-10 w-auto text-line-strong" />
              <h1 className="text-base font-semibold">Hi {app.person.name}</h1>
              <p className="text-muted">What&apos;s on your mind?</p>
            </div>
          ) : (
            <>
              {/* Every page has one main heading; here it is for screen readers only. */}
              <h1 className="sr-only">Chat with ural</h1>
              <Messages messages={messages} />
            </>
          )}
        </div>
      </div>

      <Composer
        busy={busy}
        blocked={app.limitReached}
        onSend={(text, attachments) => void send(text, attachments)}
        onStop={() => abort.current?.abort()}
        web={web}
        onWeb={setWeb}
        modelChip={<ModelChip value={model} onChange={setModel} side="top" />}
        notice={notice}
      />
    </main>
  );
}

function Notice(props: { children: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div
      role="status"
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line-strong bg-canvas px-4 py-3 text-sm"
    >
      <InfoIcon className="size-5 shrink-0 text-muted" />
      <p className="min-w-0 flex-1 basis-48 text-muted">{props.children}</p>
      {props.action && (
        <button
          type="button"
          onClick={props.action.onClick}
          className="h-9 shrink-0 rounded-full bg-raised px-4 font-medium text-fg hover:bg-line-strong pointer-coarse:h-11"
        >
          {props.action.label}
        </button>
      )}
    </div>
  );
}
