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

  try {
    const response = await fetch(apiUrl(path), {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (response.ok) return await response.json();
    logLookupFailure(path, response.status);
  } catch {
    logLookupFailure(path, null);
  }
  return null;
}

function logLookupFailure(path: string, status: number | null): void {
  const pathname = path.split("?")[0];
  console.error(`[ural] openrouter GET ${pathname} failed: ${status ?? "no response"}`);
}
