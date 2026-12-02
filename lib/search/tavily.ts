import "server-only";
import { z } from "zod";
import type { Source } from "@/lib/chat/contract";
import type { WebResult } from "@/lib/prompt";
import { countSearch } from "./usage";

/*
 * Web search through Tavily (PLAN.md section 8.3). Nothing else in the
 * codebase talks to Tavily or reads TAVILY_API_KEY.
 *
 * A search that fails for any reason returns no results: the answer is then
 * simply given without the web. It must never break a chat.
 */

const DEFAULT_BASE_URL = "https://api.tavily.com";
const TIMEOUT_MS = 8_000;
const MAX_RESULTS = 5;
const MAX_CONTENT_CHARS = 1_500;

const Response = z.object({
  results: z.array(
    z.object({
      title: z.string().catch(""),
      url: z.string().catch(""),
      content: z.string().catch(""),
    }),
  ),
});

/** Whether the web can be searched at all: only with a Tavily key. */
export function webSearchAvailable(): boolean {
  return Boolean(process.env.TAVILY_API_KEY);
}

export async function webSearch(query: string, signal?: AbortSignal): Promise<WebResult[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key || !query) return [];

  const base = (process.env.TAVILY_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const timeout = AbortSignal.timeout(TIMEOUT_MS);

  try {
    const response = await fetch(`${base}/search`, {
      method: "POST",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, search_depth: "basic", max_results: MAX_RESULTS }),
    });
    if (!response.ok) {
      console.error(`[ural] web search failed: ${response.status}`);
      return [];
    }
    // The request was served, so it used one of the month's credits.
    await countSearch().catch(() => undefined);

    const parsed = Response.safeParse(await response.json());
    if (!parsed.success) return [];
    return parsed.data.results
      .filter((result) => /^https?:\/\//i.test(result.url))
      .slice(0, MAX_RESULTS)
      .map((result) => ({
        title: result.title.trim() || result.url,
        url: result.url,
        content: result.content.trim().slice(0, MAX_CONTENT_CHARS),
      }));
  } catch {
    if (!signal?.aborted) console.error("[ural] web search failed: no response");
    return [];
  }
}

/** The chips under an answer: title and address only. */
export function toSources(results: WebResult[]): Source[] {
  return results.map(({ title, url }) => ({ title, url }));
}
