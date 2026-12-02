import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { newSessionToken } from "@/lib/auth/keys";
import {
  createSession,
  findPersonByToken,
  getCurrentPerson,
  revokeSessions,
  setSessionCookie,
} from "@/lib/auth/session";
import { people, sessions } from "@/lib/db/schema";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase, testDb } from "./helpers/db";
import { addAdmin, addPerson, isStoredAnywhere, personRow, sessionRows } from "./helpers/people";

/*
 * PLAN.md 7.2: the browser holds a random token in the `ural_session`
 * cookie, the server only its SHA-256. A session ends only when the admin
 * turns the person off.
 */

// cookies() only works while Next.js handles a request; this is the browser's side of it.
const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));

const FOUR_HUNDRED_DAYS = 400 * 24 * 60 * 60;

/** Pretends the person's sessions, and the person, were last seen that long ago. */
async function lastSeenMinutesAgo(personId: string, minutes: number): Promise<void> {
  const then = sql`now() - make_interval(mins => ${minutes})`;
  await testDb().update(sessions).set({ lastSeenAt: then }).where(eq(sessions.personId, personId));
  await testDb().update(people).set({ lastSeenAt: then }).where(eq(people.id, personId));
}

async function lastSeen(personId: string): Promise<{ session: number; person: number }> {
  const [session] = await sessionRows(personId);
  const person = await personRow(personId);
  return { session: session.lastSeenAt.getTime(), person: person.lastSeenAt!.getTime() };
}

beforeEach(async () => {
  await emptyDatabase();
  browser.cookies = new CookieJar();
});

describe("createSession", () => {
  test("returns a token and stores only its SHA-256", async () => {
    const person = await addPerson();

    const token = await createSession(person.id);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await sessionRows(person.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(rows[0].revokedAt).toBeNull();
  });

  test("the token itself is in no column of the database", async () => {
    const person = await addPerson();

    const token = await createSession(person.id);

    expect(await isStoredAnywhere(token)).toBe(false);
  });

  test("marks the person as active now", async () => {
    const person = await addPerson();
    expect((await personRow(person.id)).lastSeenAt).toBeNull();

    await createSession(person.id);

    const { lastSeenAt, createdAt } = await personRow(person.id);
    expect(lastSeenAt).not.toBeNull();
    expect(lastSeenAt!.getTime()).toBeGreaterThanOrEqual(createdAt.getTime());
  });

  test("gives every device its own session", async () => {
    const person = await addPerson();

    const phone = await createSession(person.id);
    const laptop = await createSession(person.id);

    expect(phone).not.toBe(laptop);
    expect(await sessionRows(person.id)).toHaveLength(2);
    expect(await findPersonByToken(phone)).toMatchObject({ id: person.id });
    expect(await findPersonByToken(laptop)).toMatchObject({ id: person.id });
  });

  test("fails for a person who does not exist, and leaves no session behind", async () => {
    await expect(createSession(randomUUID())).rejects.toThrow();
    expect(await testDb().select().from(sessions)).toEqual([]);
  });
});

describe("findPersonByToken", () => {
  test("a valid token finds its person", async () => {
    const person = await addPerson({ name: "Ada" });
    const token = await createSession(person.id);

    expect(await findPersonByToken(token)).toEqual({
      id: person.id,
      name: "Ada",
      isAdmin: false,
      introSeenAt: null,
      soundOn: false,
    });
  });

  test("the person carries their current settings, and never their key hash", async () => {
    const introSeenAt = new Date("2026-11-30T10:00:00.000Z");
    const admin = await addAdmin({ name: "Grace", introSeenAt, soundOn: false });
    const token = await createSession(admin.id);

    const found = await findPersonByToken(token);

    expect(found).toEqual({ id: admin.id, name: "Grace", isAdmin: true, introSeenAt, soundOn: false });
    expect(JSON.stringify(found)).not.toContain((await personRow(admin.id)).keyHash);
  });

  test("an unknown token finds no one", async () => {
    const person = await addPerson();
    await createSession(person.id);

    expect(await findPersonByToken(newSessionToken())).toBeNull();
  });

  test.each([
    ["an empty string", ""],
    ["a short string", "abc"],
    ["42 characters", "a".repeat(42)],
    ["44 characters", "a".repeat(44)],
    ["43 characters with a +", `${"a".repeat(42)}+`],
    ["43 characters with a /", `${"a".repeat(42)}/`],
    ["43 characters with a =", `${"a".repeat(42)}=`],
    ["43 characters with a space", `${"a".repeat(21)} ${"a".repeat(21)}`],
    ["a SQL fragment", "' or '1'='1"],
  ])("a malformed token (%s) finds no one", async (_what, token) => {
    const person = await addPerson();
    await createSession(person.id);

    expect(await findPersonByToken(token)).toBeNull();
  });

  test("a valid token with anything added to it finds no one", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);

    expect(await findPersonByToken(`${token}\n`)).toBeNull();
    expect(await findPersonByToken(` ${token}`)).toBeNull();
    expect(await findPersonByToken(`${token}a`)).toBeNull();
    expect(await findPersonByToken(token.slice(0, -1))).toBeNull();
  });

  test("the stored hash is not accepted in place of the token", async () => {
    // Someone who can read the database must not be able to sign in with what they find.
    const person = await addPerson();
    await createSession(person.id);
    const [{ tokenHash }] = await sessionRows(person.id);

    expect(await findPersonByToken(tokenHash)).toBeNull();
    expect(await findPersonByToken(tokenHash.slice(0, 43))).toBeNull();
  });

  test("a revoked session finds no one", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await testDb().update(sessions).set({ revokedAt: sql`now()` }).where(eq(sessions.personId, person.id));

    expect(await findPersonByToken(token)).toBeNull();
  });

  test("a person who is turned off is not found, even with a session that was never revoked", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await testDb().update(people).set({ active: false }).where(eq(people.id, person.id));

    expect(await findPersonByToken(token)).toBeNull();
  });
});

describe('findPersonByToken keeps "last active" roughly current', () => {
  test("a session seen a moment ago is not written again", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    const before = await lastSeen(person.id);

    await findPersonByToken(token);

    expect(await lastSeen(person.id)).toEqual(before);
  });

  test("a session seen 4 minutes ago is not written again", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await lastSeenMinutesAgo(person.id, 4);
    const before = await lastSeen(person.id);

    await findPersonByToken(token);

    expect(await lastSeen(person.id)).toEqual(before);
  });

  test("a session seen more than 5 minutes ago is marked as seen now, and so is the person", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await lastSeenMinutesAgo(person.id, 6);
    const before = await lastSeen(person.id);

    await findPersonByToken(token);

    const after = await lastSeen(person.id);
    const fiveMinutes = 5 * 60 * 1000;
    expect(after.session - before.session).toBeGreaterThan(fiveMinutes);
    expect(after.person - before.person).toBeGreaterThan(fiveMinutes);
  });

  test("only the session that was used is marked", async () => {
    const person = await addPerson();
    const used = await createSession(person.id);
    await createSession(person.id);
    await lastSeenMinutesAgo(person.id, 60);

    await findPersonByToken(used);

    const usedHash = createHash("sha256").update(used).digest("hex");
    const rows = await sessionRows(person.id);
    const age = (row: (typeof rows)[number]) => Date.now() - row.lastSeenAt.getTime();
    expect(age(rows.find((row) => row.tokenHash === usedHash)!)).toBeLessThan(30 * 60 * 1000);
    expect(age(rows.find((row) => row.tokenHash !== usedHash)!)).toBeGreaterThan(30 * 60 * 1000);
  });

  test("a token that is refused marks nothing", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await lastSeenMinutesAgo(person.id, 60);
    await testDb().update(people).set({ active: false }).where(eq(people.id, person.id));
    const before = await lastSeen(person.id);

    expect(await findPersonByToken(token)).toBeNull();

    expect(await lastSeen(person.id)).toEqual(before);
  });
});

describe("revokeSessions: logged out everywhere", () => {
  test("ends every session of that person and no one else's", async () => {
    const ada = await addPerson({ name: "Ada" });
    const grace = await addPerson({ name: "Grace" });
    const adaPhone = await createSession(ada.id);
    const adaLaptop = await createSession(ada.id);
    const graceLaptop = await createSession(grace.id);

    await revokeSessions(ada.id);

    expect(await findPersonByToken(adaPhone)).toBeNull();
    expect(await findPersonByToken(adaLaptop)).toBeNull();
    expect(await findPersonByToken(graceLaptop)).toMatchObject({ id: grace.id });

    expect((await sessionRows(ada.id)).every((row) => row.revokedAt !== null)).toBe(true);
    expect((await sessionRows(grace.id)).every((row) => row.revokedAt === null)).toBe(true);
  });

  test("keeps the sessions as revoked rows rather than deleting them", async () => {
    const person = await addPerson();
    await createSession(person.id);

    await revokeSessions(person.id);

    expect(await sessionRows(person.id)).toHaveLength(1);
  });

  test("does not change when an already revoked session was revoked", async () => {
    const person = await addPerson();
    await createSession(person.id);
    await testDb()
      .update(sessions)
      .set({ revokedAt: sql`now() - interval '3 days'` })
      .where(eq(sessions.personId, person.id));
    const [{ revokedAt: firstRevoked }] = await sessionRows(person.id);

    await revokeSessions(person.id);

    const [{ revokedAt }] = await sessionRows(person.id);
    expect(revokedAt).toEqual(firstRevoked);
  });

  test("is harmless for a person without sessions", async () => {
    const person = await addPerson();
    await expect(revokeSessions(person.id)).resolves.toBeUndefined();
  });
});

describe("turning a person off and on again", () => {
  test("does not revive the sessions they had before", async () => {
    const person = await addPerson();
    const oldToken = await createSession(person.id);

    await testDb().update(people).set({ active: false }).where(eq(people.id, person.id));
    await revokeSessions(person.id);
    await testDb().update(people).set({ active: true }).where(eq(people.id, person.id));

    expect(await findPersonByToken(oldToken)).toBeNull();
  });

  test("lets them start a new session", async () => {
    const person = await addPerson();
    await createSession(person.id);
    await testDb().update(people).set({ active: false }).where(eq(people.id, person.id));
    await revokeSessions(person.id);
    await testDb().update(people).set({ active: true }).where(eq(people.id, person.id));

    const newToken = await createSession(person.id);

    expect(await findPersonByToken(newToken)).toMatchObject({ id: person.id });
  });
});

describe("getCurrentPerson: who the request's cookie belongs to", () => {
  test("no cookie, no person", async () => {
    await addPerson();

    expect(await getCurrentPerson()).toBeNull();
  });

  test("the ural_session cookie of a live session gives its person", async () => {
    const person = await addPerson({ name: "Ada" });
    browser.cookies = new CookieJar({ ural_session: await createSession(person.id) });

    expect(await getCurrentPerson()).toMatchObject({ id: person.id, name: "Ada", isAdmin: false });
  });

  test("a token under any other cookie name is ignored", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    browser.cookies = new CookieJar({ session: token, ural_fresh: token, URAL_SESSION: token });

    expect(await getCurrentPerson()).toBeNull();
  });

  test("a cookie that is not a live session gives no person", async () => {
    const person = await addPerson();
    const token = await createSession(person.id);
    await revokeSessions(person.id);

    for (const value of [token, newSessionToken(), "", "garbage"]) {
      browser.cookies = new CookieJar({ ural_session: value });
      expect(await getCurrentPerson()).toBeNull();
    }
  });
});

describe("setSessionCookie (PLAN.md 7.2: HttpOnly, Secure, SameSite=Lax, Path=/, 400 days)", () => {
  test("sets ural_session to the token for 400 days, out of reach of scripts", async () => {
    await setSessionCookie("the-token");

    expect(browser.cookies!.written).toEqual([
      {
        name: "ural_session",
        value: "the-token",
        options: expect.objectContaining({
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: FOUR_HUNDRED_DAYS,
        }),
      },
    ]);
  });

  test("the cookie is Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await setSessionCookie("the-token");

    expect(browser.cookies!.writtenCookie("ural_session")!.options.secure).toBe(true);
  });

  test("the cookie has no Domain, so it is never sent to another host", async () => {
    await setSessionCookie("the-token");

    expect(browser.cookies!.writtenCookie("ural_session")!.options.domain).toBeUndefined();
  });
});
