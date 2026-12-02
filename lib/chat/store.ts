import "server-only";
import { and, asc, desc, eq, exists, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { chats, messages, type StoredAttachment } from "@/lib/db/schema";
import type {
  AttachmentInfo,
  ChatChange,
  ChatMessage,
  ChatSummary,
  SearchHit,
  Source,
} from "./contract";
import { containsPattern, EXCERPT_CHARS, EXCERPT_LEAD, snippetAround } from "./search-text";

/*
 * Chats and messages in the database. Every function takes the person's id
 * and only ever touches that person's rows: a chat that belongs to someone
 * else behaves exactly like a chat that does not exist.
 *
 * Deleting a chat removes its messages and its title for good. The empty row
 * stays, marked with `deleted_at` and invisible to every function here, so
 * that an answer still on its way cannot bring the chat back.
 *
 * Chat ids must be UUIDs: the callers check that before asking.
 */

/** The sidebar never shows more chats than this. */
const MAX_LISTED_CHATS = 200;
const MAX_SEARCH_HITS = 20;

const summaryColumns = {
  id: chats.id,
  title: chats.title,
  privateMode: chats.privateMode,
  updatedAt: chats.updatedAt,
};

type SummaryRow = { id: string; title: string; privateMode: boolean; updatedAt: Date };

function toSummary(row: SummaryRow): ChatSummary {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

/** The condition every query shares: the person's own chats that are not deleted. */
function ownChats(personId: string) {
  return and(eq(chats.personId, personId), isNull(chats.deletedAt));
}

function ownChat(personId: string, chatId: string) {
  return and(eq(chats.id, chatId), ownChats(personId));
}

/** The person's chats, most recently updated first. */
export async function listChats(personId: string): Promise<ChatSummary[]> {
  const rows = await getDb()
    .select(summaryColumns)
    .from(chats)
    .where(ownChats(personId))
    .orderBy(desc(chats.updatedAt), desc(chats.id))
    .limit(MAX_LISTED_CHATS);
  return rows.map(toSummary);
}

export async function getChat(personId: string, chatId: string): Promise<ChatSummary | null> {
  const [row] = await getDb()
    .select(summaryColumns)
    .from(chats)
    .where(ownChat(personId, chatId))
    .limit(1);
  return row ? toSummary(row) : null;
}

/** A chat with all its messages, oldest first. Null if it is not this person's. */
export async function getChatWithMessages(
  personId: string,
  chatId: string,
): Promise<{ chat: ChatSummary; messages: ChatMessage[] } | null> {
  const chat = await getChat(personId, chatId);
  if (!chat) return null;

  const rows = await getDb()
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      model: messages.model,
      attachments: messages.attachments,
      sources: messages.sources,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.chatId, chatId))
    // Two messages can carry the same timestamp; the id keeps their order stable.
    .orderBy(asc(messages.createdAt), asc(messages.id));

  return {
    chat,
    messages: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  };
}

/** Renames a chat or switches its private mode. Null if it is not this person's. */
export async function changeChat(
  personId: string,
  chatId: string,
  change: ChatChange,
): Promise<ChatSummary | null> {
  const set: { title?: string; privateMode?: boolean } = {};
  if (change.title !== undefined) set.title = change.title;
  if (change.privateMode !== undefined) set.privateMode = change.privateMode;
  if (Object.keys(set).length === 0) return getChat(personId, chatId);

  // `updated_at` stays as it is: the list is ordered by the last message, and
  // a rename should not move a chat to the top.
  const [row] = await getDb()
    .update(chats)
    .set(set)
    .where(ownChat(personId, chatId))
    .returning(summaryColumns);
  return row ? toSummary(row) : null;
}

/**
 * Deletes a chat: its messages and its title are removed, and the chat is
 * hidden. False if it is not this person's.
 *
 * Two statements, in this order on purpose (there are no transactions): if
 * the second one fails, the chat is still listed, now empty, and can be
 * deleted again. The other way round, messages could be left behind unseen.
 */
export async function deleteChat(personId: string, chatId: string): Promise<boolean> {
  const db = getDb();
  const own = ownChat(personId, chatId);
  await db
    .delete(messages)
    .where(inArray(messages.chatId, db.select({ id: chats.id }).from(chats).where(own)));
  const deleted = await db
    .update(chats)
    .set({ deletedAt: sql`now()`, title: "" })
    .where(own)
    .returning({ id: chats.id });
  return deleted.length > 0;
}

/**
 * Removes every chat of a person for good, including chats they had already
 * deleted one by one (those are only hidden). The messages go with them.
 */
export async function deleteAllChats(personId: string): Promise<number> {
  const rows = await getDb()
    .delete(chats)
    .where(eq(chats.personId, personId))
    .returning({ id: chats.id });
  return rows.length;
}

/**
 * Chats whose title or message text contains the query (case-insensitive),
 * most recently updated first, at most 20. The query is matched literally:
 * `%` and `_` have no special meaning.
 */
export async function searchChats(personId: string, query: string): Promise<SearchHit[]> {
  const db = getDb();
  const pattern = containsPattern(query);
  const matchingMessage = and(eq(messages.chatId, chats.id), ilike(messages.content, pattern));

  // ILIKE compares lowercased text, so this is the position of the same match.
  const matchAt = sql`strpos(lower(${messages.content}), lower(${query}::text))`;
  const firstMatch = db
    .select({
      excerpt: sql<string>`substring(${messages.content} from greatest(${matchAt} - ${EXCERPT_LEAD}::int, 1) for ${EXCERPT_CHARS}::int)`,
    })
    .from(messages)
    .where(matchingMessage)
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(1);

  const rows = await db
    .select({
      id: chats.id,
      title: chats.title,
      updatedAt: chats.updatedAt,
      // Null when only the title matched.
      excerpt: sql<string | null>`(${firstMatch})`,
    })
    .from(chats)
    .where(
      and(
        ownChats(personId),
        or(
          ilike(chats.title, pattern),
          exists(db.select({ found: sql`1` }).from(messages).where(matchingMessage)),
        ),
      ),
    )
    .orderBy(desc(chats.updatedAt), desc(chats.id))
    .limit(MAX_SEARCH_HITS);

  return rows.map((row) => ({
    chatId: row.id,
    title: row.title,
    snippet: row.excerpt === null ? null : snippetAround(row.excerpt, query),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/** One earlier turn, as given to the model. */
export type HistoryTurn = { role: "user" | "assistant"; content: string };

/**
 * File contents are never stored, so an earlier message that came with files
 * can only tell the model that they were there. This also keeps a message
 * that was nothing but files from reaching the model empty.
 */
function withAttachmentNames(content: string, attachments: StoredAttachment[] | null): string {
  if (!attachments?.length) return content;
  const names = attachments.map((attachment) => attachment.name).join(", ");
  const note = `[Attached to this message, no longer available: ${names}]`;
  return content ? `${content}\n\n${note}` : note;
}

/**
 * The most recent messages of a chat that fit in `maxChars` characters in
 * total, oldest first. Always whole messages; always starts with a user turn.
 * A message that came with files ends with a note naming them.
 */
export async function loadHistory(
  personId: string,
  chatId: string,
  maxChars: number,
): Promise<HistoryTurn[]> {
  const db = getDb();

  // For each message, the length of everything from it to the newest one.
  // Keeping the rows where that fits the budget keeps the newest whole
  // messages and stops at the first one that would not fit, so a message
  // longer than the budget is left out rather than cut.
  const counted = db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      attachments: messages.attachments,
      createdAt: messages.createdAt,
      charsFromHere:
        sql`sum(char_length(${messages.content})) over (order by ${messages.createdAt} desc, ${messages.id} desc)`.as(
          "chars_from_here",
        ),
    })
    .from(messages)
    .innerJoin(chats, eq(chats.id, messages.chatId))
    .where(ownChat(personId, chatId))
    .as("counted");

  const rows = await db
    .select({ role: counted.role, content: counted.content, attachments: counted.attachments })
    .from(counted)
    .where(lte(counted.charsFromHere, maxChars))
    .orderBy(asc(counted.createdAt), asc(counted.id));

  // The cut can fall between a question and its answer.
  const firstUserTurn = rows.findIndex((row) => row.role === "user");
  if (firstUserTurn < 0) return [];

  return rows.slice(firstUserTurn).map((row) => ({
    role: row.role,
    content: row.role === "user" ? withAttachmentNames(row.content, row.attachments) : row.content,
  }));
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
 * Creates the chat of a turn, or marks an existing one as just updated.
 * False if the chat is not this person's (or is deleted), in which case
 * nothing was changed.
 */
async function touchChat(turn: Turn): Promise<boolean> {
  const db = getDb();
  const { id, isNew, title, privateMode } = turn.chat;
  const own = ownChats(turn.personId);

  const touched = isNew
    ? await db
        .insert(chats)
        .values({ id, personId: turn.personId, title, privateMode })
        // If the row is already there (the turn is being saved a second
        // time), it is treated like any existing chat.
        .onConflictDoUpdate({ target: chats.id, set: { updatedAt: sql`now()` }, setWhere: own })
        .returning({ id: chats.id })
    : await db
        .update(chats)
        .set({ updatedAt: sql`now()` })
        .where(and(eq(chats.id, id), own))
        .returning({ id: chats.id });

  return touched.length > 0;
}

/**
 * Saves one finished turn: creates the chat if it is new, stores the user
 * message and the answer (the answer's timestamp is later than the
 * question's), and moves the chat to the top of the list.
 *
 * Throws if the chat is not this person's.
 */
export async function saveTurn(turn: Turn): Promise<void> {
  // There are no transactions, so the order matters: the chat comes first
  // because the messages need it, and it doubles as the ownership check.
  if (!(await touchChat(turn))) throw new Error("The chat of this turn does not exist");

  // One statement for both messages: a question is never stored without its
  // answer. `now()` is the same for both rows, so the answer's time is set
  // explicitly a moment later to keep the two in order.
  await getDb()
    .insert(messages)
    .values([
      {
        chatId: turn.chat.id,
        role: "user",
        content: turn.user.content,
        attachments: turn.user.attachments,
        createdAt: sql`now()`,
      },
      {
        chatId: turn.chat.id,
        role: "assistant",
        content: turn.assistant.content,
        model: turn.assistant.model,
        sources: turn.assistant.sources,
        createdAt: sql`now() + interval '1 millisecond'`,
      },
    ]);
}
