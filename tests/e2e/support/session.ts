import type { BrowserContext, Cookie } from "@playwright/test";
import { rateLimitClockForward } from "./db";

/*
 * The session cookie as PLAN.md section 7.2 specifies it.
 */

export const SESSION_COOKIE = "ural_session";
/** 400 days, the longest a browser keeps a cookie. */
export const SESSION_SECONDS = 400 * 24 * 60 * 60;

/**
 * The marker that tells the server the session cookie was set less than a
 * day ago. While it is there, the cookie is not renewed again.
 */
export const FRESH_COOKIE = "ural_fresh";
export const FRESH_SECONDS = 24 * 60 * 60;

/**
 * Set with every 429 of POST /api/enter: the time the lock ends, in seconds
 * since 1970. The entry screen draws its draining line from it after a
 * reload; the lock itself is kept in the database.
 */
export const WAIT_COOKIE = "ural_wait";

/** 32 random bytes in base64url: 43 characters. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export async function cookieNamed(context: BrowserContext, name: string): Promise<Cookie | undefined> {
  return (await context.cookies()).find((cookie) => cookie.name === name);
}

/** The session cookie of a browser that is signed in. */
export async function sessionCookie(context: BrowserContext): Promise<Cookie> {
  const cookie = await cookieNamed(context, SESSION_COOKIE);
  if (!cookie) throw new Error("This browser has no session cookie");
  return cookie;
}

/**
 * What is left of a browser's cookies after it was closed and opened again:
 * the ones with an expiry date. Cookies without one end with the browser.
 */
export function keptAfterRestart(cookies: Cookie[]): Cookie[] {
  return cookies.filter((cookie) => cookie.expires > 0);
}

/** Days until a cookie expires. */
export function daysLeft(cookie: Cookie): number {
  return (cookie.expires - Date.now() / 1000) / 86_400;
}

/**
 * Lets time pass for a locked browser: in the database, where the lock is
 * kept, and in the browser's ural_wait cookie, which says when the lock ends.
 * Moving that time back is what the clock moving forward would do; a cookie
 * whose time has come is dropped, as the browser would drop it.
 */
export async function lockClockForward(context: BrowserContext, seconds: number): Promise<void> {
  await rateLimitClockForward(seconds);

  const cookie = await cookieNamed(context, WAIT_COOKIE);
  if (!cookie) return;
  await context.clearCookies({ name: WAIT_COOKIE });
  const until = Number(cookie.value) - seconds;
  if (until > Date.now() / 1000) {
    await context.addCookies([{ ...cookie, value: String(until), expires: cookie.expires - seconds }]);
  }
}
