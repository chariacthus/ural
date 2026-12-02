"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "@/components/app/app-context";
import { useStored } from "@/components/app/use-stored";
import { GlobeIcon, IncognitoIcon, InfoIcon } from "@/components/icons";
import { UralMark } from "@/components/logo";
import { Chip } from "@/components/ui/controls";
import {
  AUTO_MODEL,
  CHAT_ERROR_TEXT,
  type Attachment,
  type ChatErrorCode,
  type ChatMessage,
  type ChatSummary,
  type HistoryTurn,
} from "@/lib/chat/contract";
import { clockTime } from "@/lib/chat/display";
import { getJson, streamChat } from "@/lib/client/api";
import { shouldOfferSearch } from "@/lib/search/trigger";
import { Composer } from "./composer";
import { Messages, type ShownMessage } from "./messages";
import { ModelChip } from "./model-chip";

/*
 * One conversation: the messages and the composer (PLAN.md sections 6 and
 * 8.1), and the incognito chat.
 *
 * An incognito chat is never stored: not the chat, not a message, not a
 * memory. It lives in this component's state only, so leaving it (another
 * page, a new chat, closing the tab) ends it for good, and the person is told
 * so before they leave.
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
  web: boolean;
  questionId: string;
};

/** A message held back while the person decides whether the web is searched for it. */
type Offer = { text: string; attachments: Attachment[] };

let counter = 0;
const localId = () => `local-${++counter}`;

/** The element that scrolls the page: provided by the app shell. */
const scroller = () => document.getElementById("ural-scroll");

/** How close to the bottom still counts as "following the conversation". */
const FOLLOW_WITHIN_PX = 120;

/**
 * The conversation so far, for an incognito chat: the server has none of it.
 * Files of earlier messages are gone (they are never kept), so only their
 * names are passed on.
 */
function turnsOf(messages: ShownMessage[]): HistoryTurn[] {
  return messages
    .filter((message) => !message.pending && (message.content || message.attachments?.length))
    .map((message) => {
      const names = message.attachments?.map((file) => file.name).join(", ");
      const note = names ? `[Attached to this message, no longer available: ${names}]` : "";
      return {
        role: message.role,
        content: [message.content, note].filter(Boolean).join("\n\n"),
      };
    });
}

export function ChatView({ chat: saved, messages: savedMessages }: Props) {
  const app = useApp();
  const [chat, setChat] = useState<ChatSummary | null>(saved);
  const [messages, setMessages] = useState<ShownMessage[]>(savedMessages);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [web, setWeb] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [incognito, setIncognito] = useState(false);
  /** What the person pressed to leave an incognito chat, while they are asked whether they mean it. */
  const [leaving, setLeaving] = useState<HTMLElement | null>(null);
  const [model, setModel] = useStored("ural:model", AUTO_MODEL);
  const abort = useRef<AbortController | null>(null);
  const follow = useRef(true);
  const quiet = useRef(true); // no answer streaming and nothing failed: safe to refetch
  const letThrough = useRef(false); // the person confirmed leaving: do not ask again
  const incognitoNow = useRef(false);
  const { startNewChat } = app;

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
  }, [messages, failure, offer]);

  useEffect(() => {
    quiet.current = !busy && !failure;
  }, [busy, failure]);

  useEffect(() => {
    incognitoNow.current = incognito;
  }, [incognito]);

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
          setMessages(data.messages);
        })
        .catch(() => {
          // Keep showing what we have.
        });
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [chatId]);

  // Leaving the page (or its being put away in the background) stops
  // listening. An incognito chat does not survive being left: the next time
  // the home page shows, it starts empty.
  useEffect(
    () => () => {
      abort.current?.abort();
      if (incognitoNow.current) startNewChat();
    },
    [startNewChat],
  );

  // An incognito chat with something in it: ask before anything takes the
  // person away from it, because there is no way back.
  const guarded = incognito && messages.length > 0;
  useEffect(() => {
    if (!guarded) return;

    function onClick(event: MouseEvent) {
      if (letThrough.current) return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(
        "a[href], [data-leaves-chat]",
      );
      if (!target) return;
      if (target instanceof HTMLAnchorElement) {
        // Opening something in another tab leaves this chat where it is.
        const elsewhere = target.target === "_blank" || target.origin !== window.location.origin;
        if (elsewhere || event.metaKey || event.ctrlKey || event.shiftKey) return;
      }
      event.preventDefault();
      event.stopPropagation();
      setLeaving(target);
    }
    // Closing the tab or reloading: the browser shows its own question.
    function onUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }

    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [guarded]);

  function leave() {
    const target = leaving;
    setLeaving(null);
    if (!target) return;
    abort.current?.abort();
    // Empty the home page first, then do what the person asked for.
    startNewChat();
    letThrough.current = true;
    target.click();
    letThrough.current = false;
  }

  /** From the composer: sends, or first asks whether to search the web. */
  function submit(text: string, attachments: Attachment[]) {
    if (busy) return;
    if (!web && app.webAvailable && shouldOfferSearch(text)) {
      setFailure(null);
      setOffer({ text, attachments });
      return;
    }
    void send(text, attachments, web);
  }

  function answerOffer(search: boolean) {
    if (!offer) return;
    const { text, attachments } = offer;
    setOffer(null);
    void send(text, attachments, search);
  }

  async function send(text: string, attachments: Attachment[], useWeb: boolean) {
    if (busy) return;
    setFailure(null);
    setOffer(null);
    setBusy(true);
    follow.current = true;

    const history = incognito ? turnsOf(messages) : undefined;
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

    // A chat that this message started. Until its first answer is stored the
    // server does not have it, so a failure must not leave it behind here.
    let begun: ChatSummary | null = null;

    /** The answer ended early: keep what arrived, or report why there is nothing. */
    const endEarly = (code: ChatErrorCode | null, resetsAt?: string) => {
      flush();
      if (gotText) return change(() => ({ pending: false, cutOff: true }));
      dropAnswer();
      if (begun) {
        setChat(null);
        app.removeChat(begun.id);
        window.history.replaceState(null, "", "/");
      }
      if (code) setFailure({ code, resetsAt, text, attachments, web: useWeb, questionId });
    };

    const controller = new AbortController();
    abort.current = controller;
    let settled = false;

    try {
      await streamChat(
        {
          chatId: incognito ? undefined : chat?.id,
          text,
          attachments: attachments.length ? attachments : undefined,
          web: useWeb || undefined,
          model: model === AUTO_MODEL ? undefined : model,
          incognito: incognito || undefined,
          history,
        },
        (event) => {
          if (event.type === "start") {
            // An incognito chat has no stored chat, no address and no place in the list.
            if (!event.chat) return;
            setChat(event.chat);
            app.upsertChat(event.chat);
            if (event.isNew) {
              begun = event.chat;
              // The address becomes the chat's own without loading a new page,
              // so the answer keeps streaming into this view.
              window.history.replaceState(null, "", `/c/${event.chat.id}`);
            }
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
    void send(text, attachments, failure.web);
  }

  const resetsAt = app.usage ? clockTime(app.usage.resetsAt) : "";
  const notice = app.limitReached ? (
    <Notice>{CHAT_ERROR_TEXT.limit.replace("{time}", resetsAt || "midnight UTC")}</Notice>
  ) : offer ? (
    <Notice
      icon={<GlobeIcon className="size-5 shrink-0 text-muted" />}
      actions={[
        { label: "Search the web", primary: true, onClick: () => answerOffer(true) },
        { label: "Answer without it", onClick: () => answerOffer(false) },
      ]}
    >
      Searching the web is needed for this. Turn it on for this message?
    </Notice>
  ) : failure ? (
    <Notice
      actions={failure.code === "limit" ? undefined : [{ label: "Try again", onClick: retry }]}
    >
      {CHAT_ERROR_TEXT[failure.code].replace(
        "{time}",
        (failure.resetsAt && clockTime(failure.resetsAt)) || "midnight UTC",
      )}
    </Notice>
  ) : null;

  // Incognito can be switched on and off only while the chat is new and empty.
  const canSwitch = !saved && !chat && messages.length === 0 && !busy;

  return (
    <main className="relative flex flex-1 flex-col">
      {incognito && (
        // The bar around the whole chat. It stays in place while the messages
        // scroll under it, and nothing can be clicked on it.
        <div className="pointer-events-none sticky top-0 z-30 h-0" aria-hidden="true">
          <div className="incognito-frame absolute inset-x-1.5 top-1.5 h-[calc(100dvh-3.5rem-0.75rem)] rounded-[26px] border-2 border-fg/70 md:inset-x-2 md:top-2 md:h-[calc(100dvh-3.5rem-1rem)]" />
        </div>
      )}

      <div className="sticky top-0 z-20 px-3 pt-3 md:px-4">
        <div className="mx-auto flex min-h-9 w-full max-w-3xl items-center justify-center gap-2">
          {incognito ? (
            <p
              role="status"
              className="incognito-label flex min-h-9 items-center gap-2 rounded-full bg-fg px-4 py-1.5 text-sm font-medium text-canvas"
            >
              <IncognitoIcon className="size-5 shrink-0" />
              <span>Incognito</span>
              <span className="font-normal opacity-70">nothing is saved</span>
            </p>
          ) : null}
          {canSwitch && (
            <Chip
              active={incognito}
              aria-pressed={incognito}
              onClick={() => setIncognito(!incognito)}
              icon={<IncognitoIcon className="size-4" />}
              className={incognito ? "" : "ml-auto"}
              title="A chat that is never saved"
            >
              {incognito ? "Turn off" : "Incognito"}
            </Chip>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-3 md:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col py-4">
          {messages.length > 0 ? (
            <>
              {/* Every page has one main heading; here it is for screen readers only. */}
              <h1 className="sr-only">{incognito ? "Incognito chat with ural" : "Chat with ural"}</h1>
              <Messages messages={messages} />
            </>
          ) : incognito ? (
            <div className="incognito-hello flex flex-1 flex-col items-center justify-center gap-4 px-4 pb-16 text-center">
              <IncognitoIcon className="size-10 text-fg" strokeWidth={1.25} />
              <h1 className="text-base font-semibold">Incognito chat</h1>
              <p className="max-w-sm text-muted">
                Nothing in this chat is saved: no history, no memory. Once you leave it, it is gone
                for good and you can never come back to it.
              </p>
              <p className="max-w-sm text-sm text-muted">
                Your messages still go to the AI model so it can answer.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-16 text-center">
              <UralMark aria-hidden="true" className="h-10 w-auto text-line-strong" />
              <h1 className="text-base font-semibold">Hi {app.person.name}</h1>
              <p className="text-muted">What&apos;s on your mind?</p>
            </div>
          )}
        </div>
      </div>

      <Composer
        busy={busy}
        blocked={app.limitReached}
        onSend={submit}
        onStop={() => abort.current?.abort()}
        web={web}
        onWeb={app.webAvailable ? setWeb : undefined}
        modelChip={<ModelChip value={model} onChange={setModel} side="top" />}
        notice={notice}
      />

      {leaving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-incognito"
            aria-describedby="leave-incognito-why"
            className="w-full max-w-sm rounded-3xl border border-line-strong bg-surface p-5"
          >
            <h2 id="leave-incognito" className="flex items-center gap-2 font-semibold">
              <IncognitoIcon className="size-5 shrink-0" />
              Leave this incognito chat?
            </h2>
            <p id="leave-incognito-why" className="mt-2 text-sm text-muted">
              It was never saved. If you leave, it is gone for good and you cannot come back to it.
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setLeaving(null)}
                className="h-10 rounded-full bg-raised px-4 text-sm font-medium hover:bg-line-strong pointer-coarse:h-11"
              >
                Stay
              </button>
              <button
                type="button"
                onClick={leave}
                className="h-10 rounded-full bg-fg px-4 text-sm font-semibold text-canvas pointer-coarse:h-11"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

type NoticeAction = { label: string; primary?: boolean; onClick: () => void };

function Notice(props: { children: string; icon?: React.ReactNode; actions?: NoticeAction[] }) {
  return (
    <div
      role="status"
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line-strong bg-canvas px-4 py-3 text-sm"
    >
      {props.icon ?? <InfoIcon className="size-5 shrink-0 text-muted" />}
      <p className="min-w-0 flex-1 basis-48 text-muted">{props.children}</p>
      {props.actions?.map((action) => (
        <button
          key={action.label}
          type="button"
          onClick={action.onClick}
          className={`h-9 shrink-0 rounded-full px-4 font-medium pointer-coarse:h-11 ${
            action.primary ? "bg-fg text-canvas" : "bg-raised text-fg hover:bg-line-strong"
          }`}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
