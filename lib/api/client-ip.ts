/*
 * The caller's IP address, used only to compute a hash for the entry rate
 * limit. The address itself is never stored or logged.
 *
 * On Vercel the platform sets these headers itself and overwrites anything a
 * client sends, so they can be trusted there.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
