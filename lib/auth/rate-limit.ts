import "server-only";
import { and, eq, gt, lt, or, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { entryAttempts } from "@/lib/db/schema";

/*
 * Entry rate limit (PLAN.md section 7.1): 5 wrong keys within 15 minutes
 * from one IP hash locks entry for 15 minutes.
 *
 * All clocks here are the database's, so several server instances agree.
 */

export const MAX_FAILURES = 5;
export const WINDOW_SECONDS = 15 * 60;
export const LOCK_SECONDS = 15 * 60;

/** Seconds of lockout left for this IP hash; 0 when entry is allowed. */
export async function lockedForSeconds(ipHash: string): Promise<number> {
  const [row] = await getDb()
    .select({
      seconds: sql<number>`ceil(extract(epoch from ${entryAttempts.lockedUntil} - now()))::int`,
    })
    .from(entryAttempts)
    .where(and(eq(entryAttempts.ipHash, ipHash), gt(entryAttempts.lockedUntil, sql`now()`)))
    .limit(1);
  return row ? Math.max(1, row.seconds) : 0;
}

/**
 * Records one wrong key. Returns the seconds of lockout this caused, or 0 if
 * the person may try again. One atomic statement, so parallel attempts cannot
 * slip past the limit.
 */
export async function recordFailure(ipHash: string): Promise<number> {
  // The window restarts once it is 15 minutes old.
  const expired = sql`${entryAttempts.windowStartedAt} < now() - make_interval(secs => ${WINDOW_SECONDS})`;

  const [row] = await getDb()
    .insert(entryAttempts)
    .values({ ipHash, failures: 1 })
    .onConflictDoUpdate({
      target: entryAttempts.ipHash,
      set: {
        failures: sql`case when ${expired} then 1 else ${entryAttempts.failures} + 1 end`,
        windowStartedAt: sql`case when ${expired} then now() else ${entryAttempts.windowStartedAt} end`,
        lockedUntil: sql`case when not (${expired}) and ${entryAttempts.failures} + 1 >= ${MAX_FAILURES} then now() + make_interval(secs => ${LOCK_SECONDS}) else null end`,
      },
    })
    .returning({
      seconds: sql<number>`coalesce(ceil(extract(epoch from ${entryAttempts.lockedUntil} - now())), 0)::int`,
    });

  return Math.max(0, row?.seconds ?? 0);
}

/** A correct key clears the record for that IP hash. */
export async function clearFailures(ipHash: string): Promise<void> {
  await getDb().delete(entryAttempts).where(eq(entryAttempts.ipHash, ipHash));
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
