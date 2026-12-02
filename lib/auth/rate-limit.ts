import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { entryAttempts } from "@/lib/db/schema";

/*
 * Entry rate limit (PLAN.md section 7.1): 5 wrong keys within 15 minutes
 * from one IP hash locks entry for 15 minutes.
 *
 * Every attempt is counted BEFORE its key is looked at, in one atomic
 * statement, and that statement decides whether the key may be checked at
 * all. Counting afterwards would let a burst of parallel requests all be
 * checked before the first failure is written. A correct key then gives its
 * own count back; it never erases earlier wrong guesses, so nobody can keep
 * guessing by mixing in a key they already hold.
 *
 * All clocks here are the database's, so several server instances agree.
 */

export const MAX_FAILURES = 5;
export const WINDOW_SECONDS = 15 * 60;
export const LOCK_SECONDS = 15 * 60;

export type Attempt = {
  /** Attempts counted in the current window, including this one. */
  count: number;
  /** Seconds of lockout left; 0 when there is no lock. */
  lockSeconds: number;
};

/** True when this attempt may have its key checked. */
export function mayCheckKey(attempt: Attempt): boolean {
  return attempt.count <= MAX_FAILURES;
}

/**
 * Counts one attempt and returns where that leaves this address. The fifth
 * attempt in a window arms the lock (and is still checked); anything after
 * it is refused until the lock ends.
 */
export async function reserveAttempt(ipHash: string): Promise<Attempt> {
  // The record is over once its lock has ended, or its window has ended without a lock.
  const over = sql`coalesce(${entryAttempts.lockedUntil}, ${entryAttempts.windowStartedAt} + make_interval(secs => ${WINDOW_SECONDS})) <= now()`;

  const [row] = await getDb()
    .insert(entryAttempts)
    .values({ ipHash, failures: 1 })
    .onConflictDoUpdate({
      target: entryAttempts.ipHash,
      set: {
        failures: sql`case when ${over} then 1 else least(${entryAttempts.failures} + 1, 1000000) end`,
        windowStartedAt: sql`case when ${over} then now() else ${entryAttempts.windowStartedAt} end`,
        lockedUntil: sql`case
          when ${over} then null
          when ${entryAttempts.lockedUntil} is not null then ${entryAttempts.lockedUntil}
          when ${entryAttempts.failures} + 1 >= ${MAX_FAILURES} then now() + make_interval(secs => ${LOCK_SECONDS})
          else null end`,
      },
    })
    .returning({
      count: entryAttempts.failures,
      lockSeconds: sql<number>`coalesce(ceil(extract(epoch from ${entryAttempts.lockedUntil} - now())), 0)::int`,
    });

  return { count: row?.count ?? 1, lockSeconds: Math.min(LOCK_SECONDS, Math.max(0, row?.lockSeconds ?? 0)) };
}

/**
 * A correct key gives back the one attempt it reserved, and with it the lock
 * that attempt may have armed. Earlier wrong guesses stay counted.
 */
export async function releaseAttempt(ipHash: string): Promise<void> {
  await getDb()
    .update(entryAttempts)
    .set({
      failures: sql`greatest(${entryAttempts.failures} - 1, 0)`,
      lockedUntil: sql`case when ${entryAttempts.failures} - 1 >= ${MAX_FAILURES} then ${entryAttempts.lockedUntil} else null end`,
    })
    .where(eq(entryAttempts.ipHash, ipHash));
}

/** Housekeeping: drop records that can no longer matter. */
export async function forgetOldAttempts(): Promise<void> {
  await getDb()
    .delete(entryAttempts)
    .where(
      and(
        lt(entryAttempts.windowStartedAt, sql`now() - interval '1 day'`),
        or(isNull(entryAttempts.lockedUntil), lt(entryAttempts.lockedUntil, sql`now()`)),
      ),
    );
}
