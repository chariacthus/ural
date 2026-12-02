import "server-only";
import type {
  AttachmentInfo,
  ChatChange,
  ChatMessage,
  ChatSummary,
  SearchHit,
  Source,
} from "./contract";

/*
 * Chats and messages in the database. Every function takes the person's id
 * and only ever touches that person's rows: a chat that belongs to someone
 * else behaves exactly like a chat that does not exist.
 *
 * Deleting a chat is a soft delete (`deleted_at`); deleted chats are invisible
 * to every function here.
 */

/** The person's chats, most recently updated first. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function listChats(personId: string): Promise<ChatSummary[]> {
  return [];
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getChat(personId: string, chatId: string): Promise<ChatSummary | null> {
  return null;
}

/** A chat with all its messages, oldest first. Null if it is not this person's. */
export async function getChatWithMessages(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  personId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  chatId: string,
): Promise<{ chat: ChatSummary; messages: ChatMessage[] } | null> {
  return null;
}

/** Renames a chat or switches its private mode. Null if it is not this person's. */
export async function changeChat(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  personId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  chatId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  change: ChatChange,
): Promise<ChatSummary | null> {
  throw new Error("changeChat is not implemented yet");
}

/** Soft-deletes a chat. False if it is not this person's. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function deleteChat(personId: string, chatId: string): Promise<boolean> {
  throw new Error("deleteChat is not implemented yet");
}

/**
 * Chats whose title or message text contains the query (case-insensitive),
 * most recently updated first, at most 20. The query is matched literally:
 * `%` and `_` have no special meaning.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function searchChats(personId: string, query: string): Promise<SearchHit[]> {
  return [];
}

/** One earlier turn, as given to the model. */
export type HistoryTurn = { role: "user" | "assistant"; content: string };

/**
 * The most recent messages of a chat that fit in `maxChars` characters in
 * total, oldest first. Always whole messages; always starts with a user turn.
 */
export async function loadHistory(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  personId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  chatId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  maxChars: number,
): Promise<HistoryTurn[]> {
  throw new Error("loadHistory is not implemented yet");
}

export type Turn = {
  personId: string;
  chat: {
    id: string;
    /** True if the chat row does not exist yet and must be created. */
    isNew: boolean;
    title: string;
    privateMode: boolean;
  };
  user: { content: string; attachments: AttachmentInfo[] | null };
  assistant: { content: string; model: string | null; sources: Source[] | null };
};

/**
 * Saves one finished turn: creates the chat if it is new, stores the user
 * message and the answer (the answer's timestamp is later than the
 * question's), and moves the chat to the top of the list.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function saveTurn(turn: Turn): Promise<void> {
  throw new Error("saveTurn is not implemented yet");
}
