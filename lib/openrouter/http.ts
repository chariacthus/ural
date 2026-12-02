import "server-only";
import { env } from "@/lib/env";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

/** The small lookups (model list, key info) answer quickly or not at all. */
const LOOKUP_TIMEOUT_MS = 10_000;

/** The full URL of an API path such as "/key". Tests set OPENROUTER_BASE_URL to a local stand-in. */
export function apiUrl(path: string): string {
  const base = (process.env.OPENROUTER_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return `${base}${path}`;
}

/** The Authorization header value, or null when the key is not configured. */
export function authorization(): string | null {
  try {
    return `Bearer ${env.OPENROUTER_API_KEY}`;
  } catch {
    return null;
  }
}

/**
 * GETs a JSON document, with the key when `auth` is "key". Null on any
 * failure: every lookup here has a fallback, so callers only need to know
 * whether it worked.
 */
export async function getJson(path: string, auth: "key" | "none"): Promise<unknown> {
  const headers: Record<string, string> = {};
  if (auth === "key") {
    const value = authorization();
    if (!value) return null;
    headers.Authorization = value;
  }

  // A connection kept open from an earlier request can turn out to be dead
  // the moment it is used again. These lookups change nothing, so a failed
  // connection is simply tried once more.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(apiUrl(path), {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      });
      if (response.ok) return await response.json();
      logLookupFailure(path, String(response.status));
      return null;
    } catch (error) {
      // Next.js sometimes renders a page ahead of a visit and cuts off what
      // is still waiting. That is its business, not a failure: hand it back.
      if ((error as { digest?: unknown } | null)?.digest === "HANGING_PROMISE_REJECTION") throw error;
      const kind = error instanceof Error ? error.name : "";
      // The visitor left before the answer came: nothing is wrong with OpenRouter.
      if (kind === "AbortError" || kind === "ResponseAborted") return null;
      if (kind === "TimeoutError") {
        logLookupFailure(path, "timed out");
        return null;
      }
      if (attempt === 2) logLookupFailure(path, `no response${causeOf(error)}`);
    }
  }
  return null;
}

/** The network's own short code for a failed connection, such as " (ECONNRESET)". Never any content. */
function causeOf(error: unknown): string {
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" && /^[A-Z_]{3,40}$/.test(cause.code) ? ` (${cause.code})` : "";
}

function logLookupFailure(path: string, what: string): void {
  const pathname = path.split("?")[0];
  console.error(`[ural] openrouter GET ${pathname} failed: ${what}`);
}
