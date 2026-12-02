import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { hashIp } from "@/lib/auth/keys";
import {
  type Attempt,
  forgetOldAttempts,
  LOCK_SECONDS,
  MAX_FAILURES,
  mayCheckKey,
  releaseAttempt,
  reserveAttempt,
  WINDOW_SECONDS,
} from "@/lib/auth/rate-limit";
import { entryAttempts } from "@/lib/db/schema";
import { allAttemptRows, attemptRow, letTimePass, secondsFromNow } from "./helpers/attempts";
import { emptyDatabase, testDb } from "./helpers/db";

/*
 * PLAN.md 7.1: "5 failures per 15 minutes per IP hash, then locked for 15
 * minutes." Every attempt is counted before its key is looked at, and a right
 * key gives back only its own count. These tests run against the real
 * database, because the limit is one SQL statement and its clock is the
 * database's.
 */

const ADDRESS = hashIp("203.0.113.7");
const OTHER_ADDRESS = hashIp("203.0.113.8");
const MINUTES = 60;

/** Counts attempts one after another and returns what each call answered. */
async function attempt(ipHash: string, times: number): Promise<Attempt[]> {
  const answers: Attempt[] = [];
  for (let i = 0; i < times; i++) answers.push(await reserveAttempt(ipHash));
  return answers;
}

/** An attempt whose key turned out to be right: counted, then given back. */
async function attemptWithRightKey(ipHash: string): Promise<Attempt> {
  const reserved = await reserveAttempt(ipHash);
  if (mayCheckKey(reserved)) await releaseAttempt(ipHash);
  return reserved;
}

const counts = (attempts: Attempt[]) => attempts.map((a) => a.count);
const locks = (attempts: Attempt[]) => attempts.map((a) => a.lockSeconds);

/** A full lock: 15 minutes, give or take the moment the test itself took. */
function expectFullLock(seconds: number): void {
  expect(seconds).toBeGreaterThan(15 * MINUTES - 10);
  expect(seconds).toBeLessThanOrEqual(15 * MINUTES);
}

/**
 * The same for attempts that arrive together. A statement that waited for
 * another one measures the lock from its own, slightly earlier start, so it
 * may see the full 15 minutes and a fraction, which rounds up to 901.
 */
function expectFullLockAtOnce(seconds: number): void {
  expect(seconds).toBeGreaterThan(15 * MINUTES - 10);
  expect(seconds).toBeLessThanOrEqual(15 * MINUTES + 1);
}

beforeEach(emptyDatabase);

test("the limits are the plan's: 5 failures, a 15 minute window, a 15 minute lock", () => {
  expect(MAX_FAILURES).toBe(5);
  expect(WINDOW_SECONDS).toBe(15 * MINUTES);
  expect(LOCK_SECONDS).toBe(15 * MINUTES);
});

describe("mayCheckKey: which attempts get their key looked at", () => {
  test("the first five of a window, and none after", () => {
    for (const count of [1, 2, 3, 4, 5]) expect(mayCheckKey({ count, lockSeconds: 0 })).toBe(true);
    for (const count of [6, 7, 30, 1_000_000]) expect(mayCheckKey({ count, lockSeconds: 900 })).toBe(false);
  });

  test("the fifth is still checked although it arms the lock", () => {
    expect(mayCheckKey({ count: 5, lockSeconds: 900 })).toBe(true);
  });
});

describe("reserveAttempt: counting attempts before their key is looked at", () => {
  test("the first four attempts are counted and do not lock", async () => {
    const answers = await attempt(ADDRESS, 4);

    expect(counts(answers)).toEqual([1, 2, 3, 4]);
    expect(locks(answers)).toEqual([0, 0, 0, 0]);
    expect(answers.every(mayCheckKey)).toBe(true);
    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 4, lockedUntil: null });
  });

  test("the fifth attempt inside the window arms a 15 minute lock, and is still checked", async () => {
    const answers = await attempt(ADDRESS, 5);

    expect(counts(answers)).toEqual([1, 2, 3, 4, 5]);
    expect(locks(answers).slice(0, 4)).toEqual([0, 0, 0, 0]);
    expectFullLock(answers[4].lockSeconds);
    expect(mayCheckKey(answers[4])).toBe(true);
    expectFullLock((await secondsFromNow("locked_until", ADDRESS))!);
  });

  test("every attempt after the fifth is refused and told how long the lock lasts", async () => {
    await attempt(ADDRESS, 5);

    const later = await attempt(ADDRESS, 3);

    expect(counts(later)).toEqual([6, 7, 8]);
    for (const answer of later) {
      expect(mayCheckKey(answer)).toBe(false);
      expectFullLock(answer.lockSeconds);
    }
  });

  test("the fifth still locks when the first is almost 15 minutes old", async () => {
    await attempt(ADDRESS, 4);
    await letTimePass(ADDRESS, 14 * MINUTES);

    const fifth = await reserveAttempt(ADDRESS);

    expect(fifth.count).toBe(5);
    expectFullLock(fifth.lockSeconds);
  });

  test("a window older than 15 minutes starts again with this attempt as its first", async () => {
    await attempt(ADDRESS, 4);
    await letTimePass(ADDRESS, 16 * MINUTES);

    expect(await reserveAttempt(ADDRESS)).toEqual({ count: 1, lockSeconds: 0 });

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 1, lockedUntil: null });
    const windowAge = -(await secondsFromNow("window_started_at", ADDRESS))!;
    expect(windowAge).toBeGreaterThanOrEqual(0);
    expect(windowAge).toBeLessThan(10);

    // The new window has the full allowance again.
    expect(locks(await attempt(ADDRESS, 3))).toEqual([0, 0, 0]);
    expectFullLock((await reserveAttempt(ADDRESS)).lockSeconds);
  });

  test("every address has its own count", async () => {
    await attempt(ADDRESS, 5);

    expect(await reserveAttempt(OTHER_ADDRESS)).toEqual({ count: 1, lockSeconds: 0 });
    expect(await attemptRow(OTHER_ADDRESS)).toMatchObject({ failures: 1, lockedUntil: null });
    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 5 });
  });

  test("attempts made during a lock are counted but do not make it longer", async () => {
    await attempt(ADDRESS, 5);
    await letTimePass(ADDRESS, 10 * MINUTES);

    const during = await attempt(ADDRESS, 3);

    expect(counts(during)).toEqual([6, 7, 8]);
    for (const answer of during) {
      expect(answer.lockSeconds).toBeGreaterThan(5 * MINUTES - 10);
      expect(answer.lockSeconds).toBeLessThanOrEqual(5 * MINUTES);
    }
  });

  test("an attempt made during a lock never ends the lock early", async () => {
    // One attempt, then four more 14.5 minutes later: locked for 15 minutes.
    await reserveAttempt(ADDRESS);
    await letTimePass(ADDRESS, 14.5 * MINUTES);
    await attempt(ADDRESS, 4);
    // A minute on, the window is 15.5 minutes old and the lock has 14 minutes left.
    await letTimePass(ADDRESS, 1 * MINUTES);

    const during = await reserveAttempt(ADDRESS);

    expect(mayCheckKey(during)).toBe(false);
    expect(during.lockSeconds).toBeGreaterThan(13 * MINUTES);
    expect((await secondsFromNow("locked_until", ADDRESS))!).toBeGreaterThan(13 * MINUTES);
  });

  test("the lock is reported in whole seconds, rounded up: never 0 while it still holds", async () => {
    await attempt(ADDRESS, 5);
    await letTimePass(ADDRESS, 15 * MINUTES - 1.4);

    // Measured on the database's clock just before and just after the call,
    // so the expectation holds however long the call took.
    const before = (await secondsFromNow("locked_until", ADDRESS))!;
    const reported = await reserveAttempt(ADDRESS);
    const after = (await secondsFromNow("locked_until", ADDRESS))!;

    expect(after).toBeGreaterThan(0);
    expect(Number.isInteger(reported.lockSeconds)).toBe(true);
    expect(reported.lockSeconds).toBeLessThanOrEqual(Math.ceil(before));
    expect(reported.lockSeconds).toBeGreaterThanOrEqual(Math.ceil(after));
    expect(reported.lockSeconds).toBeGreaterThanOrEqual(1);
    expect(mayCheckKey(reported)).toBe(false);
  });

  test("the count stops growing at a million, far below what the column can hold", async () => {
    await testDb()
      .insert(entryAttempts)
      .values({ ipHash: ADDRESS, failures: 1_000_000, lockedUntil: sql`now() + interval '10 minutes'` });

    expect((await reserveAttempt(ADDRESS)).count).toBe(1_000_000);
    expect((await reserveAttempt(ADDRESS)).count).toBe(1_000_000);
  });

  test("a record holds the address hash, a count and two times, and nothing else", async () => {
    await reserveAttempt(ADDRESS);

    const row = await attemptRow(ADDRESS);
    expect(Object.keys(row).sort()).toEqual(["failures", "ipHash", "lockedUntil", "windowStartedAt"]);
    expect(await allAttemptRows()).toHaveLength(1);
  });
});

describe("after a lock has run out", () => {
  test("the next attempt starts a new count instead of locking again", async () => {
    await attempt(ADDRESS, 7);
    await letTimePass(ADDRESS, 15 * MINUTES + 1);

    expect(await reserveAttempt(ADDRESS)).toEqual({ count: 1, lockSeconds: 0 });

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 1, lockedUntil: null });
  });

  test("it again takes five attempts to lock", async () => {
    await attempt(ADDRESS, 5);
    await letTimePass(ADDRESS, 15 * MINUTES + 1);

    const answers = await attempt(ADDRESS, 5);

    expect(counts(answers)).toEqual([1, 2, 3, 4, 5]);
    expect(locks(answers).slice(0, 4)).toEqual([0, 0, 0, 0]);
    expectFullLock(answers[4].lockSeconds);
  });

  test("the lock holds to its last second", async () => {
    await attempt(ADDRESS, 5);
    await letTimePass(ADDRESS, 15 * MINUTES - 5);

    const justBefore = await reserveAttempt(ADDRESS);

    expect(mayCheckKey(justBefore)).toBe(false);
    expect(justBefore.lockSeconds).toBeGreaterThan(0);
  });
});

describe("releaseAttempt: a right key gives back its own attempt, and only that", () => {
  test("takes one off the count; the wrong keys before it stay counted", async () => {
    await attempt(ADDRESS, 3);

    expect(await attemptWithRightKey(ADDRESS)).toEqual({ count: 4, lockSeconds: 0 });

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 3, lockedUntil: null });
  });

  test("does not restart the window", async () => {
    await attempt(ADDRESS, 3);
    await letTimePass(ADDRESS, 5 * MINUTES);

    await attemptWithRightKey(ADDRESS);

    const windowAge = -(await secondsFromNow("window_started_at", ADDRESS))!;
    expect(windowAge).toBeGreaterThanOrEqual(5 * MINUTES);
    expect(windowAge).toBeLessThan(5 * MINUTES + 10);
  });

  test("a right key as the fifth attempt takes back the lock it armed", async () => {
    await attempt(ADDRESS, 4);

    const fifth = await attemptWithRightKey(ADDRESS);

    expect(mayCheckKey(fifth)).toBe(true);
    expectFullLock(fifth.lockSeconds);
    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 4, lockedUntil: null });
  });

  test("mixing in a right key does not buy more wrong guesses", async () => {
    await attempt(ADDRESS, 4);
    await attemptWithRightKey(ADDRESS);

    // The fifth wrong key of the window, whatever came in between.
    const fifthWrong = await reserveAttempt(ADDRESS);

    expect(fifthWrong.count).toBe(5);
    expectFullLock(fifthWrong.lockSeconds);
    expect(mayCheckKey(await reserveAttempt(ADDRESS))).toBe(false);
  });

  test("any number of right keys in a row leave the count where it was", async () => {
    await attempt(ADDRESS, 2);

    for (let i = 0; i < 8; i++) expect(mayCheckKey(await attemptWithRightKey(ADDRESS))).toBe(true);

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 2, lockedUntil: null });
  });

  test("leaves a lock alone that other attempts would have armed anyway", async () => {
    // Six attempts arrived together; the right key was among the first five.
    await attempt(ADDRESS, 6);

    await releaseAttempt(ADDRESS);

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 5 });
    expectFullLock((await secondsFromNow("locked_until", ADDRESS))!);
    expect(mayCheckKey(await reserveAttempt(ADDRESS))).toBe(false);
  });

  test("never takes the count below nothing", async () => {
    await reserveAttempt(ADDRESS);

    await releaseAttempt(ADDRESS);
    await releaseAttempt(ADDRESS);

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 0, lockedUntil: null });
    expect(await reserveAttempt(ADDRESS)).toEqual({ count: 1, lockSeconds: 0 });
  });

  test("touches no other address", async () => {
    await attempt(ADDRESS, 3);
    await attempt(OTHER_ADDRESS, 5);

    await releaseAttempt(ADDRESS);

    expect(await attemptRow(OTHER_ADDRESS)).toMatchObject({ failures: 5 });
    expectFullLock((await secondsFromNow("locked_until", OTHER_ADDRESS))!);
  });

  test("is harmless for an address without a record", async () => {
    await expect(releaseAttempt(ADDRESS)).resolves.toBeUndefined();
    expect(await allAttemptRows()).toEqual([]);
  });
});

describe("forgetOldAttempts: housekeeping", () => {
  /** Writes a record whose window started, and whose lock ends, at the given offsets from now. */
  async function record(ipHash: string, windowStarted: string, lockedUntil: string | null) {
    await testDb()
      .insert(entryAttempts)
      .values({
        ipHash,
        failures: 5,
        windowStartedAt: sql`now() + ${windowStarted}::interval`,
        lockedUntil: lockedUntil === null ? null : sql`now() + ${lockedUntil}::interval`,
      });
  }

  test("drops records older than a day, but never an active lock or a recent record", async () => {
    await record("old, never locked", "-2 days", null);
    await record("old, lock long over", "-2 days", "-47 hours");
    await record("old, still locked", "-2 days", "10 minutes");
    await record("recent, never locked", "-1 hour", null);
    await record("recent, lock over", "-23 hours", "-22 hours");
    await record("recent, still locked", "-1 minute", "14 minutes");

    await forgetOldAttempts();

    const kept = (await allAttemptRows()).map((row) => row.ipHash).sort();
    expect(kept).toEqual([
      "old, still locked",
      "recent, lock over",
      "recent, never locked",
      "recent, still locked",
    ]);
  });

  test("leaves the count of a record it keeps alone", async () => {
    await attempt(ADDRESS, 3);

    await forgetOldAttempts();

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 3, lockedUntil: null });
  });

  test("is harmless when there is nothing to forget", async () => {
    await expect(forgetOldAttempts()).resolves.toBeUndefined();
    expect(await allAttemptRows()).toEqual([]);
  });
});

describe("attempts arriving at the same time", () => {
  test("of 30 at once for one address, exactly five may have their key checked", async () => {
    const answers = await Promise.all(Array.from({ length: 30 }, () => reserveAttempt(ADDRESS)));

    // Each was counted on its own: no two saw the same count.
    expect(counts(answers).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(answers.filter(mayCheckKey)).toHaveLength(5);
    // The first four to be counted saw no lock; the fifth armed it for everyone after.
    expect(answers.filter((a) => a.lockSeconds === 0).map((a) => a.count).sort()).toEqual([1, 2, 3, 4]);
    for (const answer of answers.filter((a) => a.count >= 5)) expectFullLockAtOnce(answer.lockSeconds);

    const row = await attemptRow(ADDRESS);
    expect(row.failures).toBe(30);
    expectFullLock((await secondsFromNow("locked_until", ADDRESS))!);
    expect(await allAttemptRows()).toHaveLength(1);
  });

  test("exactly five at once are all checked, and only the fifth to be counted arms the lock", async () => {
    const answers = await Promise.all(Array.from({ length: 5 }, () => reserveAttempt(ADDRESS)));

    expect(answers.every(mayCheckKey)).toBe(true);
    expect(answers.filter((a) => a.lockSeconds === 0)).toHaveLength(4);
    expectFullLockAtOnce(answers.find((a) => a.count === 5)!.lockSeconds);
  });

  test("two addresses at once do not count towards each other", async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => reserveAttempt(i % 2 === 0 ? ADDRESS : OTHER_ADDRESS)),
    );

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 4, lockedUntil: null });
    expect(await attemptRow(OTHER_ADDRESS)).toMatchObject({ failures: 4, lockedUntil: null });
  });

  test("five right keys at once each give their attempt back, and no lock is left", async () => {
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        await reserveAttempt(ADDRESS);
        await releaseAttempt(ADDRESS);
      }),
    );

    expect(await attemptRow(ADDRESS)).toMatchObject({ failures: 0, lockedUntil: null });
  });
});
