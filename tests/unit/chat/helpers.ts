import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { createSession } from "@/lib/auth/session";
import type { StreamEvent } from "@/lib/chat/contract";
import { chats, messages, people, type StoredAttachment } from "@/lib/db/schema";
import { testDb } from "../setup/db";
import { browser } from "./next-fakes";

/* Arranging people, chats and requests for the chat tests, and reading back what was stored. */

const ORIGIN = "http://ural.test";

/** Adds a person and returns their id. */
export async function addPerson(name: string): Promise<string> {
  const [row] = await testDb()
    .insert(people)
    .values({ name, keyHash: randomUUID() })
    .returning({ id: people.id });
  return row.id;
}

/** Makes the fake browser hold a session of this person. */
export async function signIn(personId: string): Promise<void> {
  browser.sessionToken = await createSession(personId);
}

export type SeedMessage = {
  role: "user" | "assistant";
  content: string;
  attachments?: StoredAttachment[];
  /** Overrides the default of one message per second. */
  createdAt?: Date;
};

export type SeedChat = {
  title?: string;
  privateMode?: boolean;
  /** How long ago the chat was last updated. Default: an hour. */
  minutesAgo?: number;
  deleted?: boolean;
  messages?: SeedMessage[];
};

/**
 * Adds a chat with explicit timestamps, so the order of chats and messages
 * never depends on how fast a test runs. Messages are a second apart, ending
 * at the chat's `updated_at`. Returns the chat's id.
 */
export async function addChat(personId: string, seed: SeedChat = {}): Promise<string> {
  const db = testDb();
  const updatedAt = new Date(Date.now() - (seed.minutesAgo ?? 60) * 60_000);
  const list = seed.messages ?? [];

  const [chat] = await db
    .insert(chats)
    .values({
      personId,
      title: seed.title ?? "A chat",
      privateMode: seed.privateMode ?? false,
      createdAt: updatedAt,
      updatedAt,
      deletedAt: seed.deleted ? new Date() : null,
    })
    .returning({ id: chats.id });

  if (list.length > 0) {
    await db.insert(messages).values(
      list.map((message, index) => ({
        chatId: chat.id,
        role: message.role,
        content: message.content,
        attachments: message.attachments ?? null,
        createdAt:
          message.createdAt ?? new Date(updatedAt.getTime() - (list.length - 1 - index) * 1000),
      })),
    );
  }
  return chat.id;
}

/** The chat row as stored, deleted or not. */
export async function storedChat(chatId: string) {
  const [row] = await testDb().select().from(chats).where(eq(chats.id, chatId));
  return row;
}

export async function storedChats() {
  return testDb().select().from(chats);
}

/** A chat's messages as stored, oldest first. */
export async function storedMessages(chatId: string) {
  return testDb()
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.createdAt), asc(messages.id));
}

export async function countMessages(): Promise<number> {
  return testDb().$count(messages);
}

type RequestOptions = { body?: unknown; signal?: AbortSignal; origin?: string | null };

/** A request as our own pages send it: same origin, JSON body. */
export function apiRequest(method: string, path: string, options: RequestOptions = {}): NextRequest {
  const headers = new Headers({ "x-forwarded-host": new URL(ORIGIN).host });
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) headers.set("origin", origin);
  if (options.body !== undefined) headers.set("content-type", "application/json");

  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
}

/** The route context Next.js passes to a handler. */
export function withParams<P>(params: P): { params: Promise<P> } {
  return { params: Promise.resolve(params) };
}

/** Parses an NDJSON body, checking that every event is one complete line. */
export function parseEvents(body: string): StreamEvent[] {
  if (body !== "" && !body.endsWith("\n")) throw new Error("The stream does not end with a newline");
  return body
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line) as StreamEvent);
}

export async function readEvents(response: Response): Promise<StreamEvent[]> {
  return parseEvents(await response.text());
}
