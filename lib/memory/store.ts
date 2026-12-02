import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { memories } from "@/lib/db/schema";

/*
 * What ural remembers about a person (PLAN.md section 8.6): short facts,
 * each one visible and deletable on the Memory page. Every function is
 * scoped to the person.
 */

/** How many memories go into the system prompt. */
export const PROMPT_MEMORIES = 30;

/** How many a person keeps at most; beyond this the oldest are dropped. */
export const MAX_MEMORIES = 100;

export type MemoryItem = { id: string; text: string; createdAt: string };

/** Two facts are the same if they differ only in case, spacing or punctuation at the ends. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
}

/** All of the person's memories, newest first. */
export async function listMemories(personId: string): Promise<MemoryItem[]> {
  const rows = await getDb()
    .select({ id: memories.id, text: memories.text, createdAt: memories.createdAt })
    .from(memories)
    .where(eq(memories.personId, personId))
    .orderBy(desc(memories.createdAt), desc(memories.id));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** The most recent memories for the prompt, oldest of them first. */
export async function memoriesForPrompt(personId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ text: memories.text })
    .from(memories)
    .where(eq(memories.personId, personId))
    .orderBy(desc(memories.createdAt), desc(memories.id))
    .limit(PROMPT_MEMORIES);
  return rows.map((row) => row.text).reverse();
}

/** Stores new facts, skipping ones already known. Returns how many were added. */
export async function addMemories(personId: string, texts: string[]): Promise<number> {
  if (texts.length === 0) return 0;
  const db = getDb();

  const known = new Set((await listMemories(personId)).map((memory) => normalise(memory.text)));
  const fresh: string[] = [];
  for (const text of texts) {
    const key = normalise(text);
    if (!key || known.has(key)) continue;
    known.add(key);
    fresh.push(text);
  }
  if (fresh.length === 0) return 0;

  await db.insert(memories).values(fresh.map((text) => ({ personId, text })));

  // Keep the newest MAX_MEMORIES; one statement drops the rest.
  const overflow = db
    .select({ id: memories.id })
    .from(memories)
    .where(eq(memories.personId, personId))
    .orderBy(desc(memories.createdAt), desc(memories.id))
    .offset(MAX_MEMORIES);
  await db.delete(memories).where(inArray(memories.id, overflow));

  return fresh.length;
}

export async function deleteMemory(personId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(memories)
    .where(and(eq(memories.personId, personId), eq(memories.id, id)))
    .returning({ id: memories.id });
  return rows.length > 0;
}

export async function deleteAllMemories(personId: string): Promise<number> {
  const rows = await getDb()
    .delete(memories)
    .where(eq(memories.personId, personId))
    .returning({ id: memories.id });
  return rows.length;
}

/** The share of `phrase`'s words that also appear in `text`. */
function overlap(phrase: string, text: string): number {
  const words = phrase.split(" ").filter((word) => word.length > 2);
  if (words.length === 0) return 0;
  const have = new Set(text.split(" "));
  return words.filter((word) => have.has(word)).length / words.length;
}

/**
 * Deletes the memories that a "forget ..." request clearly refers to and
 * returns how many went. Cautious on purpose: an exact match, or one text
 * containing the other, or nearly all words in common. Anything vaguer
 * deletes nothing; the person can always delete on the Memory page.
 */
export async function forgetMatching(personId: string, phrases: string[]): Promise<number> {
  const wanted = phrases.map(normalise).filter(Boolean);
  if (wanted.length === 0) return 0;

  const stored = await getDb()
    .select({ id: memories.id, text: memories.text })
    .from(memories)
    .where(eq(memories.personId, personId))
    .orderBy(asc(memories.createdAt));

  const ids = stored
    .filter((memory) => {
      const text = normalise(memory.text);
      return wanted.some(
        (phrase) =>
          text === phrase ||
          (phrase.length >= 4 && (text.includes(phrase) || phrase.includes(text))) ||
          overlap(phrase, text) >= 0.8,
      );
    })
    .map((memory) => memory.id);
  if (ids.length === 0) return 0;

  const rows = await getDb()
    .delete(memories)
    .where(and(eq(memories.personId, personId), inArray(memories.id, ids)))
    .returning({ id: memories.id });
  return rows.length;
}
