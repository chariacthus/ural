import type { APIResponse } from "@playwright/test";
import { entryAttempts, rateLimitClockForward, sessions } from "./support/db";
import { BASE_URL, OWNER_KEY } from "./support/env";
import { enter, expect, fakeIp, lockOut, setCookies, test } from "./support/fixtures";
import { WAIT_COOKIE } from "./support/session";

/*
 * The entry rate limit as a script meets it (PLAN.md 7.1): every attempt is
 * counted before its key is looked at, so neither a burst of parallel
 * requests nor a right key mixed in between buys more than five guesses per
 * 15 minutes. No browser here.
 */

const FIFTEEN_MINUTES = 15 * 60;

const statuses = (answers: APIResponse[]) => answers.map((answer) => answer.status());

/** The ural_wait cookie a response sets, as its attributes in lowercase; undefined if it sets none. */
function waitCookieSet(answer: APIResponse): string[] | undefined {
  return setCookies(answer.headersArray())
    .find((cookie) => cookie.startsWith(`${WAIT_COOKIE}=`))
    ?.toLowerCase()
    .split("; ");
}

test.describe("guessing keys faster or smarter does not help (PLAN.md 7.1)", () => {
  test("of 30 wrong keys sent at once, four get 401 and all the others 429", async ({ request }) => {
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) => enter(request, `wrong-key-${i}`)),
    );

    expect(statuses(answers).filter((status) => status === 401)).toHaveLength(4);
    expect(statuses(answers).filter((status) => status === 429)).toHaveLength(26);
    for (const answer of answers) expect((await answer.body()).length).toBe(0);
    for (const answer of answers.filter((a) => a.status() === 429)) {
      expect(Number(answer.headers()["retry-after"])).toBeGreaterThan(FIFTEEN_MINUTES - 10);
    }

    // Every one of them was counted, and the address is locked.
    const attempts = await entryAttempts();
    expect(attempts).toHaveLength(1);
    expect(attempts[0].failures).toBe(30);
    expect(attempts[0].locked_until).not.toBeNull();
    expect((await enter(request, OWNER_KEY)).status()).toBe(429);
    expect(await sessions()).toEqual([]);
  });

  test("a right key hidden in a burst of wrong ones is at most one of five that are looked at", async ({
    request,
  }) => {
    const keys = Array.from({ length: 30 }, (_, i) => (i === 29 ? OWNER_KEY : `wrong-key-${i}`));

    const answers = await Promise.all(keys.map((key) => enter(request, key)));

    const lookedAt = statuses(answers).filter((status) => status !== 429);
    expect(lookedAt.length).toBeLessThanOrEqual(5);
    expect(lookedAt.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
    expect(statuses(answers).filter((status) => status === 429).length).toBeGreaterThanOrEqual(25);
    expect((await entryAttempts())[0].locked_until).not.toBeNull();
  });

  test("four wrong keys, then the right one, then a wrong one: locked all the same", async ({
    request,
  }) => {
    const answers: APIResponse[] = [];
    for (const key of ["wrong-1", "wrong-2", "wrong-3", "wrong-4", OWNER_KEY, "wrong-5", OWNER_KEY]) {
      answers.push(await enter(request, key));
    }

    // The right key gets in; it does not wipe the four wrong ones before it.
    expect(statuses(answers)).toEqual([401, 401, 401, 401, 200, 429, 429]);
    expect(await sessions()).toHaveLength(1);
  });

  test("a right key after every wrong one does not keep the door open either", async ({ request }) => {
    const wrong: number[] = [];
    for (let attempt = 1; attempt <= 6; attempt++) {
      wrong.push((await enter(request, `wrong-key-${attempt}`)).status());
      await enter(request, OWNER_KEY);
    }

    expect(wrong).toEqual([401, 401, 401, 401, 429, 429]);
  });

  test("the right key as the fifth attempt gets in and leaves no lock", async ({ request }) => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      expect((await enter(request, `wrong-key-${attempt}`)).status()).toBe(401);
    }

    const fifth = await enter(request, OWNER_KEY);

    expect(fifth.status()).toBe(200);
    expect(fifth.headers()["retry-after"]).toBeUndefined();
    expect(waitCookieSet(fifth)).toBeUndefined();
    const [attempt] = await entryAttempts();
    expect(attempt).toMatchObject({ failures: 4, locked_until: null });
    // And again, and again: the four wrong keys alone never lock the owner out.
    expect((await enter(request, OWNER_KEY)).status()).toBe(200);
    expect((await enter(request, OWNER_KEY)).status()).toBe(200);
  });

  test("entering any number of times with the right key never locks", async ({ request }) => {
    for (let entry = 1; entry <= 8; entry++) {
      expect((await enter(request, OWNER_KEY)).status(), `entry number ${entry}`).toBe(200);
    }

    expect(await entryAttempts()).toMatchObject([{ failures: 0, locked_until: null }]);
  });
});

test.describe("whose attempts are counted together", () => {
  test("the address in x-real-ip decides, whatever x-forwarded-for claims", async ({
    playwright,
    ip,
  }) => {
    /** A client as the hosting platform would present it to the server. */
    const client = (headers: Record<string, string>) =>
      playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: headers });
    const other = fakeIp(`${ip} someone else`);
    // Five wrong keys from one real address, each claiming another forwarded one.
    for (let attempt = 1; attempt <= 5; attempt++) {
      const guesser = await client({
        "x-real-ip": ip,
        "x-forwarded-for": fakeIp(`${ip} claim ${attempt}`),
      });
      await enter(guesser, `wrong-key-${attempt}`);
      await guesser.dispose();
    }

    const sameAddress = await client({ "x-real-ip": ip, "x-forwarded-for": other });
    const otherAddress = await client({ "x-real-ip": other, "x-forwarded-for": ip });

    expect((await enter(sameAddress, OWNER_KEY)).status(), "from the locked address").toBe(429);
    expect((await enter(otherAddress, OWNER_KEY)).status(), "from another address").toBe(200);
    expect(await entryAttempts()).toHaveLength(2);
    await sameAddress.dispose();
    await otherAddress.dispose();
  });
});

test.describe("the ural_wait cookie (a hint for the entry screen, not the lock)", () => {
  test("a 429 sets it: the end of the lock in seconds since 1970, gone when the lock is", async ({
    request,
  }) => {
    const locked = await lockOut(request);

    const retryAfter = Number(locked.headers()["retry-after"]);
    const cookie = waitCookieSet(locked)!;
    expect(cookie, "the 429 sets ural_wait").toBeDefined();
    expect(cookie).toEqual(
      // A second longer than the lock: the hint must never end before the lock does.
      expect.arrayContaining(["httponly", "secure", "samesite=lax", "path=/", `max-age=${retryAfter + 1}`]),
    );
    expect(cookie[0]).toMatch(/^ural_wait=[0-9]+$/);
    const until = Number(cookie[0].split("=")[1]);
    const now = Date.now() / 1000;
    expect(until).toBeGreaterThan(now + retryAfter - 10);
    expect(until).toBeLessThanOrEqual(now + retryAfter + 2);
    // It is the only cookie: a locked visitor gets no session.
    expect(setCookies(locked.headersArray())).toHaveLength(1);
  });

  test("the wrong keys before the lock set no cookie at all", async ({ request }) => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      const answer = await enter(request, `wrong-key-${attempt}`);
      expect(setCookies(answer.headersArray())).toEqual([]);
    }
  });

  test("every refusal during the lock sets it again, to the time that is left", async ({ request }) => {
    await lockOut(request);
    await rateLimitClockForward(10 * 60);

    const answer = await enter(request, OWNER_KEY);

    const retryAfter = Number(answer.headers()["retry-after"]);
    expect(retryAfter).toBeGreaterThan(5 * 60 - 10);
    expect(retryAfter).toBeLessThanOrEqual(5 * 60);
    expect(waitCookieSet(answer)).toEqual(expect.arrayContaining([`max-age=${retryAfter + 1}`]));
  });

  test("entering takes it away again", async ({ request }) => {
    await lockOut(request);
    const names = async () => (await request.storageState()).cookies.map((cookie) => cookie.name);
    expect(await names()).toEqual([WAIT_COOKIE]);
    await rateLimitClockForward(FIFTEEN_MINUTES + 1);

    const answer = await enter(request, OWNER_KEY);

    expect(answer.status()).toBe(200);
    expect(await names()).not.toContain(WAIT_COOKIE);
    expect((await names()).sort()).toEqual(["ural_fresh", "ural_session"]);
  });
});
