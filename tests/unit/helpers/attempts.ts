import { eq, sql } from "drizzle-orm";
import { entryAttempts } from "@/lib/db/schema";
import { testDb } from "./db";

/* Reading and ageing the entry rate limit's records (entry_attempts). */

export async function attemptRow(ipHash: string) {
  const [row] = await testDb().select().from(entryAttempts).where(eq(entryAttempts.ipHash, ipHash));
  return row;
}

export function allAttemptRows() {
  return testDb().select().from(entryAttempts);
}

/**
 * Makes a record look as if `seconds` had gone by since it was written, by
 * moving its timestamps into the past. The rate limit runs on the database's
 * clock, which a test cannot turn forward.
 */
export async function letTimePass(ipHash: string, seconds: number): Promise<void> {
  const ago = sql`make_interval(secs => ${seconds})`;
  await testDb()
    .update(entryAttempts)
    .set({
      windowStartedAt: sql`${entryAttempts.windowStartedAt} - ${ago}`,
      lockedUntil: sql`${entryAttempts.lockedUntil} - ${ago}`,
    })
    .where(eq(entryAttempts.ipHash, ipHash));
}

/** Seconds between the database's clock and a timestamp it stored (positive: in the future). */
export async function secondsFromNow(column: "window_started_at" | "locked_until", ipHash: string) {
  const target =
    column === "locked_until" ? entryAttempts.lockedUntil : entryAttempts.windowStartedAt;
  const [row] = await testDb()
    .select({ seconds: sql<number>`extract(epoch from ${target} - now())::float8` })
    .from(entryAttempts)
    .where(eq(entryAttempts.ipHash, ipHash));
  return row?.seconds ?? null;
}
