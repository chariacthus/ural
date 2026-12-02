import "server-only";
import { gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { usage } from "@/lib/db/schema";

/*
 * How many web searches were made, one row per UTC day (PLAN.md section 8.3),
 * so the admin can see this month's count against Tavily's free 1,000.
 */

const todayUtc = sql`(now() at time zone 'utc')::date`;

/** Adds one to today's count. */
export async function countSearch(): Promise<void> {
  await getDb()
    .insert(usage)
    .values({ day: todayUtc, tavilySearches: 1 })
    .onConflictDoUpdate({
      target: usage.day,
      set: { tavilySearches: sql`${usage.tavilySearches} + 1` },
    });
}

/** The number of searches so far in the current UTC month. */
export async function searchesThisMonth(): Promise<number> {
  const [row] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${usage.tavilySearches}), 0)::int` })
    .from(usage)
    .where(gte(usage.day, sql`date_trunc('month', now() at time zone 'utc')::date`));
  return row?.total ?? 0;
}
