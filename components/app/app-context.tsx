"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ChatSummary, UsageInfo } from "@/lib/chat/contract";
import { getJson } from "@/lib/client/api";

/*
 * State shared by the whole app: who is signed in, their chat list, and
 * today's request counter. The shell (top bar, sidebar) and the chat view
 * both read and update it, so the sidebar changes the moment a chat starts.
 *
 * Chats live on the server, so two devices with the same key see the same
 * list: it is fetched again whenever the window regains focus.
 */

export type AppPerson = { name: string; isAdmin: boolean };

type AppState = {
  person: AppPerson;

  /** Most recently updated first. */
  chats: ChatSummary[];
  /** Fetches the list again from the server. */
  refreshChats: () => Promise<void>;
  /** Adds a chat, or updates it, and moves it to the top. */
  upsertChat: (chat: ChatSummary) => void;
  /** Updates a chat where it stands (a rename is not activity). */
  patchChat: (chat: ChatSummary) => void;
  removeChat: (id: string) => void;

  /** Today's free-model requests; null while unknown. */
  usage: UsageInfo | null;
  refreshUsage: () => Promise<void>;
  /** True when today's requests are used up. */
  limitReached: boolean;
  /** Whether web search is set up on this site at all. */
  webAvailable: boolean;

  /**
   * Changes every time the person asks for a new chat. The home page uses it
   * as the chat view's key, so "New chat" always gives an empty view even
   * when the address is already "/".
   */
  newChatKey: number;
  startNewChat: () => void;
};

const AppContext = createContext<AppState | null>(null);

/** How often, at most, a focus event triggers a refetch. */
const REFETCH_GAP_MS = 10_000;

/** The chat list, or null if it could not be fetched (keep showing what we have). */
async function fetchChats(): Promise<ChatSummary[] | null> {
  try {
    return (await getJson<{ chats: ChatSummary[] }>("/api/chats")).chats;
  } catch {
    return null;
  }
}

type Status = { usage: UsageInfo | null; web: boolean };

/** Today's counter (null when the server does not know it) and whether web search is set up; undefined if the request failed. */
async function fetchStatus(): Promise<Status | undefined> {
  try {
    const status = await getJson<{ usage: UsageInfo | null; web?: boolean }>("/api/usage");
    return { usage: status.usage, web: status.web === true };
  } catch {
    return undefined;
  }
}

type Props = {
  person: AppPerson;
  initialChats: ChatSummary[];
  children: ReactNode;
};

export function AppProvider({ person, initialChats, children }: Props) {
  const [chats, setChats] = useState(initialChats);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [webAvailable, setWebAvailable] = useState(false);
  const [newChatKey, setNewChatKey] = useState(0);
  const lastFetch = useRef(0);

  const refreshChats = useCallback(async () => {
    const list = await fetchChats();
    if (list) setChats(list);
  }, []);

  const refreshUsage = useCallback(async () => {
    const latest = await fetchStatus();
    if (latest === undefined) return;
    setUsage(latest.usage);
    setWebAvailable(latest.web);
  }, []);

  const upsertChat = useCallback((chat: ChatSummary) => {
    setChats((list) => [chat, ...list.filter((c) => c.id !== chat.id)]);
  }, []);

  const patchChat = useCallback((chat: ChatSummary) => {
    setChats((list) => list.map((c) => (c.id === chat.id ? chat : c)));
  }, []);

  const removeChat = useCallback((id: string) => {
    setChats((list) => list.filter((c) => c.id !== id));
  }, []);

  const startNewChat = useCallback(() => setNewChatKey((key) => key + 1), []);

  // Load the counter once, then keep both in step with other devices.
  useEffect(() => {
    let active = true;

    function sync(includeChats: boolean) {
      void fetchStatus().then((latest) => {
        if (!active || latest === undefined) return;
        setUsage(latest.usage);
        setWebAvailable(latest.web);
      });
      if (!includeChats) return;
      void fetchChats().then((list) => {
        if (active && list) setChats(list);
      });
    }

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      const now = performance.now();
      if (now - lastFetch.current < REFETCH_GAP_MS) return;
      lastFetch.current = now;
      sync(true);
    }

    // The chat list came with the page; only the counter is missing.
    sync(false);

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  const value = useMemo<AppState>(
    () => ({
      person,
      chats,
      refreshChats,
      upsertChat,
      patchChat,
      removeChat,
      usage,
      refreshUsage,
      limitReached: usage !== null && usage.used >= usage.limit,
      webAvailable,
      newChatKey,
      startNewChat,
    }),
    [person, chats, refreshChats, upsertChat, patchChat, removeChat, usage, refreshUsage, webAvailable, newChatKey, startNewChat],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
