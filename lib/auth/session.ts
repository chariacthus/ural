import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { people, sessions } from "@/lib/db/schema";
import { hashToken, newSessionToken } from "./keys";
import { cookieOptions, SESSION_COOKIE, SESSION_MAX_AGE } from "./cookie";

/*
 * Sessions (PLAN.md section 7.2). The browser holds a random token in the
 * `ural_session` cookie; the database holds only its SHA-256. A session ends
 * when the browser's data is cleared or the admin turns the person off.
 */

/** The signed-in person, as the rest of the app sees them. */
export type CurrentPerson = {
  id: string;
  name: string;
  isAdmin: boolean;
  introSeenAt: Date | null;
  soundOn: boolean;
};

/** How stale "last seen" may get before we write it again. */
const TOUCH_AFTER_MS = 5 * 60 * 1000;

/** A session token is 32 random bytes in base64url: exactly 43 characters. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** Creates a session for a person and returns the token for the cookie. */
export async function createSession(personId: string): Promise<string> {
  const db = getDb();
  const token = newSessionToken();
  await db.insert(sessions).values({ personId, tokenHash: hashToken(token) });
  await db.update(people).set({ lastSeenAt: sql`now()` }).where(eq(people.id, personId));
  return token;
}

/** Looks up the person for a cookie token. Null if the session is not valid. */
export async function findPersonByToken(token: string): Promise<CurrentPerson | null> {
  if (!TOKEN_SHAPE.test(token)) return null;
  const db = getDb();

  const [row] = await db
    .select({
      sessionId: sessions.id,
      sessionSeenAt: sessions.lastSeenAt,
      id: people.id,
      name: people.name,
      isAdmin: people.isAdmin,
      introSeenAt: people.introSeenAt,
      soundOn: people.soundOn,
    })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        isNull(sessions.revokedAt),
        eq(people.active, true),
      ),
    )
    .limit(1);

  if (!row) return null;

  // Keep "last active" roughly current without a write on every request.
  if (Date.now() - row.sessionSeenAt.getTime() > TOUCH_AFTER_MS) {
    await Promise.all([
      db.update(sessions).set({ lastSeenAt: sql`now()` }).where(eq(sessions.id, row.sessionId)),
      db.update(people).set({ lastSeenAt: sql`now()` }).where(eq(people.id, row.id)),
    ]);
  }

  return {
    id: row.id,
    name: row.name,
    isAdmin: row.isAdmin,
    introSeenAt: row.introSeenAt,
    soundOn: row.soundOn,
  };
}

/**
 * The person for the current request, or null. Safe to call from Server
 * Components and Route Handlers; within one render it hits the database once.
 */
export const getCurrentPerson = cache(async (): Promise<CurrentPerson | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return findPersonByToken(token);
});

/** Sets the session cookie on the current response (Route Handlers only). */
export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(SESSION_MAX_AGE));
}

/** Ends every session a person has: they are logged out everywhere. */
export async function revokeSessions(personId: string): Promise<void> {
  await getDb()
    .update(sessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(sessions.personId, personId), isNull(sessions.revokedAt)));
}
