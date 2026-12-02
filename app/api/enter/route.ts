import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { clientIp } from "@/lib/api/client-ip";
import { empty, json, route } from "@/lib/api/route";
import { cookieOptions, FRESH_COOKIE, FRESH_MAX_AGE } from "@/lib/auth/cookie";
import { hashIp, hashKey, safeEqualHex } from "@/lib/auth/keys";
import { forgetLock, rememberLock } from "@/lib/auth/lock-hint";
import {
  forgetOldAttempts,
  LOCK_SECONDS,
  mayCheckKey,
  releaseAttempt,
  reserveAttempt,
} from "@/lib/auth/rate-limit";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { addVisitor, forgetAbandonedVisitors, isSiteKey } from "@/lib/auth/site-key";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";

/*
 * POST /api/enter { key } (PLAN.md section 7.1).
 *
 * There is one key for everyone: OWNER_KEY in the site's settings. Typing it
 * gives the device a space of its own (lib/auth/site-key.ts). A person who
 * was once given a key of their own can still use that.
 *
 *   right key   200 { intro } and the session cookie
 *   wrong key   401, empty body
 *   locked      429, empty body, Retry-After: seconds left
 *
 * The screen that calls this shows no words, so no response carries any.
 */

const Body = z.object({ key: z.string().min(1).max(200) });

async function locked(seconds: number): Promise<Response> {
  const left = seconds > 0 ? seconds : LOCK_SECONDS;
  await rememberLock(left);
  return empty(429, { "retry-after": String(left) });
}

export const POST = route({ access: "public", body: Body }, async ({ request, body }) => {
  const ipHash = hashIp(clientIp(request.headers));

  // Count first: this one statement decides whether the key gets looked at.
  const attempt = await reserveAttempt(ipHash);
  if (!mayCheckKey(attempt)) return locked(attempt.lockSeconds);

  const keyHash = hashKey(body.key);

  // Records of wrong keys older than a day are of no use to anyone: tidy
  // them away whenever a key is looked at, so none is kept for long.
  await forgetOldAttempts();

  // The key everyone uses always gives this device a new space, whatever the
  // database holds: it never opens a space that already exists.
  let entered: { id: string; introSeenAt: Date | null } | null = null;
  if (isSiteKey(keyHash)) {
    await forgetAbandonedVisitors();
    entered = await addVisitor();
  } else {
    // A key of their own, for a person who was once given one.
    const [person] = await getDb()
      .select({
        id: people.id,
        keyHash: people.keyHash,
        active: people.active,
        introSeenAt: people.introSeenAt,
      })
      .from(people)
      .where(eq(people.keyHash, keyHash))
      .limit(1);
    if (person && person.active && safeEqualHex(person.keyHash, keyHash)) entered = person;
  }

  if (!entered) {
    if (attempt.lockSeconds === 0) return empty(401);
    return locked(attempt.lockSeconds);
  }

  await releaseAttempt(ipHash);
  await forgetLock();

  const token = await createSession(entered.id);
  await setSessionCookie(token);
  (await cookies()).set(FRESH_COOKIE, "1", cookieOptions(FRESH_MAX_AGE));

  return json({ intro: entered.introSeenAt === null });
});
