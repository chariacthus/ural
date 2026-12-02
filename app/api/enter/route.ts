import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { clientIp } from "@/lib/api/client-ip";
import { empty, json, route } from "@/lib/api/route";
import { cookieOptions, FRESH_COOKIE, FRESH_MAX_AGE } from "@/lib/auth/cookie";
import { hashIp, hashKey, safeEqualHex } from "@/lib/auth/keys";
import { ensureOwner } from "@/lib/auth/owner";
import {
  clearFailures,
  forgetOldAttempts,
  lockedForSeconds,
  recordFailure,
} from "@/lib/auth/rate-limit";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";

/*
 * POST /api/enter { key } (PLAN.md section 7.1).
 *
 *   right key   200 { intro, sound } and the session cookie
 *   wrong key   401, empty body
 *   locked      429, empty body, Retry-After: seconds left
 *
 * The screen that calls this shows no words, so no response carries any.
 */

const Body = z.object({ key: z.string().min(1).max(200) });

function locked(seconds: number): Response {
  return empty(429, { "retry-after": String(seconds) });
}

export const POST = route({ access: "public", body: Body }, async ({ request, body }) => {
  const ipHash = hashIp(clientIp(request.headers));

  const lock = await lockedForSeconds(ipHash);
  if (lock > 0) return locked(lock);

  await ensureOwner();

  const keyHash = hashKey(body.key);
  const [person] = await getDb()
    .select({
      id: people.id,
      keyHash: people.keyHash,
      active: people.active,
      introSeenAt: people.introSeenAt,
      soundOn: people.soundOn,
    })
    .from(people)
    .where(eq(people.keyHash, keyHash))
    .limit(1);

  if (!person || !person.active || !safeEqualHex(person.keyHash, keyHash)) {
    const newLock = await recordFailure(ipHash);
    // Now and then, tidy away attempt records that no longer matter.
    if (newLock > 0) await forgetOldAttempts();
    return newLock > 0 ? locked(newLock) : empty(401);
  }

  await clearFailures(ipHash);

  const token = await createSession(person.id);
  await setSessionCookie(token);
  (await cookies()).set(FRESH_COOKIE, "1", cookieOptions(FRESH_MAX_AGE));

  return json({ intro: person.introSeenAt === null, sound: person.soundOn });
});
