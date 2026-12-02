/*
 * CSRF defence: every request that changes something must come from our own
 * pages. Browsers always send an Origin header on such requests, so a request
 * without one (or with a different one) is refused.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The host the browser addressed, as seen behind Vercel's proxy. */
function requestHost(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-host");
  // If several proxies appended a value, the first one is the browser's.
  const host = forwarded?.split(",")[0]?.trim() || request.headers.get("host");
  return host ? host.toLowerCase() : null;
}

export function isSameOrigin(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

  // A browser that says the request is cross-site is believed outright.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;

  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const host = requestHost(request);
  return host !== null && originHost === host;
}
