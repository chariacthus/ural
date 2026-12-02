import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cookieOptions, WAIT_COOKIE } from "./cookie";
import { LOCK_SECONDS } from "./rate-limit";

/*
 * The entry screen shows a line that drains while entry is locked, also
 * after a reload. Rather than ask the database on every visit by someone who
 * is not signed in, the end of the lock travels in a cookie. It is a hint for
 * drawing only: POST /api/enter enforces the real lock.
 */

/** Remembers in the browser that entry is locked for `seconds` more. */
export async function rememberLock(seconds: number): Promise<void> {
  // Rounded up, never down: the screen must not unlock before the server
  // does, or a quick person's correct key would be refused once more.
  const until = Math.ceil(Date.now() / 1000) + seconds;
  (await cookies()).set(WAIT_COOKIE, String(until), cookieOptions(seconds + 1));
}

export async function forgetLock(): Promise<void> {
  const store = await cookies();
  if (store.has(WAIT_COOKIE)) store.delete(WAIT_COOKIE);
}

/** Seconds of lockout left according to the browser's hint; 0 when none. */
export async function lockSecondsLeft(): Promise<number> {
  const until = Number((await cookies()).get(WAIT_COOKIE)?.value);
  if (!Number.isFinite(until)) return 0;
  // The time left depends on the moment of this very request. Without this
  // line Next.js also tries to prepare the answer ahead of a request, where
  // reading the clock is an error.
  await connection();
  const left = Math.ceil(until - Date.now() / 1000);
  return Math.min(LOCK_SECONDS, Math.max(0, left));
}
