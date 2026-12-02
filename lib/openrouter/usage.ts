import "server-only";
import { z } from "zod";
import type { UsageInfo } from "@/lib/chat/contract";
import { getJson } from "./http";

/*
 * The daily counter (PLAN.md section 8.7). OpenRouter counts free-model
 * requests per account and per UTC day, and reports the count with the key's
 * details. That endpoint has a rate limit of its own, hence the short cache.
 */

const CACHE_MS = 30_000;

const KeyInfo = z.object({
  data: z.object({
    free_model_daily_requests: z.object({ used: z.number(), limit: z.number() }),
  }),
});

let cached: { usage: UsageInfo; readAt: number } | null = null;

function nextMidnightUtc(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ).toISOString();
}

/**
 * Free-model requests used today, from OpenRouter's key endpoint. Cached for
 * 30 seconds unless `fresh` is set. Null when it cannot be read.
 */
export async function getDailyUsage(options?: { fresh?: boolean }): Promise<UsageInfo | null> {
  if (!options?.fresh && cached && Date.now() - cached.readAt < CACHE_MS) return cached.usage;

  const info = KeyInfo.safeParse(await getJson("/key", "key"));
  if (!info.success) return null;

  const { used, limit } = info.data.data.free_model_daily_requests;
  const now = new Date();
  const usage: UsageInfo = {
    // OpenRouter can report a few more than the limit (its own docs show 1004 of 1000).
    used: Math.min(used, limit),
    limit,
    resetsAt: nextMidnightUtc(now),
  };
  cached = { usage, readAt: now.getTime() };
  return usage;
}

/**
 * The counter as last read, however old, without asking OpenRouter. Null if
 * it has not been read since the last answer. For the check before an answer,
 * which must not cost the person a round trip.
 */
export function knownDailyUsage(): UsageInfo | null {
  return cached?.usage ?? null;
}

/**
 * A request has just gone to a model, so the count has moved: the next
 * getDailyUsage() asks OpenRouter again. The old reading stays available to
 * knownDailyUsage() until then.
 */
export function markUsageStale(): void {
  if (cached) cached = { ...cached, readAt: 0 };
}

/**
 * Forgets the cached reading. Called after every request to a model, since
 * that request has moved the counter; also used by tests.
 */
export function resetUsageCache(): void {
  cached = null;
}
