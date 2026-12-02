import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { hashKey } from "@/lib/auth/keys";
import { people } from "@/lib/db/schema";
import { emptyDatabase, testDb } from "./helpers/db";
import { addAdmin, addPerson, isStoredAnywhere, signIn } from "./helpers/people";

/*
 * PLAN.md 8.9: "On first boot, if no admin exists, create one from
 * OWNER_KEY."
 */

const OWNER_KEY = "the owner's own test key";

/**
 * ensureOwner as a server that has just started would run it. The module
 * remembers that it has finished, so each "server" needs its own copy.
 */
async function startServer(): Promise<() => Promise<void>> {
  vi.resetModules();
  const { ensureOwner } = await import("@/lib/auth/owner");
  return ensureOwner;
}

const admins = () => testDb().select().from(people).where(eq(people.isAdmin, true));
const everyone = () => testDb().select().from(people);

beforeEach(emptyDatabase);

describe("ensureOwner on first boot", () => {
  test("creates the admin from OWNER_KEY when there is none", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    const rows = await everyone();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      keyHash: hashKey(OWNER_KEY),
      isAdmin: true,
      active: true,
      introSeenAt: null,
    });
    expect(rows[0].name).not.toBe("");
  });

  test("stores the owner's key only as a hash", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect(await isStoredAnywhere(OWNER_KEY)).toBe(false);
  });

  test("ignores whitespace around OWNER_KEY, as a pasted value often has", async () => {
    vi.stubEnv("OWNER_KEY", `  ${OWNER_KEY}\n`);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect((await admins())[0].keyHash).toBe(hashKey(OWNER_KEY));
  });

  test("creates the admin even when other people already exist", async () => {
    await addPerson({ name: "a friend" });
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect(await everyone()).toHaveLength(2);
    expect(await admins()).toHaveLength(1);
  });
});

describe("ensureOwner when OWNER_KEY is already someone's key", () => {
  test("that person becomes the admin, and nobody is added", async () => {
    const friend = await addPerson({ name: "a friend", key: OWNER_KEY });
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    const rows = await everyone();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: friend.id,
      name: "a friend",
      keyHash: hashKey(OWNER_KEY),
      isAdmin: true,
      active: true,
    });
  });

  test("they stay signed in where they were", async () => {
    const friend = await addPerson({ key: OWNER_KEY });
    const token = await signIn(friend);
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    const { findPersonByToken } = await import("@/lib/auth/session");
    expect(await findPersonByToken(token)).toMatchObject({ id: friend.id, isAdmin: true });
  });

  test("nothing changes when there is an admin already", async () => {
    await addAdmin({ key: "the admin's current key" });
    const friend = await addPerson({ key: OWNER_KEY });
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect(await admins()).toHaveLength(1);
    expect((await admins())[0].id).not.toBe(friend.id);
  });
});

describe("ensureOwner refuses an OWNER_KEY that is too short to be worth the name", () => {
  const SHORT = "elevenchars"; // 11 characters
  const JUST_ENOUGH = "twelve chars"; // 12 characters

  function silencedConsoleError() {
    return vi.spyOn(console, "error").mockImplementation(() => {});
  }

  test("the shortest OWNER_KEY allowed has 12 characters", async () => {
    const { MIN_OWNER_KEY_LENGTH } = await import("@/lib/auth/owner");

    expect(MIN_OWNER_KEY_LENGTH).toBe(12);
    expect(SHORT).toHaveLength(11);
    expect(JUST_ENOUGH).toHaveLength(12);
  });

  test.each(["k", "password", SHORT, `   ${SHORT}   `])('"%s" creates no admin', async (key) => {
    silencedConsoleError();
    vi.stubEnv("OWNER_KEY", key);
    const ensureOwner = await startServer();

    await expect(ensureOwner()).resolves.toBeUndefined();

    expect(await everyone()).toEqual([]);
  });

  test("it does not make an existing person with that key the admin either", async () => {
    silencedConsoleError();
    await addPerson({ key: SHORT });
    vi.stubEnv("OWNER_KEY", SHORT);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect(await admins()).toEqual([]);
  });

  test("it says so in one line of the log, once per server, without the key", async () => {
    const error = silencedConsoleError();
    vi.stubEnv("OWNER_KEY", SHORT);
    const ensureOwner = await startServer();

    await ensureOwner();
    await ensureOwner();
    await ensureOwner();

    expect(error).toHaveBeenCalledTimes(1);
    const line = error.mock.calls[0].join(" ");
    expect(line).toContain("OWNER_KEY");
    expect(line).toContain("12");
    expect(line).not.toContain(SHORT);
    expect(line).not.toContain("\n");
  });

  test("a key of exactly 12 characters is accepted, and nothing is logged", async () => {
    const error = silencedConsoleError();
    vi.stubEnv("OWNER_KEY", JUST_ENOUGH);
    const ensureOwner = await startServer();

    await ensureOwner();

    expect(await admins()).toHaveLength(1);
    expect((await admins())[0].keyHash).toBe(hashKey(JUST_ENOUGH));
    expect(error).not.toHaveBeenCalled();
  });

  test("a longer key set later is used, as no admin exists yet", async () => {
    silencedConsoleError();
    vi.stubEnv("OWNER_KEY", SHORT);
    await (await startServer())();

    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    await (await startServer())();

    expect(await admins()).toHaveLength(1);
    expect((await admins())[0].keyHash).toBe(hashKey(OWNER_KEY));
  });
});

describe("ensureOwner when there is nothing to do", () => {
  test("does nothing when an admin exists", async () => {
    const admin = await addAdmin({ key: "the admin's current key" });
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();

    const rows = await everyone();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: admin.id, keyHash: hashKey("the admin's current key") });
  });

  test("does not use OWNER_KEY again after the first boot, even if its value changed", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    await (await startServer())();

    vi.stubEnv("OWNER_KEY", "a different key in a later deploy");
    await (await startServer())();

    const rows = await everyone();
    expect(rows).toHaveLength(1);
    expect(rows[0].keyHash).toBe(hashKey(OWNER_KEY));
  });

  test.each([
    ["is not set", undefined],
    ["is empty", ""],
  ])("does nothing when OWNER_KEY %s", async (_state, value) => {
    vi.stubEnv("OWNER_KEY", value);
    const ensureOwner = await startServer();

    await expect(ensureOwner()).resolves.toBeUndefined();

    expect(await everyone()).toEqual([]);
  });

  test("calling it again on the same server changes nothing", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await ensureOwner();
    const [first] = await everyone();
    await ensureOwner();
    await ensureOwner();

    expect(await everyone()).toEqual([first]);
  });
});

describe("ensureOwner under the first requests arriving together", () => {
  test("parallel calls on one server create exactly one admin", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const ensureOwner = await startServer();

    await Promise.all(Array.from({ length: 20 }, () => ensureOwner()));

    expect(await everyone()).toHaveLength(1);
    expect(await admins()).toHaveLength(1);
  });

  test("several servers starting at once create exactly one admin", async () => {
    vi.stubEnv("OWNER_KEY", OWNER_KEY);
    const servers = [];
    for (let i = 0; i < 6; i++) servers.push(await startServer());

    await Promise.all(servers.map((ensureOwner) => ensureOwner()));

    expect(await everyone()).toHaveLength(1);
    expect(await admins()).toHaveLength(1);
  });
});
