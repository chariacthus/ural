/*
 * Cookie names and options, shared by the route handlers and proxy.ts.
 * This file must stay free of server-only imports so the proxy can use it.
 */

export const SESSION_COOKIE = "ural_session";

/** 400 days: the longest lifetime Chrome allows for a cookie. */
export const SESSION_MAX_AGE = 400 * 24 * 60 * 60;

/**
 * A marker that lives for one day. While it exists the session cookie was
 * renewed less than a day ago; once it is gone, the next visit renews both.
 * It carries no information.
 */
export const FRESH_COOKIE = "ural_fresh";
export const FRESH_MAX_AGE = 24 * 60 * 60;

export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    // Browsers accept Secure cookies on http://localhost, so a production
    // build can still be tested locally.
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
