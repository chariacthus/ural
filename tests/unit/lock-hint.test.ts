import { beforeEach, describe, expect, test, vi } from "vitest";
import { WAIT_COOKIE } from "@/lib/auth/cookie";
import { forgetLock, lockSecondsLeft, rememberLock } from "@/lib/auth/lock-hint";
import { LOCK_SECONDS } from "@/lib/auth/rate-limit";
import { getCurrentPerson } from "@/lib/auth/session";
import { CookieJar } from "./helpers/cookies";

/*
 * lib/auth/lock-hint.ts: the ural_wait cookie. It holds the time a lock ends
 * (seconds since 1970) so the entry screen can draw its draining line after
 * a reload without asking the database. It is a hint for drawing only.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
// Outside Next.js there is no request to wait for.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

// Nothing in this file may reach the database: asking for it is an error.
const database = vi.hoisted(() => ({ asked: 0 }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    database.asked += 1;
    throw new Error("the database was asked");
  },
}));

const MINUTES = 60;
const nowInSeconds = () => Date.now() / 1000;

function browserSends(cookies: Record<string, string>): void {
  browser.cookies = new CookieJar(cookies);
}

beforeEach(() => {
  browser.cookies = new CookieJar();
  database.asked = 0;
});

test("the cookie is called ural_wait", () => {
  expect(WAIT_COOKIE).toBe("ural_wait");
});

describe("rememberLock", () => {
  test("never says the lock ends before it really does", async () => {
    const realEnd = nowInSeconds() + 3;

    await rememberLock(3);

    expect(Number(browser.cookies!.writtenCookie("ural_wait")!.value)).toBeGreaterThanOrEqual(realEnd);
  });

  test("stores the end of the lock in whole seconds since 1970, in a cookie that ends with the lock", async () => {
    const before = Math.floor(nowInSeconds());

    await rememberLock(10 * MINUTES);

    const cookie = browser.cookies!.writtenCookie("ural_wait")!;
    expect(cookie.value).toMatch(/^[0-9]+$/);
    expect(Number(cookie.value)).toBeGreaterThanOrEqual(before + 10 * MINUTES);
    expect(Number(cookie.value)).toBeLessThanOrEqual(Math.ceil(nowInSeconds()) + 10 * MINUTES);
    expect(cookie.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      // A second longer than the lock, so the hint never ends before it.
      maxAge: 10 * MINUTES + 1,
    });
    expect(cookie.options).not.toHaveProperty("domain");
  });

  test("what it stores is what lockSecondsLeft reads back", async () => {
    await rememberLock(10 * MINUTES);

    const left = await lockSecondsLeft();
    expect(left).toBeGreaterThan(10 * MINUTES - 5);
    expect(left).toBeLessThanOrEqual(10 * MINUTES + 1);
  });
});

describe("lockSecondsLeft: what the entry screen draws its line from", () => {
  test("is 0 without the cookie", async () => {
    expect(await lockSecondsLeft()).toBe(0);
  });

  test("is the whole seconds left until the time in the cookie, rounded up", async () => {
    browserSends({ ural_wait: String(Math.floor(nowInSeconds()) + 5 * MINUTES) });

    const left = await lockSecondsLeft();

    expect(Number.isInteger(left)).toBe(true);
    expect(left).toBeGreaterThan(5 * MINUTES - 5);
    expect(left).toBeLessThanOrEqual(5 * MINUTES);
  });

  test("is 0 once that time has passed", async () => {
    browserSends({ ural_wait: String(Math.floor(nowInSeconds()) - 1) });
    expect(await lockSecondsLeft()).toBe(0);

    browserSends({ ural_wait: "0" });
    expect(await lockSecondsLeft()).toBe(0);
  });

  test("is never more than a full lock, whatever a browser claims", async () => {
    for (const value of [String(Math.floor(nowInSeconds()) + 24 * 60 * MINUTES), "99999999999999", "1e99"]) {
      browserSends({ ural_wait: value });
      expect(await lockSecondsLeft()).toBe(LOCK_SECONDS);
    }
  });

  test.each(["", "soon", "NaN", "Infinity", "-Infinity", "12:30", "{}", "<script>"])(
    'is 0 for a cookie that is not a time ("%s")',
    async (value) => {
      browserSends({ ural_wait: value });

      expect(await lockSecondsLeft()).toBe(0);
    },
  );

  test("reads no other cookie", async () => {
    const soon = String(Math.floor(nowInSeconds()) + 5 * MINUTES);
    browserSends({ wait: soon, ural_fresh: soon, URAL_WAIT: soon });

    expect(await lockSecondsLeft()).toBe(0);
  });
});

describe("forgetLock", () => {
  test("drops the cookie when the browser has one", async () => {
    browserSends({ ural_wait: String(Math.floor(nowInSeconds()) + 5 * MINUTES) });

    await forgetLock();

    expect(browser.cookies!.deleted).toEqual(["ural_wait"]);
    expect(await lockSecondsLeft()).toBe(0);
  });

  test("sets and drops nothing when there is none", async () => {
    browserSends({ ural_session: "x".repeat(43) });

    await forgetLock();

    expect(browser.cookies!.deleted).toEqual([]);
    expect(browser.cookies!.written).toEqual([]);
  });
});

describe("what the entry screen costs: no database query for a visitor without a session cookie", () => {
  // app/(app)/layout.tsx asks exactly these two things before it shows the entry screen.
  async function gate() {
    const person = await getCurrentPerson();
    return { person, lockedForSeconds: person ? 0 : await lockSecondsLeft() };
  }

  test("a first visit asks the database nothing", async () => {
    expect(await gate()).toEqual({ person: null, lockedForSeconds: 0 });
    expect(database.asked).toBe(0);
  });

  test("a visit during a lock asks the database nothing either", async () => {
    browserSends({ ural_wait: String(Math.floor(nowInSeconds()) + 5 * MINUTES) });

    const { person, lockedForSeconds } = await gate();

    expect(person).toBeNull();
    expect(lockedForSeconds).toBeGreaterThan(0);
    expect(database.asked).toBe(0);
  });

  test("a session cookie that cannot be a token is refused without asking", async () => {
    for (const value of ["", "garbage", "x".repeat(42), "x".repeat(44), `${"x".repeat(42)}!`]) {
      browserSends({ ural_session: value });
      expect((await gate()).person).toBeNull();
    }
    expect(database.asked).toBe(0);
  });

  test("only a cookie shaped like a session token makes it ask", async () => {
    browserSends({ ural_session: "x".repeat(43) });

    await expect(gate()).rejects.toThrow("the database was asked");
    expect(database.asked).toBe(1);
  });
});
