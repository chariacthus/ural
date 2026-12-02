import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST } from "@/app/api/enter/route";
import { createPerson } from "@/lib/admin/people";
import { hashIp, hashKey } from "@/lib/auth/keys";
import { findPersonByToken } from "@/lib/auth/session";
import { people, sessions } from "@/lib/db/schema";
import { allAttemptRows, attemptRow, letTimePass, secondsFromNow } from "./helpers/attempts";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase, testDb } from "./helpers/db";
import { addPerson, isStoredAnywhere, personRow, sessionRows } from "./helpers/people";
import { apiRequest, noParams } from "./helpers/requests";

/*
 * POST /api/enter { key } (PLAN.md 7.1), called as a function: the handler
 * gets a real request and a real database; only Next.js's request scope
 * (cookies, connection) is stood in for.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const IP = "203.0.113.7";
const OTHER_IP = "203.0.113.8";
const MINUTES = 60;
const FOUR_HUNDRED_DAYS = 400 * 24 * 60 * 60;
const ONE_DAY = 24 * 60 * 60;

type EnterOptions = {
  ip?: string;
  origin?: string | null;
  rawBody?: string;
  headers?: Record<string, string>;
  /** Cookies the browser already holds and sends along. */
  cookies?: Record<string, string>;
};

/** Sends a key the way the entry screen does, from a fresh browser. */
function enter(key: unknown, options: EnterOptions = {}): Promise<Response> {
  const { rawBody, cookies, ...rest } = options;
  browser.cookies = new CookieJar(cookies);
  const body = rawBody === undefined ? { json: { key } } : { rawBody };
  return POST(apiRequest("/api/enter", { method: "POST", ip: IP, ...rest, ...body }), noParams());
}

async function enterWrongKey(times: number, options: EnterOptions = {}): Promise<Response[]> {
  const responses: Response[] = [];
  for (let i = 0; i < times; i++) responses.push(await enter(`a wrong key ${i}`, options));
  return responses;
}

/** A response with no words in it: a status, an empty body. */
async function expectWordless(response: Response, status: number): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe("");
}

/** The lock a 429 announces, in seconds. */
function retryAfter(response: Response): number {
  const header = response.headers.get("retry-after");
  expect(header).toMatch(/^[1-9][0-9]*$/);
  return Number(header);
}

/** The names of the cookies the last response set. */
const cookiesSet = () => browser.cookies!.written.map((cookie) => cookie.name).sort();

const nowInSeconds = () => Math.floor(Date.now() / 1000);

const allSessions = () => testDb().select().from(sessions);

beforeEach(async () => {
  await emptyDatabase();
  browser.cookies = new CookieJar();
});

describe("the right key", () => {
  test("answers 200 with { intro } and nothing else", async () => {
    const ada = await addPerson();

    const response = await enter(ada.key);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ intro: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("sets the ural_session cookie: HttpOnly, SameSite=Lax, Path=/, 400 days", async () => {
    const ada = await addPerson();

    await enter(ada.key);

    const cookie = browser.cookies!.writtenCookie("ural_session")!;
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: FOUR_HUNDRED_DAYS,
    });
  });

  test("the cookie is Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const ada = await addPerson();

    await enter(ada.key);

    expect(browser.cookies!.writtenCookie("ural_session")!.options.secure).toBe(true);
    expect(browser.cookies!.writtenCookie("ural_fresh")!.options.secure).toBe(true);
  });

  test("the cookie's token is a live session of that person", async () => {
    const ada = await addPerson({ name: "Ada" });

    await enter(ada.key);

    const token = browser.cookies!.writtenCookie("ural_session")!.value;
    expect(await findPersonByToken(token)).toMatchObject({ id: ada.id, name: "Ada" });
    expect(await sessionRows(ada.id)).toHaveLength(1);
  });

  test("sets the one-day ural_fresh marker, which carries no information", async () => {
    const ada = await addPerson();

    await enter(ada.key);

    const marker = browser.cookies!.writtenCookie("ural_fresh")!;
    expect(marker.value).toBe("1");
    expect(marker.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: ONE_DAY });
    expect(cookiesSet()).toEqual(["ural_fresh", "ural_session"]);
    expect(browser.cookies!.deleted).toEqual([]);
  });

  test("intro is false once the person has seen the intro", async () => {
    const ada = await addPerson({ introSeenAt: new Date("2026-11-30T10:00:00Z") });

    expect(await (await enter(ada.key)).json()).toEqual({ intro: false });
  });

  test("a generated key works in any accepted spelling", async () => {
    const { key } = await createPerson("Ada");

    for (const spelling of [key, key.toUpperCase(), key.replace(/-/g, ""), key.replace(/-/g, " "), `  ${key}\n`]) {
      expect((await enter(spelling)).status).toBe(200);
    }
  });

  test("every entry starts a session of its own", async () => {
    const ada = await addPerson();

    await enter(ada.key);
    const phone = browser.cookies!.writtenCookie("ural_session")!.value;
    await enter(ada.key);
    const laptop = browser.cookies!.writtenCookie("ural_session")!.value;

    expect(phone).not.toBe(laptop);
    expect(await findPersonByToken(phone)).toMatchObject({ id: ada.id });
    expect(await findPersonByToken(laptop)).toMatchObject({ id: ada.id });
  });

  test("marks the person as active now", async () => {
    const ada = await addPerson();

    await enter(ada.key);

    expect((await personRow(ada.id)).lastSeenAt).not.toBeNull();
  });

  test("gives back its own attempt, so entering any number of times never locks", async () => {
    const ada = await addPerson();

    for (let i = 0; i < 8; i++) expect((await enter(ada.key)).status).toBe(200);

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 0, lockedUntil: null });
  });

  test("leaves the wrong keys that came before it counted", async () => {
    const ada = await addPerson();
    await enterWrongKey(3);

    expect((await enter(ada.key)).status).toBe(200);

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 3, lockedUntil: null });
  });

  test("as the fifth attempt it still gets in, and leaves no lock behind", async () => {
    const ada = await addPerson();
    await enterWrongKey(4);

    const response = await enter(ada.key);

    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBeNull();
    expect(cookiesSet()).toEqual(["ural_fresh", "ural_session"]);
    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 4, lockedUntil: null });
    // And it keeps working: the four wrong keys alone never lock anyone out.
    expect((await enter(ada.key)).status).toBe(200);
  });

  test("drops the ural_wait hint an earlier lock left in the browser", async () => {
    const ada = await addPerson();

    await enter(ada.key, { cookies: { ural_wait: String(nowInSeconds() - 5) } });

    expect(browser.cookies!.deleted).toEqual(["ural_wait"]);
    expect(cookiesSet()).toEqual(["ural_fresh", "ural_session"]);
  });

  test("neither the key nor the session token is stored in readable form", async () => {
    const ada = await addPerson();

    await enter(ada.key);

    const token = browser.cookies!.writtenCookie("ural_session")!.value;
    expect(await isStoredAnywhere(ada.key)).toBe(false);
    expect(await isStoredAnywhere(token)).toBe(false);
  });
});

describe("a wrong key", () => {
  test("answers 401 with no body at all", async () => {
    await addPerson();

    await expectWordless(await enter("not the key"), 401);
  });

  test("sets no cookie and starts no session", async () => {
    await addPerson();

    await enter("not the key");

    expect(browser.cookies!.written).toEqual([]);
    expect(await allSessions()).toEqual([]);
  });

  test.each(["correct horse", "Correct Horse!", "Correct  Horse", "CorrectHorse", "Correct"])(
    'a key that is nearly right ("%s" for "Correct Horse") is wrong',
    async (near) => {
      const ada = await addPerson({ key: "Correct Horse" });

      await expectWordless(await enter(near), 401);
      expect(await sessionRows(ada.id)).toEqual([]);
    },
  );

  test("the stored hash is not accepted in place of the key", async () => {
    const ada = await addPerson();
    const { keyHash } = await personRow(ada.id);

    await expectWordless(await enter(keyHash), 401);
  });

  test("is counted against the caller's address, stored only as a hash", async () => {
    await enter("not the key");

    const rows = await allAttemptRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ipHash: hashIp(IP), failures: 1, lockedUntil: null });
    expect(JSON.stringify(rows)).not.toContain(IP);
  });

  test("the caller's address is the first one in x-forwarded-for", async () => {
    await enter("not the key", { ip: `${IP}, 10.0.0.1` });
    await enter("not the key", { ip: IP });

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 2 });
  });

  test("x-real-ip, which the platform sets, names the caller before x-forwarded-for does", async () => {
    await enter("not the key", { ip: OTHER_IP, headers: { "x-real-ip": IP } });
    await enter("not the key", { ip: IP });

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 2 });
    expect(await attemptRow(hashIp(OTHER_IP))).toBeUndefined();
  });

  test("callers without any address share one count: a missing address is no way around the limit", async () => {
    const send = () =>
      POST(apiRequest("/api/enter", { method: "POST", json: { key: "not the key" } }), noParams());

    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await send()).status);

    expect(statuses).toEqual([401, 401, 401, 401, 429, 429]);
    expect(await allAttemptRows()).toHaveLength(1);
  });
});

describe("a person who is turned off", () => {
  test("gets 401 with no body, no cookie and no session, even with the right key", async () => {
    const ada = await addPerson({ active: false });

    const response = await enter(ada.key);

    await expectWordless(response, 401);
    expect(browser.cookies!.written).toEqual([]);
    expect(await allSessions()).toEqual([]);
  });

  test("looks exactly like a wrong key from the outside", async () => {
    const ada = await addPerson({ active: false });

    const off = await enter(ada.key, { ip: IP });
    const wrong = await enter("not the key", { ip: OTHER_IP });

    expect(off.status).toBe(wrong.status);
    expect([...off.headers]).toEqual([...wrong.headers]);
    expect(await off.text()).toBe(await wrong.text());
  });

  test("counts as a failure", async () => {
    const ada = await addPerson({ active: false });

    await enter(ada.key);

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 1 });
  });

  test("can enter again once turned back on", async () => {
    const ada = await addPerson({ active: false });
    await enter(ada.key);
    await testDb().update(people).set({ active: true }).where(eq(people.id, ada.id));

    expect((await enter(ada.key)).status).toBe(200);
  });
});

describe("the lock: 5 wrong keys in 15 minutes close entry for 15 minutes", () => {
  test("the first four wrong keys get 401, the fifth 429 with Retry-After", async () => {
    const responses = await enterWrongKey(5);

    for (const response of responses.slice(0, 4)) await expectWordless(response, 401);
    await expectWordless(responses[4], 429);
    const seconds = retryAfter(responses[4]);
    expect(seconds).toBeGreaterThan(15 * MINUTES - 10);
    expect(seconds).toBeLessThanOrEqual(15 * MINUTES);
  });

  test("the right key while locked gets 429 too, and does not get in", async () => {
    const ada = await addPerson();
    await enterWrongKey(5);

    const response = await enter(ada.key);

    await expectWordless(response, 429);
    expect(retryAfter(response)).toBeGreaterThan(15 * MINUTES - 10);
    // Only the hint for the draining line: no session cookie.
    expect(cookiesSet()).toEqual(["ural_wait"]);
    expect(await allSessions()).toEqual([]);
  });


  test("Retry-After counts down to the end of the lock", async () => {
    await enterWrongKey(5);
    await letTimePass(hashIp(IP), 10 * MINUTES);

    const seconds = retryAfter(await enter("not the key"));

    expect(seconds).toBeGreaterThan(5 * MINUTES - 10);
    expect(seconds).toBeLessThanOrEqual(5 * MINUTES);
  });

  test("tries made during the lock are counted, and do not make it longer", async () => {
    await enterWrongKey(5);
    await letTimePass(hashIp(IP), 10 * MINUTES);
    const endsIn = await secondsFromNow("locked_until", hashIp(IP));

    for (const response of await enterWrongKey(3)) await expectWordless(response, 429);

    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 8 });
    expect(await secondsFromNow("locked_until", hashIp(IP))).toBeLessThanOrEqual(endsIn!);
    expect(retryAfter(await enter("not the key"))).toBeLessThanOrEqual(5 * MINUTES);
  });

  test("mixing a right key in between wrong ones does not buy more guesses", async () => {
    const ada = await addPerson();

    const statuses = [];
    for (const key of ["wrong 1", "wrong 2", "wrong 3", "wrong 4", ada.key, "wrong 5", ada.key]) {
      statuses.push((await enter(key)).status);
    }

    // The right key gets in, but the fifth wrong key of the window still locks.
    expect(statuses).toEqual([401, 401, 401, 401, 200, 429, 429]);
    expect(await sessionRows(ada.id)).toHaveLength(1);
    expect((await attemptRow(hashIp(IP))).lockedUntil).not.toBeNull();
  });

  test("a right key after every wrong one does not keep entry open either", async () => {
    const ada = await addPerson();

    const wrong = [];
    for (let i = 0; i < 6; i++) {
      wrong.push((await enter(`a wrong key ${i}`)).status);
      await enter(ada.key);
    }

    expect(wrong).toEqual([401, 401, 401, 401, 429, 429]);
  });

  test("of 30 wrong keys sent all at once, five are checked: four get 401, the rest 429", async () => {
    await addPerson();
    const send = (key: string) =>
      POST(apiRequest("/api/enter", { method: "POST", ip: IP, json: { key } }), noParams());

    const responses = await Promise.all(Array.from({ length: 30 }, (_, i) => send(`a wrong key ${i}`)));

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(4);
    expect(statuses.filter((status) => status === 429)).toHaveLength(26);
    for (const response of responses) expect(await response.text()).toBe("");
    for (const response of responses.filter((r) => r.status === 429)) {
      expect(retryAfter(response)).toBeGreaterThan(15 * MINUTES - 10);
    }
    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 30 });
    expect((await attemptRow(hashIp(IP))).lockedUntil).not.toBeNull();
  });

  test("wrong keys sent all at once do not buy more than five guesses", async () => {
    const ada = await addPerson();
    const send = (key: string) =>
      POST(apiRequest("/api/enter", { method: "POST", ip: IP, json: { key } }), noParams());

    // 40 wrong keys and, last in line, the right one: all in the same instant.
    const guesses = Array.from({ length: 40 }, (_, i) => send(`a wrong key ${i}`));
    const responses = await Promise.all([...guesses, send(ada.key)]);

    expect(responses.at(-1)!.status).toBe(429);
    expect(await sessionRows(ada.id)).toEqual([]);
    expect((await attemptRow(hashIp(IP))).lockedUntil).not.toBeNull();
  });

  test("the lock is per address: someone elsewhere still gets in", async () => {
    const ada = await addPerson();
    await enterWrongKey(5, { ip: IP });

    expect((await enter(ada.key, { ip: OTHER_IP })).status).toBe(200);
    expect((await enter(ada.key, { ip: IP })).status).toBe(429);
  });

  test("after 15 minutes the right key gets in again", async () => {
    const ada = await addPerson();
    await enterWrongKey(5);
    await letTimePass(hashIp(IP), 15 * MINUTES + 1);

    expect((await enter(ada.key)).status).toBe(200);
  });

  test("after 15 minutes a wrong key is a plain 401 again, with a new count", async () => {
    await enterWrongKey(5);
    await letTimePass(hashIp(IP), 15 * MINUTES + 1);

    await expectWordless(await enter("not the key"), 401);
    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 1, lockedUntil: null });
  });

  test("wrong keys spread over more than 15 minutes never lock", async () => {
    await enterWrongKey(4);
    await letTimePass(hashIp(IP), 16 * MINUTES);

    for (const response of await enterWrongKey(4)) await expectWordless(response, 401);
  });
});

describe("the ural_wait cookie: a hint for drawing the draining line after a reload", () => {
  test("a 429 sets it to the end of the lock, in seconds since 1970, and it expires with the lock", async () => {
    const [, , , , locked] = await enterWrongKey(5);

    const seconds = retryAfter(locked);
    const cookie = browser.cookies!.writtenCookie("ural_wait")!;
    expect(cookie.value).toMatch(/^[0-9]+$/);
    expect(Number(cookie.value)).toBeGreaterThanOrEqual(nowInSeconds() + seconds - 5);
    // Rounded up to the next whole second: the hint never ends before the lock does.
    expect(Number(cookie.value)).toBeLessThanOrEqual(nowInSeconds() + seconds + 1);
    expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: seconds + 1 });
    expect(cookiesSet()).toEqual(["ural_wait"]);
  });

  test("it is Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await enterWrongKey(5);

    expect(browser.cookies!.writtenCookie("ural_wait")!.options.secure).toBe(true);
  });

  test("every refusal during the lock sets it again, to the same end", async () => {
    await enterWrongKey(5);
    await letTimePass(hashIp(IP), 10 * MINUTES);

    const seconds = retryAfter(await enter("not the key"));

    const cookie = browser.cookies!.writtenCookie("ural_wait")!;
    expect(cookie.options.maxAge).toBe(seconds + 1);
    expect(Number(cookie.value)).toBeGreaterThan(nowInSeconds() + 5 * MINUTES - 10);
    expect(Number(cookie.value)).toBeLessThanOrEqual(nowInSeconds() + 5 * MINUTES + 1);
  });

  test("a wrong key that does not lock leaves a cookie from an earlier lock alone", async () => {
    await enter("not the key", { cookies: { ural_wait: String(nowInSeconds() - 5) } });

    expect(browser.cookies!.written).toEqual([]);
    expect(browser.cookies!.deleted).toEqual([]);
  });

  test("it is only a hint: sending one does not lock anyone, and sending none does not unlock", async () => {
    const ada = await addPerson();
    const farAway = String(nowInSeconds() + 10 * MINUTES);

    expect((await enter(ada.key, { ip: OTHER_IP, cookies: { ural_wait: farAway } })).status).toBe(200);

    await enterWrongKey(5);
    expect((await enter(ada.key, { cookies: {} })).status).toBe(429);
    expect((await enter(ada.key, { cookies: { ural_wait: "0" } })).status).toBe(429);
  });
});

describe("a malformed request", () => {
  test.each([
    ["a body that is not JSON", "key=abc"],
    ["an empty body", ""],
    ["no key", "{}"],
    ["an empty key", '{"key": ""}'],
    ["a key that is not a string", '{"key": 12345}'],
    ["a null key", '{"key": null}'],
    ["a key of more than 200 characters", JSON.stringify({ key: "k".repeat(201) })],
    ["a list instead of an object", '["key"]'],
  ])("%s gets an empty 400 and does not count as a failure", async (_what, rawBody) => {
    await addPerson();

    const response = await enter(undefined, { rawBody });

    await expectWordless(response, 400);
    expect(await allAttemptRows()).toEqual([]);
    expect(browser.cookies!.written).toEqual([]);
  });

  test("any number of malformed requests leaves entry open", async () => {
    const ada = await addPerson();
    for (let i = 0; i < 8; i++) await enter(undefined, { rawBody: "{}" });

    expect((await enter(ada.key)).status).toBe(200);
  });

  test("a key of exactly 200 characters is a well-formed, wrong key", async () => {
    await expectWordless(await enter("k".repeat(200)), 401);
    expect(await attemptRow(hashIp(IP))).toMatchObject({ failures: 1 });
  });
});

describe("a request that does not come from our own pages", () => {
  test("another site's POST gets an empty 403, even with the right key", async () => {
    const ada = await addPerson();

    const response = await enter(ada.key, { origin: "https://evil.example" });

    await expectWordless(response, 403);
    expect(browser.cookies!.written).toEqual([]);
    expect(await allSessions()).toEqual([]);
  });

  test("a POST without an Origin header gets an empty 403", async () => {
    const ada = await addPerson();

    await expectWordless(await enter(ada.key, { origin: null }), 403);
  });

  test("it is not counted as a failure", async () => {
    await enter("not the key", { origin: "https://evil.example" });

    expect(await allAttemptRows()).toEqual([]);
  });
});

describe("the key everyone uses (OWNER_KEY in the site's settings)", () => {
  const SITE_KEY = "the one key for everyone";

  /** Enters from a browser that holds no cookies: a device that has never been here. */
  async function enterOnNewDevice(key: string): Promise<Response> {
    browser.cookies = new CookieJar();
    return POST(apiRequest("/api/enter", { method: "POST", ip: IP, json: { key } }), noParams());
  }

  const everyone = () => testDb().select().from(people);

  test("whoever types it gets in, sees the intro, and is nobody's admin", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);

    const response = await enterOnNewDevice(SITE_KEY);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ intro: true });
    const token = browser.cookies!.writtenCookie("ural_session")!.value;
    expect(await findPersonByToken(token)).toMatchObject({ isAdmin: false, introSeenAt: null });
    expect(await everyone()).toHaveLength(1);
  });

  test("each device that enters with it gets a space of its own", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);

    await enterOnNewDevice(SITE_KEY);
    const first = await findPersonByToken(browser.cookies!.writtenCookie("ural_session")!.value);
    await enterOnNewDevice(SITE_KEY);
    const second = await findPersonByToken(browser.cookies!.writtenCookie("ural_session")!.value);

    expect(first?.id).toBeDefined();
    expect(second?.id).toBeDefined();
    expect(second?.id).not.toBe(first?.id);
    expect(await everyone()).toHaveLength(2);
  });

  test("the key itself is stored nowhere, not even as a hash", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);

    await enterOnNewDevice(SITE_KEY);

    const [visitor] = await everyone();
    expect(visitor.keyHash).not.toBe(hashKey(SITE_KEY));
    expect(visitor.keyHash.startsWith("shared:")).toBe(true);
    expect(await isStoredAnywhere(SITE_KEY)).toBe(false);
  });

  test("changing the key in the settings changes the key: the old one stops working at once", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    expect((await enterOnNewDevice(SITE_KEY)).status).toBe(200);

    vi.stubEnv("OWNER_KEY", "a brand new key for everyone");

    await expectWordless(await enterOnNewDevice(SITE_KEY), 401);
    expect((await enterOnNewDevice("a brand new key for everyone")).status).toBe(200);
  });

  test("a wrong key is still a wordless 401 and creates no one", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);

    await expectWordless(await enterOnNewDevice("not the key"), 401);
    expect(await everyone()).toEqual([]);
  });

  test("without OWNER_KEY the site lets no one in and creates no one", async () => {
    await expectWordless(await enterOnNewDevice(SITE_KEY), 401);
    expect(await everyone()).toEqual([]);
  });

  test("a key shorter than 12 characters is not accepted, even when it is typed correctly", async () => {
    vi.stubEnv("OWNER_KEY", "uno");
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expectWordless(await enterOnNewDevice("uno"), 401);
    expect(await everyone()).toEqual([]);
  });

  test("a key sent from a locked address is not looked at, not even the right one", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    await enterWrongKey(5);

    await expectWordless(await enterOnNewDevice(SITE_KEY), 429);
    expect(await everyone()).toEqual([]);

    // Once the lock is over, the very same request gets in.
    await letTimePass(hashIp(IP), 15 * MINUTES + 1);
    expect((await enterOnNewDevice(SITE_KEY)).status).toBe(200);
  });

  test("what no typed key can match: a visitor's placeholder is not a way in", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    await enterOnNewDevice(SITE_KEY);
    const [visitor] = await everyone();

    await expectWordless(await enterOnNewDevice(visitor.keyHash), 401);
    await expectWordless(await enterOnNewDevice(visitor.keyHash.replace("shared:", "")), 401);
  });

  test("someone who was given a key of their own can still use it, and keeps their space", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    const ada = await addPerson();

    expect((await enterOnNewDevice(ada.key)).status).toBe(200);

    const token = browser.cookies!.writtenCookie("ural_session")!.value;
    expect((await findPersonByToken(token))?.id).toBe(ada.id);
    expect(await everyone()).toHaveLength(1);
  });

  test("it never opens a space that already exists, not even one stored under the very same key", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    const oldOwner = await addPerson({ key: SITE_KEY, isAdmin: true });

    expect((await enterOnNewDevice(SITE_KEY)).status).toBe(200);

    const token = browser.cookies!.writtenCookie("ural_session")!.value;
    const entered = await findPersonByToken(token);
    expect(entered?.id).not.toBe(oldOwner.id);
    expect(entered?.isAdmin).toBe(false);
    expect(await everyone()).toHaveLength(2);
  });

  test("a space nobody has visited for longer than a cookie lasts is deleted on the next entry", async () => {
    vi.stubEnv("OWNER_KEY", SITE_KEY);
    await enterOnNewDevice(SITE_KEY);
    const [old] = await everyone();
    await testDb()
      .update(people)
      .set({ lastSeenAt: new Date(Date.now() - 401 * 24 * 60 * 60 * 1000) })
      .where(eq(people.id, old.id));
    const ada = await addPerson({ createdAt: new Date(Date.now() - 900 * 24 * 60 * 60 * 1000) });

    await enterOnNewDevice(SITE_KEY);

    const ids = (await everyone()).map((person) => person.id);
    expect(ids).not.toContain(old.id);
    // A person with a key of their own is never tidied away.
    expect(ids).toContain(ada.id);
    expect(ids).toHaveLength(2);
  });
});

describe("what entry writes to the log", () => {
  test("nothing: no key, no address, no token, whether entry succeeds, fails or is locked", async () => {
    const spies = (["error", "warn", "log", "info", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const ada = await addPerson();

    await enter(ada.key);
    await enterWrongKey(5);
    await enter(ada.key);
    await enter(undefined, { rawBody: "not json" });

    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([]);
  });
});
