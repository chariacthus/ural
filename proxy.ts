import { NextResponse, type NextRequest } from "next/server";
import {
  cookieOptions,
  FRESH_COOKIE,
  FRESH_MAX_AGE,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/auth/cookie";

/*
 * "Never logged out" (PLAN.md section 7.2).
 *
 * Browsers cap a cookie's life at 400 days, so the session cookie is renewed
 * as people use the site: when it was last set more than a day ago, it is set
 * again for another 400 days. A one-day marker cookie tells us whether that
 * day has passed, so this runs at most once a day per browser and never
 * touches the database.
 *
 * It only runs on API requests. The app makes one on every page load, and
 * API responses are never cached or shared, so the renewed cookie can not
 * end up attached to a cacheable page or file.
 *
 * This is not where access is decided. Renewing the cookie of a session that
 * has been revoked does nothing: the server still refuses the token.
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token && !request.cookies.has(FRESH_COOKIE)) {
    response.cookies.set(SESSION_COOKIE, token, cookieOptions(SESSION_MAX_AGE));
    response.cookies.set(FRESH_COOKIE, "1", cookieOptions(FRESH_MAX_AGE));
  }

  return response;
}

// The matcher must be written out literally: Next.js reads it at build time.
export const config = {
  matcher: [
    {
      source: "/api/:path*",
      has: [{ type: "cookie", key: "ural_session" }],
      missing: [{ type: "cookie", key: "ural_fresh" }],
    },
  ],
};
