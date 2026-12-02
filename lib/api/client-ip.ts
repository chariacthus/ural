/*
 * The caller's IP address, used only to compute a hash for the entry rate
 * limit. The address itself is never stored or logged.
 *
 * On Vercel both headers are set by the platform, which overwrites anything a
 * client sends, so they can be trusted there. `x-real-ip` is read first; the
 * first `x-forwarded-for` value covers local development, where only that
 * header exists. With neither, every caller shares one "unknown" bucket:
 * a missing address must never bypass the limit.
 */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/**
 * The country the request came from, as an ISO 3166-1 alpha-2 code, or null.
 * Vercel adds this header; it is absent in local development. It is used for
 * the one request only and never stored.
 */
export function countryCode(headers: Headers): string | null {
  const code = headers.get("x-vercel-ip-country")?.trim().toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) ? code : null;
}
